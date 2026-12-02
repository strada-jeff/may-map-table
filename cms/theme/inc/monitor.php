<?php
/**
 * Live monitor: lets staff out of sight of the table see when it's in use.
 *
 *   POST /wp-json/maytable/v1/activity  the kiosk reports (src/monitor/report.ts)
 *   GET  /wp-json/maytable/v1/activity  the admin views below poll it
 *   Table Monitor admin page            full-screen status, green while in use
 *   "Table in use" dashboard widget     the same status, smaller
 *
 * Viewing needs the view_table_monitor capability: administrators, editors,
 * and the "Table Monitor" role, which sees nothing else in the admin.
 *
 * Only the current visit is kept, in one option: no table, no history. A
 * visit's list is wiped when the table goes idle.
 *
 * Each report also carries the kiosk page's diagnostics (whether a
 * touchscreen was there when it opened, its first tap, errors, memory),
 * kept per page load for a month in one option per day and listed on the
 * admin-only Tools → Table Diagnostics page. Staff never see it.
 *
 * The kiosk reports with MAYTABLE_KIOSK_KEY from wp-config.php, matching
 * the app's VITE_MONITOR_KEY. It ships in the app's JS, so it only keeps
 * out casual noise; the type whitelist, size caps and rate limit do the
 * rest. Unset, reporting is off.
 */

defined( 'ABSPATH' ) || exit; // Only ever loaded by WordPress.

const MAYTABLE_MONITOR_CAP         = 'view_table_monitor';
const MAYTABLE_MONITOR_PAGE        = 'table-monitor';
const MAYTABLE_MONITOR_OPTION      = 'maytable_monitor_state';
const MAYTABLE_MONITOR_ROLES_VER   = '1';
const MAYTABLE_MONITOR_MAX_EVENTS  = 50;
const MAYTABLE_MONITOR_MAX_BATCH   = 20;
const MAYTABLE_MONITOR_MAX_LABEL   = 120;
const MAYTABLE_MONITOR_RATE_LIMIT  = 60; // requests a minute from one address; the kiosk sends a few
const MAYTABLE_MONITOR_MAX_BODY    = 16384; // bytes; a full kiosk batch is ~4 KB
const MAYTABLE_DIAG_DAY_PREFIX     = 'maytable_diag_day_'; // + Ymd: one option per day, so a report rewrites only today's rows
const MAYTABLE_DIAG_DAYS_OPTION    = 'maytable_diag_days'; // which days have one
const MAYTABLE_DIAG_PAGE           = 'table-diagnostics';
const MAYTABLE_DIAG_KEEP_DAYS      = 30;
const MAYTABLE_DIAG_MAX_PER_DAY    = 80; // the kiosk reloads every 30 min: ~27 a day, plus content reloads
const MAYTABLE_DIAG_NEW_PER_DAY    = 40; // new rows from one address a day: room for the kiosk's, too few to evict them
const MAYTABLE_DIAG_SILENT_AFTER   = 11 * MINUTE_IN_SECONDS; // the idle heartbeat is every 5 min
const MAYTABLE_MONITOR_TYPES       = [
	'session_start', 'session_end', 'heartbeat',
	'details', 'directions', 'trail', 'filter', 'drawer', 'help', 'signup', 'rotate',
];

/* --------------------------------------------------------------- roles */

// Roles live in the database, so set them up once (bump the version to redo).
add_action( 'init', function () {
	if ( get_option( 'maytable_monitor_roles' ) === MAYTABLE_MONITOR_ROLES_VER ) return;
	remove_role( 'table_monitor' );
	add_role( 'table_monitor', 'Table Monitor', [ 'read' => true, MAYTABLE_MONITOR_CAP => true ] );
	foreach ( [ 'administrator', 'editor' ] as $role ) get_role( $role )?->add_cap( MAYTABLE_MONITOR_CAP );
	update_option( 'maytable_monitor_roles', MAYTABLE_MONITOR_ROLES_VER );
} );

/** Monitor-only users: the role above, or anyone else who can't edit content. */
function maytable_monitor_only( ?WP_User $user = null ): bool {
	$user ??= wp_get_current_user();
	return $user->has_cap( MAYTABLE_MONITOR_CAP ) && ! $user->has_cap( 'edit_posts' );
}

// Straight to the monitor on login, and from the dashboard, which has
// nothing for them (headless.php sends front-end visits to the dashboard).
add_filter( 'login_redirect', function ( $redirect_to, $requested, $user ) {
	if ( $user instanceof WP_User && maytable_monitor_only( $user ) ) return maytable_monitor_page_url();
	return $redirect_to;
}, 10, 3 );

add_action( 'load-index.php', function () {
	if ( ! maytable_monitor_only() ) return;
	wp_safe_redirect( maytable_monitor_page_url() );
	exit;
} );

add_action( 'admin_menu', function () {
	if ( maytable_monitor_only() ) remove_menu_page( 'index.php' );
}, 99 );

function maytable_monitor_page_url(): string {
	return admin_url( 'admin.php?page=' . MAYTABLE_MONITOR_PAGE );
}

/* ---------------------------------------------------------------- REST */

add_action( 'rest_api_init', function () {
	register_rest_route( 'maytable/v1', '/activity', [
		[
			'methods'             => 'POST',
			'permission_callback' => '__return_true', // checked in the callback: the key is in the body
			'callback'            => 'maytable_monitor_receive',
		],
		[
			'methods'             => 'GET',
			// Cookie login + the REST nonce the admin views send.
			'permission_callback' => fn () => current_user_can( MAYTABLE_MONITOR_CAP ),
			'callback'            => function () {
				$response = rest_ensure_response( maytable_monitor_public_state() );
				$response->header( 'Cache-Control', 'no-store, max-age=0' );
				return $response;
			},
		],
	] );
} );

function maytable_monitor_receive( WP_REST_Request $request ) {
	$kiosk_key = defined( 'MAYTABLE_KIOSK_KEY' ) ? (string) MAYTABLE_KIOSK_KEY : '';
	if ( $kiosk_key === '' ) {
		return new WP_Error( 'maytable_monitor_off', 'Monitor reporting is not configured.', [ 'status' => 503 ] );
	}

	// Sent as text/plain (no CORS preflight), so parse the body ourselves.
	// Size-checked first, so junk is turned away before any work.
	$raw = $request->get_body();
	if ( strlen( $raw ) > MAYTABLE_MONITOR_MAX_BODY ) {
		return new WP_Error( 'maytable_monitor_size', 'Too large.', [ 'status' => 413 ] );
	}
	$body = json_decode( $raw, true, 8 );
	if ( ! is_array( $body ) || ! is_string( $body['key'] ?? null ) || ! hash_equals( $kiosk_key, $body['key'] ) ) {
		return new WP_Error( 'maytable_monitor_key', 'Bad kiosk key.', [ 'status' => 403 ] );
	}

	// Per address, so whoever lifts the key from the app's JS can't use up
	// the kiosk's allowance and silence it.
	$ip     = (string) ( $_SERVER['REMOTE_ADDR'] ?? '' );
	$window = 'maytable_monitor_rate_' . md5( $ip ) . '_' . floor( time() / 60 );
	$count  = (int) get_transient( $window ) + 1;
	set_transient( $window, $count, 2 * MINUTE_IN_SECONDS );
	if ( $count > MAYTABLE_MONITOR_RATE_LIMIT ) {
		return new WP_Error( 'maytable_monitor_rate', 'Too many requests.', [ 'status' => 429 ] );
	}

	$events = is_array( $body['events'] ?? null ) ? array_slice( $body['events'], 0, MAYTABLE_MONITOR_MAX_BATCH ) : [];
	$now    = microtime( true );
	$state  = maytable_monitor_state();

	foreach ( $events as $event ) {
		if ( ! is_array( $event ) ) continue;
		// Fields of the wrong type are dropped, not cast: casting an array
		// to a string raises a warning that could leak into the response.
		$type = $event['type'] ?? null;
		if ( ! is_string( $type ) || ! in_array( $type, MAYTABLE_MONITOR_TYPES, true ) ) continue;
		$ago = is_numeric( $event['ago'] ?? null ) ? (float) $event['ago'] / 1000 : 0;
		$at  = $now - max( 0, min( DAY_IN_SECONDS, $ago ) );

		switch ( $type ) {
			case 'session_start':
				$state = [ 'active' => true, 'startedAt' => $at, 'events' => [] ] + $state;
				break;
			case 'session_end':
				$state['active']  = false;
				$state['endedAt'] = $at;
				$state['events']  = [];
				break;
			case 'heartbeat':
				break;
			default:
				// An interaction with no start on record (one lost to a
				// purge, say) still means someone's there.
				if ( ! $state['active'] ) $state = [ 'active' => true, 'startedAt' => $at, 'events' => [] ] + $state;
				$label             = is_string( $event['label'] ?? null ) ? sanitize_text_field( $event['label'] ) : '';
				$state['events'][] = [
					'id'    => ++$state['seq'],
					'type'  => $type,
					'label' => mb_substr( $label, 0, MAYTABLE_MONITOR_MAX_LABEL ),
					'at'    => $at,
				];
				$state['events'] = array_slice( $state['events'], -MAYTABLE_MONITOR_MAX_EVENTS );
		}
	}

	$state['kioskSeen'] = $now;
	if ( is_numeric( $body['touchAgo'] ?? null ) ) {
		$state['lastTouch'] = $now - max( 0, min( DAY_IN_SECONDS, (float) $body['touchAgo'] / 1000 ) );
	}
	update_option( MAYTABLE_MONITOR_OPTION, $state, false );

	if ( is_array( $body['diag'] ?? null ) ) maytable_diag_record( $body['diag'], $now, $ip );

	return rest_ensure_response( [ 'ok' => true ] );
}

function maytable_monitor_state(): array {
	$state = get_option( MAYTABLE_MONITOR_OPTION );
	return ( is_array( $state ) ? $state : [] ) + [
		'active'    => false,
		'startedAt' => null,
		'endedAt'   => null,
		'kioskSeen' => null,
		'lastTouch' => null,
		'seq'       => 0,
		'events'    => [],
	];
}

/** What the admin views see. Times are Unix seconds; `now` lets them correct for the browser's clock. */
function maytable_monitor_public_state(): array {
	$state = maytable_monitor_state();
	return [
		'now'       => microtime( true ),
		'active'    => (bool) $state['active'],
		'startedAt' => $state['startedAt'],
		'endedAt'   => $state['endedAt'],
		'kioskSeen' => $state['kioskSeen'],
		'lastTouch' => $state['lastTouch'],
		'events'    => array_values( $state['events'] ),
	];
}

/* -------------------------------------------------------- diagnostics */

/**
 * Keeps the newest copy of one page load's diagnostics (src/monitor/report.ts
 * sends the whole picture each time), in the option for the day it opened.
 * Fields of the wrong type are dropped, as above; times arrive as "ms ago"
 * and are stored as Unix seconds.
 */
function maytable_diag_record( array $diag, float $now, string $ip ): void {
	$id = $diag['boot'] ?? null;
	if ( ! is_string( $id ) || ! preg_match( '/^[a-z0-9]{6,16}$/', $id ) ) return;

	$str  = fn ( $value, int $max ) => is_string( $value ) ? mb_substr( sanitize_text_field( $value ), 0, $max ) : null;
	$int  = fn ( $value, int $max ) => is_numeric( $value ) ? (int) max( 0, min( $max, (float) $value ) ) : null;
	$bool = fn ( $value ) => is_bool( $value ) ? $value : null;
	$when = fn ( $ago, int $max = DAY_IN_SECONDS ) => is_numeric( $ago ) ? $now - max( 0, min( $max, (float) $ago / 1000 ) ) : null;

	// Request latency moves the computed open time a little each report, so
	// look on both sides of midnight before deciding the row is new.
	$loaded_at = $when( $diag['loadedAgo'] ?? null, 7 * DAY_IN_SECONDS ) ?? $now;
	$day       = wp_date( 'Ymd', (int) $loaded_at );
	$loads     = maytable_diag_day( $day );
	foreach ( array_unique( [ wp_date( 'Ymd', (int) $loaded_at - 60 ), wp_date( 'Ymd', (int) $loaded_at + 60 ) ] ) as $near ) {
		if ( $near === $day || isset( $loads[ $id ] ) ) continue;
		$near_loads = maytable_diag_day( $near );
		if ( isset( $near_loads[ $id ] ) ) [ $day, $loads ] = [ $near, $near_loads ];
	}
	$old = $loads[ $id ] ?? [];

	// The kiosk key ships in the app's JS, so anyone can send rows. Capping
	// new ones per address keeps a sender making up boot ids from pushing
	// the real rows out of the log (the rate limit alone would let them).
	if ( ! $old ) {
		$counter = 'maytable_diag_new_' . md5( $ip ) . '_' . wp_date( 'Ymd', (int) $now );
		$created = (int) get_transient( $counter ) + 1;
		if ( $created > MAYTABLE_DIAG_NEW_PER_DAY ) return;
		set_transient( $counter, $created, DAY_IN_SECONDS );
	}

	$taps   = is_array( $diag['taps'] ?? null ) ? $diag['taps'] : [];
	$errors = [];
	foreach ( array_slice( is_array( $diag['errors'] ?? null ) ? $diag['errors'] : [], -5 ) as $error ) {
		if ( ! is_array( $error ) || ! is_string( $error['message'] ?? null ) ) continue;
		$errors[] = [ 'message' => $str( $error['message'], 200 ), 'at' => $when( $error['ago'] ?? null, 7 * DAY_IN_SECONDS ) ];
	}
	$touch_changes = [];
	foreach ( array_slice( is_array( $diag['touchChanges'] ?? null ) ? $diag['touchChanges'] : [], -10 ) as $change ) {
		if ( ! is_array( $change ) || ! is_numeric( $change['points'] ?? null ) ) continue;
		$touch_changes[] = [ 'points' => $int( $change['points'], 1000 ), 'at' => $when( $change['ago'] ?? null, 7 * DAY_IN_SECONDS ) ];
	}
	$network_changes = [];
	foreach ( array_slice( is_array( $diag['networkChanges'] ?? null ) ? $diag['networkChanges'] : [], -20 ) as $change ) {
		if ( ! is_array( $change ) || ! in_array( $change['kind'] ?? null, [ 'offline', 'online', 'unreachable', 'reachable' ], true ) ) continue;
		$network_changes[] = [ 'kind' => $change['kind'], 'at' => $when( $change['ago'] ?? null, 7 * DAY_IN_SECONDS ) ];
	}
	$content = $diag['content'] ?? null;

	$loads[ $id ] = [
		// First word wins for the times that can't change, so request
		// latency doesn't nudge them about on every report.
		'loadedAt'       => $old['loadedAt'] ?? $loaded_at,
		'firstHeard'     => $old['firstHeard'] ?? $now,
		'lastHeard'      => $now,
		'closedAt'       => ( $diag['closing'] ?? false ) === true ? $now : ( $old['closedAt'] ?? null ),
		'nav'            => $str( $diag['nav'] ?? null, 20 ),
		'build'          => $str( $diag['build'] ?? null, 40 ),
		'browser'        => $str( $diag['browser'] ?? null, 80 ),
		'screen'         => $str( $diag['screen'] ?? null, 30 ),
		'viewport'       => $str( $diag['viewport'] ?? null, 30 ),
		'touchAtLoad'    => $int( $diag['touchAtLoad'] ?? null, 1000 ),
		'touchNow'       => $int( $diag['touchNow'] ?? null, 1000 ),
		'touchChanges'   => $touch_changes,
		'touchEvents'    => $bool( $diag['touchEvents'] ?? null ),
		'onlineAtLoad'   => $bool( $diag['onlineAtLoad'] ?? null ),
		'networkChanges' => $network_changes,
		'content'        => in_array( $content, [ 'cms', 'cache', 'snapshot' ], true ) ? $content : null,
		'taps'           => [
			'touch' => $int( $taps['touch'] ?? null, PHP_INT_MAX ) ?? 0,
			'mouse' => $int( $taps['mouse'] ?? null, PHP_INT_MAX ) ?? 0,
			'pen'   => $int( $taps['pen'] ?? null, PHP_INT_MAX ) ?? 0,
		],
		'firstTapAt'     => $old['firstTapAt'] ?? $when( $diag['firstTapAgo'] ?? null, 7 * DAY_IN_SECONDS ),
		'firstTapType'   => $str( $diag['firstTapType'] ?? null, 20 ),
		'heapMb'         => $int( $diag['heapMb'] ?? null, 100000 ),
		'heapPeakMb'     => $int( $diag['heapPeakMb'] ?? null, 100000 ),
		'errorCount'     => $int( $diag['errorCount'] ?? null, PHP_INT_MAX ) ?? 0,
		'errors'         => $errors,
	];

	// Oldest first, and no more than the day's cap.
	uasort( $loads, fn ( $a, $b ) => ( $a['loadedAt'] ?? 0 ) <=> ( $b['loadedAt'] ?? 0 ) );
	update_option( MAYTABLE_DIAG_DAY_PREFIX . $day, array_slice( $loads, -MAYTABLE_DIAG_MAX_PER_DAY, null, true ), false );
	if ( ! $old ) maytable_diag_add_day( $day, $now );
}

/** Notes a day as having rows, and deletes days past the keep window. */
function maytable_diag_add_day( string $day, float $now ): void {
	$days = maytable_diag_days();
	if ( in_array( $day, $days, true ) ) return;
	$days[] = $day;
	sort( $days );
	$cutoff = wp_date( 'Ymd', (int) ( $now - MAYTABLE_DIAG_KEEP_DAYS * DAY_IN_SECONDS ) );
	foreach ( $days as $i => $kept ) {
		if ( $kept >= $cutoff ) continue;
		delete_option( MAYTABLE_DIAG_DAY_PREFIX . $kept );
		unset( $days[ $i ] );
	}
	update_option( MAYTABLE_DIAG_DAYS_OPTION, array_values( $days ), false );
}

/** @return string[] Days (Ymd) with rows, oldest first. */
function maytable_diag_days(): array {
	$days = get_option( MAYTABLE_DIAG_DAYS_OPTION );
	return is_array( $days ) ? array_values( array_filter( $days, fn ( $day ) => is_string( $day ) && preg_match( '/^\d{8}$/', $day ) ) ) : [];
}

/** @return array<string, array> One day's page loads keyed by the app's boot id, oldest first. */
function maytable_diag_day( string $day ): array {
	$loads = get_option( MAYTABLE_DIAG_DAY_PREFIX . $day );
	return is_array( $loads ) ? $loads : [];
}

add_action( 'admin_menu', function () {
	add_management_page( 'Table Diagnostics', 'Table Diagnostics', 'manage_options', MAYTABLE_DIAG_PAGE, 'maytable_diag_page' );
} );

function maytable_diag_time( $at ): string {
	return $at ? wp_date( 'g:i:s a', (int) $at ) : '—';
}

/** "+42s" or "+12m": how long after the page opened. */
function maytable_diag_after( $at, $since ): string {
	if ( ! $at || ! $since ) return '';
	$seconds = max( 0, (int) round( $at - $since ) );
	return $seconds < 120 ? "+{$seconds}s" : '+' . round( $seconds / 60 ) . 'm';
}

function maytable_diag_points( int $n ): string {
	return $n === 1 ? '1 point' : "$n points";
}

/** Escaped, and red: something worth a look. */
function maytable_diag_bad( string $text ): string {
	return '<strong style="color:#b32d2e">' . esc_html( $text ) . '</strong>';
}

/** Tools → Table Diagnostics: kiosk page loads grouped by day, newest first. */
function maytable_diag_page(): void {
	$now  = microtime( true );
	$days = array_reverse( maytable_diag_days() );
	?>
	<div class="wrap">
		<h1>Table Diagnostics</h1>
		<p>
			One row per time the map opened on the kiosk, for the last 30 days, grouped by day. <strong>Start-up</strong> is the day's first; after that,
			<strong>Reopened</strong> is the browser starting again (its 30-minute reset, or a PC restart) and <strong>Reload</strong> is the page reloading itself for new content.
			Times are the site's time zone. A missing day means the map never reported that day: the PC didn't start, or had no internet all day.
		</p>
		<p>
			<strong>Touchscreen at open</strong> is what the browser reported as the map loaded. “Not detected” means Windows hadn't found the touchscreen yet: taps still work once it does, but two-finger pinch stays off until the next reload.
			<strong>Taps</strong> count every press reaching the map, by kind; touches arriving as “mouse” mean the browser isn't treating the screen as a touchscreen.
		</p>
		<?php
		$shown = 0;
		foreach ( $days as $day ) {
			$loads = maytable_diag_day( $day );
			if ( ! $loads ) continue;
			maytable_diag_day_markup( $loads, $now, $shown === 0 );
			$shown++;
		}
		if ( ! $shown ) echo '<p><em>No reports yet. They start with the next time the map opens on the kiosk.</em></p>';
		?>
	</div>
	<?php
}

/** One day: a summary line that opens to its rows. */
function maytable_diag_day_markup( array $loads, float $now, bool $open ): void {
	$first_id = array_key_first( $loads );
	$first    = $loads[ $first_id ];
	$silent   = fn ( $load ) => ! $load['closedAt'] && $load['lastHeard'] < $now - MAYTABLE_DIAG_SILENT_AFTER;
	$flags    = [
		'not detected at open' => count( array_filter( $loads, fn ( $load ) => $load['touchAtLoad'] === 0 ) ),
		'touchscreen lost'     => count( array_filter( $loads, fn ( $load ) => in_array( 0, array_column( $load['touchChanges'] ?? [], 'points' ), true ) ) ),
		'lost connection'      => count( array_filter( $loads, fn ( $load ) => (bool) array_intersect( [ 'offline', 'unreachable' ], array_column( $load['networkChanges'] ?? [], 'kind' ) ) ) ),
		'went quiet'           => count( array_filter( $loads, $silent ) ),
		'with errors'          => count( array_filter( $loads, fn ( $load ) => $load['errorCount'] > 0 ) ),
	];
	$touches  = array_sum( array_map( fn ( $load ) => $load['taps']['touch'], $loads ) );
	$summary  = [ count( $loads ) . ( count( $loads ) === 1 ? ' load' : ' loads' ), 'opened ' . maytable_diag_time( $first['loadedAt'] ), "$touches touches" ];
	?>
	<details <?php echo $open ? 'open' : ''; ?> style="margin:1em 0">
		<summary style="cursor:pointer;font-size:14px">
			<strong><?php echo esc_html( $first['loadedAt'] ? wp_date( 'D M j', (int) $first['loadedAt'] ) : '—' ); ?></strong>
			— <?php echo esc_html( implode( ' · ', $summary ) ); ?>
			<?php foreach ( $flags as $label => $count ) if ( $count ) echo ' · ' . maytable_diag_bad( "$count $label" ); ?>
		</summary>
		<table class="widefat striped" style="margin-top:.5em">
			<thead>
				<tr>
					<th>Opened</th>
					<th>Touchscreen at open</th>
					<th>First tap</th>
					<th>Taps (touch / mouse / pen)</th>
					<th>Network</th>
					<th>Last report</th>
					<th>Memory</th>
					<th>Errors</th>
					<th>Build</th>
				</tr>
			</thead>
			<tbody>
			<?php foreach ( array_reverse( $loads, true ) as $id => $load ) :
				$kind = match ( true ) {
					$id === $first_id           => 'Start-up',
					$load['nav'] === 'navigate' => 'Reopened',
					$load['nav'] === 'reload'   => 'Reload',
					default                     => (string) $load['nav'],
				};
				?>
				<tr>
					<td><?php echo esc_html( maytable_diag_time( $load['loadedAt'] ) ); ?><br><small><?php echo esc_html( $kind ); ?></small></td>
					<td>
						<?php
						$touch_at_load = $load['touchAtLoad'];
						if ( $touch_at_load === null ) echo '—';
						elseif ( $touch_at_load > 0 ) echo esc_html( 'Yes (' . maytable_diag_points( $touch_at_load ) . ')' );
						else echo maytable_diag_bad( 'Not detected' );
						foreach ( $load['touchChanges'] ?? [] as $change ) {
							$what = $change['points'] === 0 ? 'Lost' : 'Detected ' . maytable_diag_points( $change['points'] );
							echo '<br><small>' . esc_html( "$what " . maytable_diag_time( $change['at'] ) . ' (' . maytable_diag_after( $change['at'], $load['loadedAt'] ) . ')' ) . '</small>';
						}
						?>
					</td>
					<td>
						<?php if ( $load['firstTapAt'] ) : ?>
							<?php echo esc_html( maytable_diag_time( $load['firstTapAt'] ) ); ?><br>
							<small><?php echo esc_html( trim( maytable_diag_after( $load['firstTapAt'], $load['loadedAt'] ) . ' · ' . $load['firstTapType'], ' ·' ) ); ?></small>
						<?php else : ?>
							None
						<?php endif; ?>
					</td>
					<td><?php echo esc_html( "{$load['taps']['touch']} / {$load['taps']['mouse']} / {$load['taps']['pen']}" ); ?></td>
					<td>
						<?php echo $load['onlineAtLoad'] === false ? maytable_diag_bad( 'Offline at open' ) : 'Online at open'; ?><br>
						<small>
							<?php echo esc_html( match ( $load['content'] ) { 'cms' => 'Content from CMS', 'cache' => 'Content: last saved copy', 'snapshot' => 'Content: built-in copy', default => 'Content not loaded' } ); ?>
							· first report <?php echo esc_html( maytable_diag_after( $load['firstHeard'], $load['loadedAt'] ) ); ?>
						</small>
						<?php
						foreach ( $load['networkChanges'] ?? [] as $change ) {
							$what = [ 'offline' => 'Offline', 'online' => 'Back online', 'unreachable' => 'Reports failing', 'reachable' => 'Reports through again' ][ $change['kind'] ];
							$text = "$what " . maytable_diag_time( $change['at'] ) . ' (' . maytable_diag_after( $change['at'], $load['loadedAt'] ) . ')';
							echo '<br><small>' . ( in_array( $change['kind'], [ 'offline', 'unreachable' ], true ) ? maytable_diag_bad( $text ) : esc_html( $text ) ) . '</small>';
						}
						?>
					</td>
					<td>
						<?php
						if ( $load['closedAt'] ) echo esc_html( 'Closed ' . maytable_diag_time( $load['closedAt'] ) );
						elseif ( $silent( $load ) ) echo maytable_diag_bad( 'Went quiet ' . maytable_diag_time( $load['lastHeard'] ) );
						else echo esc_html( 'Reporting · ' . maytable_diag_time( $load['lastHeard'] ) );
						?>
					</td>
					<td><?php echo esc_html( $load['heapMb'] === null ? '—' : "{$load['heapMb']} MB (peak {$load['heapPeakMb']})" ); ?></td>
					<td>
						<?php if ( ! $load['errorCount'] ) : ?>
							0
						<?php else : ?>
							<details>
								<summary><?php echo maytable_diag_bad( (string) $load['errorCount'] ); ?></summary>
								<?php foreach ( $load['errors'] as $error ) : ?>
									<div><small><?php echo esc_html( maytable_diag_time( $error['at'] ) . ' — ' . $error['message'] ); ?></small></div>
								<?php endforeach; ?>
							</details>
						<?php endif; ?>
					</td>
					<td><small><?php echo esc_html( implode( ' · ', array_filter( [ $load['build'], $load['browser'], $load['screen'], $load['viewport'] ? "window {$load['viewport']}" : null ] ) ) ); ?></small></td>
				</tr>
			<?php endforeach; ?>
			</tbody>
		</table>
	</details>
	<?php
}

/* ------------------------------------------------------ admin views */

add_action( 'admin_menu', function () {
	add_menu_page( 'Table Monitor', 'Table Monitor', MAYTABLE_MONITOR_CAP, MAYTABLE_MONITOR_PAGE, function () {
		maytable_monitor_markup( 'page' );
	}, 'dashicons-visibility', 2 );
} );

add_action( 'wp_dashboard_setup', function () {
	if ( ! current_user_can( MAYTABLE_MONITOR_CAP ) ) return;
	wp_add_dashboard_widget( 'maytable_table_monitor', 'Table Monitor', function () {
		maytable_monitor_markup( 'widget' );
	} );
} );

add_action( 'admin_enqueue_scripts', function ( $hook ) {
	if ( $hook !== 'index.php' && $hook !== 'toplevel_page_' . MAYTABLE_MONITOR_PAGE ) return;
	if ( ! current_user_can( MAYTABLE_MONITOR_CAP ) ) return;

	$asset = fn ( $file ) => get_stylesheet_directory_uri() . "/assets/$file?ver=" . filemtime( get_stylesheet_directory() . "/assets/$file" );
	wp_enqueue_style( 'maytable-monitor', $asset( 'monitor.css' ), [], null );
	wp_enqueue_script( 'maytable-monitor', $asset( 'monitor.js' ), [], null, true );
	wp_add_inline_script( 'maytable-monitor', 'window.maytableMonitor = ' . wp_json_encode( [
		'endpoint' => rest_url( 'maytable/v1/activity' ),
		'nonce'    => wp_create_nonce( 'wp_rest' ),
	] ) . ';', 'before' );
} );

/** @param 'page'|'widget' $variant */
function maytable_monitor_markup( string $variant ): void {
	?>
	<div class="table-monitor table-monitor--<?php echo esc_attr( $variant ); ?>" data-table-monitor="<?php echo esc_attr( $variant ); ?>">
		<section class="table-monitor__status" aria-live="polite">
			<span class="table-monitor__dot" aria-hidden="true"></span>
			<div class="table-monitor__text">
				<?php if ( $variant === 'page' ) : ?>
					<h1 class="table-monitor__headline" data-headline>Connecting…</h1>
				<?php else : ?>
					<p class="table-monitor__headline" data-headline>Connecting…</p>
				<?php endif; ?>
				<p class="table-monitor__detail" data-detail></p>
			</div>
		</section>
		<div class="table-monitor__warning" data-warning hidden></div>
		<ol class="table-monitor__events" data-events></ol>
		<div class="table-monitor__controls">
			<button type="button" class="button" data-sound aria-pressed="false" title="Chime when someone starts using the table, even with this tab in the background">Sound</button>
			<?php if ( $variant === 'page' ) : ?>
				<button type="button" class="button" data-wake aria-pressed="false" title="Stop this device’s screen dimming or locking while this page is open">Screen</button>
			<?php else : ?>
				<a class="table-monitor__more" href="<?php echo esc_url( maytable_monitor_page_url() ); ?>">Open full screen</a>
			<?php endif; ?>
		</div>
	</div>
	<?php
}
