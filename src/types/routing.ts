import type { Point } from "../routing/types";

/** The route currently drawn on the map, if any. */
export type ActiveRoute = {
  /**
   * "directions": a planned route from the origin, drawn with an arrowhead.
   * "trail": the destination's admin-drawn trail (Location.trail) — no
   * arrowhead, and the origin is only shown for orientation.
   */
  kind: "directions" | "trail";
  destinationId: string;
  originId: string;
  /** Polylines in artwork px; directions always have exactly one. */
  lines: Point[][];
};
