import type { Point } from "../routing/types";

/** Shared taxonomy driving both the welcome-screen filter buttons and location pin filtering. */
export type Category = {
  id: string;
  label: string;
  /** Welcome-button glyph for a category that doesn't use the shared color flag (currently just model-homes). */
  icon?: string;
  /** Hex color for the shared flag icon (destination pin + welcome button), e.g. "#E7B78A". */
  color?: string;
};

/** Shared builder lookup, referenced by id from model homes. */
export type Builder = {
  id: string;
  name: string;
  logo?: string;
  /** Short mark shown on the model-home balloon icon, e.g. "CH". */
  abbreviation: string;
  /** Not shown yet; kept with the builder for a future builder view. */
  description?: string;
};

/** A single value, or a [min, max] range for plans that vary, e.g. 3–4 beds. */
export type NumberRange = number | readonly [number, number];

/**
 * Nudge for a pin's icon, in map units — the same artwork-pixel space as
 * `anchor`, y-down (positive y moves down, matching that space, not screen
 * convention). Scales with zoom like the road does, rather than staying a
 * fixed screen-pixel gap. Anchors are placed right on the road for
 * accurate routing/snapping, so the icon needs its own way to move off the
 * road without moving the anchor itself.
 */
type MapOffset = { x: number; y: number };

type BasePin = {
  id: string;
  /**
   * Where routes to this pin end, in artwork px (network.svg's viewBox,
   * y-down) — place it on the road the visitor should arrive by; the
   * route planner snaps it to the nearest road and warns if it's far off.
   * The debug "Find points" mode reads these off the map. The icon sits
   * here too, plus iconOffset.
   */
  anchor: Point;
  images: string[];
  address: string;
  /** Destination URL — encoded into a QR code at render time, not stored pre-rendered. */
  directionsUrl: string;
  iconOffset?: MapOffset;
  /**
   * A "PIN " layer of the map art (ArtworkPiece["id"] in
   * src/data/generated/artwork.json), picked in the CMS: shown in the
   * details view and lit above the dim overlay while directions to this pin
   * are on. An id the art no longer has is ignored (the CMS flags it).
   */
  artwork?: string;
  /** From the CMS's shared Neighborhoods list; left off when unset. */
  neighborhood?: string;
  /**
   * "Route via" points from the CMS, in artwork px and in order: directions
   * run origin -> via[0] -> ... -> anchor, each leg the shortest path,
   * instead of the plain shortest route — for when a longer road is the
   * better drive. Absent → the shortest route. See routing/planner.ts.
   */
  via?: Point[];
  /**
   * The CMS's "Let's eat!" badge box: directions to this pin mark the
   * table with the "LET'S EAT!" variant of the "you are here" badge
   * (LetsEatBadgeArtwork) in place of the usual one. Absent when unticked.
   */
  letsEatBadge?: true;
  /**
   * Tap areas drawn on the CMS's map field: closed polygons in artwork px,
   * invisible on the table, where a tap opens this pin's details like its
   * marker does (TapAreas). Absent when none are drawn.
   */
  tapArea?: Point[][];
};

export type ModelHome = BasePin & {
  kind: "model-home";
  builderId: Builder["id"];
  name: string;
  collection: string;
  squareFootage: NumberRange;
  beds: NumberRange;
  baths: NumberRange;
  /** Cars. Optional in the CMS; left off the details view when absent. */
  garage?: NumberRange;
  /** Optional in the CMS; left off the details view when absent. */
  stories?: number;
  priceText: string;
  priceValue: number;
  hours: string;
  /** Ids of the CMS's Close To choices ticked for this home; left off when none. */
  closeTo?: string[];
};

/** One of the model home filters' "I want to be close to" choices (the CMS's Close To list). */
export type FilterChoice = { id: string; label: string };

/** A "my price point is" choice: homes whose priceValue is from `min` up to `max` (no limit when absent). */
export type PriceBand = FilterChoice & { min: number; max?: number };

/** The model home filters' choices, in order, from the CMS. Either list may be empty. */
export type ModelHomeFilterOptions = { closeTo: FilterChoice[]; priceBands: PriceBand[] };

export type Location = BasePin & {
  kind: "location";
  categoryId: Category["id"];
  title: string;
  /** Blank-line-separated paragraphs; each renders as its own <p>. */
  description: string;
  /**
   * Set when the CMS's Map action is "Trail path": the admin-drawn trail,
   * one or more polylines in artwork px. "show on map" then highlights
   * these instead of routing from the table's origin. Absent → directions.
   */
  trail?: Point[][];
};

export type MapPin = ModelHome | Location;

/** Model homes have no categoryId of their own; this is their category.json id for filtering/display purposes. */
export const MODEL_HOMES_CATEGORY_ID = "model-homes";

export type DestinationPin = MapPin & {
  position: Point;
  /** Model-home only — builder abbreviation overlaid on the balloon. */
  markerLabel?: string;
  /** Location only — resolved from its category's color. */
  markerColor?: string;
  /** Location's categoryId, or MODEL_HOMES_CATEGORY_ID for a model home — normalizes both kinds for filtering. */
  categoryId: Category["id"];
};
