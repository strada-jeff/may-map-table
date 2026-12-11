<?php
/**
 * GET /wp-json/maytable/v1/content — everything the app loads, in one
 * response so the kiosk always holds a consistent snapshot. Each list is
 * shaped exactly like its type in src/types/pins.ts (ACF's snake_case
 * fields mapped to the app's camelCase); src/data/api.ts validates it.
 *
 * Published entries only, so drafts are a safe place to work.
 */

defined( 'ABSPATH' ) || exit; // Only ever loaded by WordPress.

add_action( 'rest_api_init', function () {
	register_rest_route( 'maytable/v1', '/content', [
		'methods'             => 'GET',
		'permission_callback' => '__return_true',
		'callback'            => function () {
			$response = rest_ensure_response( maytable_content() );
			// The kiosk refetches on boot and on each idle reset; a short
			// cache keeps a run of them from each hitting PHP.
			$response->header( 'Cache-Control', 'public, max-age=60' );
			return $response;
		},
	] );
} );

function maytable_content(): array {
	$builders     = maytable_posts( 'builder' );
	$model_homes  = maytable_posts( 'model_home' );
	$locations    = maytable_posts( 'location' );
	$builders_out = array_map( 'maytable_builder', $builders );

	$content = [
		'categories' => maytable_categories(),
		'builders'   => $builders_out,
		'modelHomes' => maytable_sort_model_homes( array_map( 'maytable_model_home', $model_homes ), $builders_out ),
		'locations'  => array_map( 'maytable_location', $locations ),
		'modelHomeFilters' => maytable_model_home_filters(),
		'copy'       => [
			'help'   => [
				'heading' => (string) get_field( 'help_heading', 'option' ),
				'body'    => (string) get_field( 'help_body', 'option' ),
			],
			'signup' => [
				'heading' => (string) get_field( 'signup_heading', 'option' ),
				'qrValue' => (string) get_field( 'signup_qr_value', 'option' ),
			],
		],
	];

	// A hash of everything else, so any edit (a category or the kiosk copy
	// too, not just posts) tells the app to reload.
	return [ 'version' => md5( wp_json_encode( $content ) ) ] + $content;
}

/**
 * Model homes in drawer order: by neighborhood, then builder name, then home
 * name, all A–Z (so they have no Order field). Homes without a neighborhood
 * go last, and homes without a builder go last within their neighborhood.
 *
 * @param array $builders maytable_builder() rows, for the builders' names.
 */
function maytable_sort_model_homes( array $homes, array $builders ): array {
	$builder_names = array_column( $builders, 'name', 'id' );
	usort( $homes, function ( array $a, array $b ) use ( $builder_names ): int {
		$a_has = isset( $a['neighborhood'] );
		$b_has = isset( $b['neighborhood'] );
		if ( $a_has !== $b_has ) return $a_has ? -1 : 1;
		$by_neighborhood = strnatcasecmp( $a['neighborhood'] ?? '', $b['neighborhood'] ?? '' );
		if ( $by_neighborhood ) return $by_neighborhood;
		$a_builder = $builder_names[ $a['builderId'] ] ?? '';
		$b_builder = $builder_names[ $b['builderId'] ] ?? '';
		if ( ( $a_builder === '' ) !== ( $b_builder === '' ) ) return $a_builder === '' ? 1 : -1;
		return strnatcasecmp( $a_builder, $b_builder ) ?: strnatcasecmp( $a['name'], $b['name'] );
	} );
	return $homes;
}

/** @return WP_Post[] */
function maytable_posts( string $post_type ): array {
	return get_posts( [
		'post_type'      => $post_type,
		'post_status'    => 'publish',
		'posts_per_page' => -1,
		'orderby'        => [ 'menu_order' => 'ASC', 'title' => 'ASC' ],
	] );
}

function maytable_categories(): array {
	$terms = get_terms( [ 'taxonomy' => 'map_category', 'hide_empty' => false ] );
	if ( is_wp_error( $terms ) ) return [];

	$categories = array_map( function ( WP_Term $term ) {
		$category = [
			'id'    => $term->slug,
			'label' => (string) get_field( 'label', $term ),
		];
		$icon  = get_field( 'icon', $term );
		$color = get_field( 'color', $term );
		if ( $icon ) $category['icon'] = $icon;
		if ( $color ) $category['color'] = $color;
		return [ 'order' => (int) get_field( 'order', $term ), 'category' => $category ];
	}, $terms );

	usort( $categories, fn ( $a, $b ) => $a['order'] <=> $b['order'] );
	return array_column( $categories, 'category' );
}

function maytable_builder( WP_Post $post ): array {
	$builder = [
		'id'           => $post->post_name,
		'name'         => $post->post_title,
		'abbreviation' => (string) get_field( 'abbreviation', $post ),
	];
	$logo        = get_field( 'logo', $post );
	$description = get_field( 'description', $post );
	if ( $logo ) $builder['logo'] = wp_get_attachment_url( $logo );
	if ( $description ) $builder['description'] = $description;
	return $builder;
}

function maytable_model_home( WP_Post $post ): array {
	$builder = get_field( 'builder', $post );
	$home    = maytable_pin( $post ) + [
		'kind'          => 'model-home',
		'builderId'     => $builder ? get_post_field( 'post_name', $builder ) : '',
		'name'          => $post->post_title,
		'collection'    => (string) get_field( 'collection', $post ),
		'squareFootage' => maytable_range( get_field( 'square_footage', $post ) ),
		'beds'          => maytable_range( get_field( 'beds', $post ) ),
		'baths'         => maytable_range( get_field( 'baths', $post ) ),
		'priceText'     => (string) get_field( 'price_text', $post ),
		'priceValue'    => (float) get_field( 'price_value', $post ),
		'hours'         => (string) get_field( 'hours', $post ),
	];

	// Optional: left out when blank, and the table drops them from the details.
	$garage = get_field( 'garage', $post ) ?: [];
	if ( ! in_array( $garage['min'] ?? null, [ null, '' ], true ) ) $home['garage'] = maytable_range( $garage );
	$stories = get_field( 'stories', $post );
	if ( ! in_array( $stories, [ null, '', false ], true ) ) $home['stories'] = (float) $stories;
	$neighborhood = maytable_neighborhood( $post );
	if ( $neighborhood !== '' ) $home['neighborhood'] = $neighborhood;
	// ModelHome.closeTo in pins.ts: the Close To terms ticked, left off when none.
	$close_to = wp_get_post_terms( $post->ID, 'close_to', [ 'fields' => 'slugs' ] );
	if ( ! is_wp_error( $close_to ) && $close_to ) $home['closeTo'] = array_values( $close_to );

	return $home;
}

/**
 * The model home filters' choices (ModelHomeFilterOptions in pins.ts): the
 * Close To list in its Order, and Kiosk Settings' price bands in theirs.
 * A band without a label or Min is left out; Max is left off when blank
 * (no upper limit).
 */
function maytable_model_home_filters(): array {
	$terms = get_terms( [ 'taxonomy' => 'close_to', 'hide_empty' => false ] );
	$close_to = is_wp_error( $terms ) ? [] : array_map( fn ( WP_Term $term ) => [
		'order' => (int) get_field( 'order', $term ),
		'id'    => $term->slug,
		'label' => maytable_term_name( $term ),
	], $terms );
	usort( $close_to, fn ( $a, $b ) => [ $a['order'], $a['label'] ] <=> [ $b['order'], $b['label'] ] );

	$bands = [];
	foreach ( get_field( 'price_bands', 'option' ) ?: [] as $i => $row ) {
		$label = trim( (string) ( $row['label'] ?? '' ) );
		if ( $label === '' || in_array( $row['min'] ?? null, [ null, '' ], true ) ) continue;
		$band = [ 'id' => 'band-' . ( $i + 1 ), 'label' => $label, 'min' => (float) $row['min'] ];
		if ( ! in_array( $row['max'] ?? null, [ null, '' ], true ) ) $band['max'] = (float) $row['max'];
		$bands[] = $band;
	}

	return [
		'closeTo'    => array_map( fn ( $choice ) => [ 'id' => $choice['id'], 'label' => $choice['label'] ], $close_to ),
		'priceBands' => $bands,
	];
}

function maytable_location( WP_Post $post ): array {
	$category = get_field( 'category', $post );
	$location = maytable_pin( $post ) + [
		'kind'        => 'location',
		'categoryId'  => $category ? $category->slug : '',
		'title'       => $post->post_title,
		'description' => (string) get_field( 'description', $post ),
	];
	$neighborhood = maytable_neighborhood( $post );
	if ( $neighborhood !== '' ) $location['neighborhood'] = $neighborhood;
	// Location.trail in pins.ts: only when "Show on map" is Trail path and
	// one is drawn; otherwise the kiosk shows directions.
	if ( get_field( 'map_action', $post ) === 'trail' ) {
		$trail = maytable_trail( (string) get_field( 'trail', $post ) );
		if ( $trail ) $location['trail'] = $trail;
	}
	return $location;
}

/** The pin's term from the shared Neighborhoods list, or '' when none is picked. */
function maytable_neighborhood( WP_Post $post ): string {
	$term = get_field( 'neighborhood', $post );
	return $term instanceof WP_Term ? maytable_term_name( $term ) : '';
}

/** A term's name as typed: WordPress stores it HTML-escaped ("Parks &amp; Trails"). */
function maytable_term_name( WP_Term $term ): string {
	return html_entity_decode( $term->name, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
}

/**
 * The Trail path field's JSON ([[[x, y], ...], ...], drawn by
 * assets/map-field.js) as clean segments: number pairs only, and segments
 * of at least two points.
 */
function maytable_trail( string $json ): array {
	return maytable_shapes( $json, 2 );
}

/**
 * JSON shapes ([[[x, y], ...], ...], drawn by assets/map-field.js) as clean
 * point lists: number pairs only, and shapes of at least $min_points.
 */
function maytable_shapes( string $json, int $min_points ): array {
	$shapes = [];
	foreach ( (array) json_decode( $json, true ) as $shape ) {
		$points = maytable_clean_points( (array) $shape );
		if ( count( $points ) >= $min_points ) $shapes[] = $points;
	}
	return $shapes;
}

/** The Route via field's JSON ([[x, y], ...], placed by assets/map-field.js) as clean points. */
function maytable_points( string $json ): array {
	return maytable_clean_points( (array) json_decode( $json, true ) );
}

/** Number pairs only, as floats. */
function maytable_clean_points( array $points ): array {
	$clean = [];
	foreach ( $points as $point ) {
		if ( is_array( $point ) && count( $point ) === 2 && is_numeric( $point[0] ?? null ) && is_numeric( $point[1] ?? null ) ) {
			$clean[] = [ (float) $point[0], (float) $point[1] ];
		}
	}
	return $clean;
}

/** The fields every pin shares (BasePin in pins.ts). */
function maytable_pin( WP_Post $post ): array {
	$anchor = get_field( 'anchor', $post ) ?: [];
	$images = get_field( 'images', $post ) ?: [];

	$pin = [
		'id'            => $post->post_name,
		'anchor'        => [ (float) ( $anchor['x'] ?? 0 ), (float) ( $anchor['y'] ?? 0 ) ],
		'images'        => array_values( array_filter( array_map(
			fn ( $id ) => wp_get_attachment_image_url( $id, 'kiosk-gallery' ),
			$images
		) ) ),
		'address'       => (string) get_field( 'address', $post ),
		'directionsUrl' => (string) get_field( 'directions_url', $post ),
	];

	$offset = get_field( 'icon_offset', $post ) ?: [];
	$x      = (float) ( $offset['x'] ?? 0 );
	$y      = (float) ( $offset['y'] ?? 0 );
	if ( $x || $y ) $pin['iconOffset'] = [ 'x' => $x, 'y' => $y ];

	$artwork = (string) get_field( 'artwork', $post );
	if ( $artwork !== '' ) $pin['artwork'] = $artwork;

	// BasePin.via in pins.ts: the Route via points, when any are placed.
	$via = maytable_points( (string) get_field( 'route_via', $post ) );
	if ( $via ) $pin['via'] = $via;

	// BasePin.letsEatBadge in pins.ts: only sent when ticked.
	if ( get_field( 'lets_eat_badge', $post ) ) $pin['letsEatBadge'] = true;

	// BasePin.tapArea in pins.ts: the Tap area polygons, when any are drawn.
	$tap_area = maytable_shapes( (string) get_field( 'tap_area', $post ), 3 );
	if ( $tap_area ) $pin['tapArea'] = $tap_area;

	return $pin;
}

/**
 * NumberRange in pins.ts: a number, or [min, max] when the field's optional
 * max is set and differs.
 *
 * @return float|float[]
 */
function maytable_range( $field ) {
	$min = (float) ( $field['min'] ?? 0 );
	$max = $field['max'] ?? '';
	if ( $max === '' || $max === null || (float) $max === $min ) return $min;
	return [ $min, (float) $max ];
}
