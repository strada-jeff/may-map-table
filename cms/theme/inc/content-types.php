<?php
/**
 * Post types and taxonomy behind each type in src/types/pins.ts. Post slugs
 * are the app's ids, so links to a pin (and its route) survive renaming it.
 *
 * Classic edit screens (show_in_rest false) keep each entry to its title and
 * ACF fields; menu order sets the order of locations in the app's drawer
 * (model homes sort by neighborhood, builder, then name).
 */

defined( 'ABSPATH' ) || exit; // Only ever loaded by WordPress.

/** Matches MODEL_HOMES_CATEGORY_ID in src/types/pins.ts. */
const MAYTABLE_MODEL_HOMES_CATEGORY = 'model-homes';

add_action( 'init', function () {
	$shared = [
		'public'       => false,
		'show_ui'      => true,
		'show_in_rest' => false,
		'supports'     => [ 'title', 'page-attributes' ],
	];

	// No Order box: the drawer sorts model homes by neighborhood, builder, then name
	// (maytable_sort_model_homes() in rest.php).
	register_post_type( 'model_home', [
		'labels'    => maytable_labels( 'Model Home', 'Model Homes' ),
		'menu_icon' => 'dashicons-admin-home',
		'supports'  => [ 'title' ],
	] + $shared );

	register_post_type( 'location', $shared + [
		'labels'    => maytable_labels( 'Location', 'Locations' ),
		'menu_icon' => 'dashicons-location',
	] );

	register_post_type( 'builder', $shared + [
		'labels'    => maytable_labels( 'Builder', 'Builders' ),
		'menu_icon' => 'dashicons-hammer',
	] );

	// Categories drive the welcome-screen buttons and the location filters.
	// "model-homes" is one of them for those buttons, but no location can be
	// in it — see the field query filter below.
	register_taxonomy( 'map_category', [ 'location' ], [
		'labels'            => maytable_labels( 'Category', 'Categories' ),
		'public'            => false,
		'show_ui'           => true,
		'show_in_rest'      => false,
		'show_admin_column' => true,
		'hierarchical'      => true,
		'meta_box_cb'       => false,
	] );

	// A shared list, so a neighborhood is spelled the same on every model
	// home and location; picked (or added) through each group's field.
	register_taxonomy( 'neighborhood', [ 'model_home', 'location' ], [
		'labels'            => maytable_labels( 'Neighborhood', 'Neighborhoods' ),
		'public'            => false,
		'show_ui'           => true,
		'show_in_rest'      => false,
		'show_admin_column' => true,
		'hierarchical'      => false,
		'meta_box_cb'       => false,
	] );

	// The model home filters' "I want to be close to" choices, ticked on
	// each model home. A shared list like neighborhoods, ordered by its
	// terms' Order field (group_close_to.json).
	register_taxonomy( 'close_to', [ 'model_home' ], [
		'labels'            => maytable_labels( 'Close To', 'Close To' ),
		'public'            => false,
		'show_ui'           => true,
		'show_in_rest'      => false,
		'show_admin_column' => true,
		'hierarchical'      => false,
		'meta_box_cb'       => false,
	] );
} );

/** Keeps "model-homes" out of a location's Category choices. */
add_filter( 'acf/fields/taxonomy/query/name=category', function ( $args ) {
	$model_homes = get_term_by( 'slug', MAYTABLE_MODEL_HOMES_CATEGORY, 'map_category' );
	if ( $model_homes ) $args['exclude'] = [ $model_homes->term_id ];
	return $args;
} );

/**
 * Temporary, for moving locations onto the Neighborhoods list: shows the text
 * typed into the old "Neighborhood / area" field (still saved as `location`
 * meta) under the new field, until the location is saved with a neighborhood.
 * Remove it, and the old meta, once every location has one.
 */
add_filter( 'acf/prepare_field/key=field_location_neighborhood', function ( $field ) {
	$post_id = get_the_ID();
	if ( ! $post_id || has_term( '', 'neighborhood', $post_id ) ) return $field;
	$typed = trim( (string) get_post_meta( $post_id, 'location', true ) );
	if ( $typed !== '' ) {
		$field['instructions'] .= '<br><strong>Previously typed:</strong> ' . esc_html( $typed );
	}
	return $field;
} );

function maytable_labels( string $singular, string $plural ): array {
	return [
		'name'          => $plural,
		'singular_name' => $singular,
		'add_new_item'  => "Add New $singular",
		'edit_item'     => "Edit $singular",
		'new_item'      => "New $singular",
		'view_item'     => "View $singular",
		'search_items'  => "Search $plural",
		'not_found'     => 'No ' . strtolower( $plural ) . ' found',
		'all_items'     => "All $plural",
		'menu_name'     => $plural,
	];
}

/**
 * Model Homes list: Builder and Price columns after the title. Builder links
 * to the builder's edit screen. Price shows each home's Price value and the
 * price band(s) it falls in (Kiosk Settings), so a home the kiosk's price
 * filter will never find stands out; sortable by price.
 */
add_filter( 'manage_model_home_posts_columns', function ( array $columns ): array {
	$out = [];
	foreach ( $columns as $key => $label ) {
		$out[ $key ] = $label;
		if ( $key === 'title' ) $out += [ 'maytable_builder' => 'Builder', 'maytable_price' => 'Price' ];
	}
	return $out;
} );

add_action( 'manage_model_home_posts_custom_column', function ( string $column, int $post_id ) {
	if ( $column === 'maytable_builder' ) {
		$builder = get_field( 'builder', $post_id );
		$builder = $builder ? get_post( $builder ) : null;
		if ( ! $builder ) {
			echo '<span style="color:#b32d2e">No builder</span>';
			return;
		}
		$edit = get_edit_post_link( $builder );
		echo $edit
			? '<a href="' . esc_url( $edit ) . '">' . esc_html( get_the_title( $builder ) ) . '</a>'
			: esc_html( get_the_title( $builder ) );
		return;
	}
	if ( $column !== 'maytable_price' ) return;
	$value = get_field( 'price_value', $post_id );
	if ( in_array( $value, [ null, '', false ], true ) ) {
		echo '—';
		return;
	}
	echo esc_html( '$' . number_format( (float) $value ) );

	static $bands = null;
	$bands ??= maytable_model_home_filters()['priceBands'];
	if ( ! $bands ) return;
	$labels = array_column( array_filter( $bands, fn ( $band ) => (float) $value >= $band['min']
		&& ( ! isset( $band['max'] ) || (float) $value <= $band['max'] ) ), 'label' );
	echo '<br><span style="color:' . ( $labels ? '#646970' : '#b32d2e' ) . '">'
		. esc_html( $labels ? implode( ', ', $labels ) : 'No price band' ) . '</span>';
}, 10, 2 );

add_filter( 'manage_edit-model_home_sortable_columns', function ( array $columns ): array {
	$columns['maytable_price'] = 'maytable_price';
	return $columns;
} );

add_action( 'pre_get_posts', function ( WP_Query $query ) {
	if ( ! is_admin() || ! $query->is_main_query() || $query->get( 'orderby' ) !== 'maytable_price' ) return;
	$query->set( 'meta_key', 'price_value' );
	$query->set( 'orderby', 'meta_value_num' );
} );
