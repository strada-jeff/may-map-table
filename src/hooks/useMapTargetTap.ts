import { useEffect } from "react";
import { artworkPiece } from "../data/artwork";
import { artworkHitDistance, prepareArtworkHit } from "../data/artworkHit";
import type { Point } from "../routing/types";
import type { DestinationPin } from "../types/pins";
import { useDetails } from "./DetailsContext";
import { useFilter } from "./FilterContext";
import { useMapControls } from "./MapControlsContext";
import { useRoute } from "./RouteContext";
import { useDestinationPins } from "./useDestinationPins";
import { useTouchSettings } from "./touchSettings";
import { useMapTap } from "./usePinClick";
import type { TapHandlers } from "./useTap";

/** What a map tap landed on: a pin's painted art, or a tap area drawn for it in the CMS. */
export type MapTarget = { pin: DestinationPin; via: "artwork" | "area" };

/**
 * The pin a tap at `point` (map units) is for, or null. A pin's painted art
 * comes first (visible art beats an invisible area), then its tap areas.
 * Taps within `tolerance` map units count too, and the nearest wins. On a
 * tie (overlapping art or areas, e.g. a stall on a market) the smaller one
 * wins: the catalog doesn't keep base.svg's stacking order, and a small
 * thing drawn over a big one is the likelier target.
 */
export function mapTargetAt(pins: readonly DestinationPin[], point: Point, tolerance: number): MapTarget | null {
  return (
    nearest(pins, "artwork", (pin) => {
      const piece = artworkPiece(pin.artwork);
      if (!piece) return null;
      const distance = artworkHitDistance(piece, point, tolerance);
      return distance === null ? null : { distance, size: piece.box[2] * piece.box[3] };
    }) ??
    nearest(pins, "area", (pin) => {
      let hit: Hit | null = null;
      for (const ring of pin.tapArea ?? []) {
        const distance = ringDistance(ring, point);
        if (distance > tolerance) continue;
        const size = Math.abs(ringArea(ring));
        if (!hit || distance < hit.distance || (distance === hit.distance && size < hit.size)) hit = { distance, size };
      }
      return hit;
    })
  );
}

type Hit = { distance: number; size: number };

function nearest(
  pins: readonly DestinationPin[],
  via: MapTarget["via"],
  hitOf: (pin: DestinationPin) => Hit | null,
): MapTarget | null {
  let best: (Hit & { pin: DestinationPin }) | null = null;
  for (const pin of pins) {
    const hit = hitOf(pin);
    if (!hit) continue;
    if (!best || hit.distance < best.distance || (hit.distance === best.distance && hit.size < best.size))
      best = { ...hit, pin };
  }
  return best ? { pin: best.pin, via } : null;
}

/** 0 inside the closed ring (even-odd), else the distance to its nearest edge. */
function ringDistance(ring: readonly Point[], [x, y]: Point): number {
  let inside = false;
  let nearestEdge = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    const dx = xj - xi;
    const dy = yj - yi;
    const t = dx || dy ? Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / (dx * dx + dy * dy))) : 0;
    nearestEdge = Math.min(nearestEdge, Math.hypot(x - (xi + t * dx), y - (yi + t * dy)));
  }
  return inside ? 0 : nearestEdge;
}

/** Signed shoelace area. */
function ringArea(ring: readonly Point[]): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += (ring[j]![0] + ring[i]![0]) * (ring[j]![1] - ring[i]![1]);
  return area / 2;
}

/** Pins a visitor can tap right now: the same rule as their markers (DestinationMarkers). */
export function useTappablePins(): DestinationPin[] {
  const { pins } = useDestinationPins();
  const { activeCategoryId } = useFilter();
  const { displayedRoute, exiting } = useRoute();
  if (displayedRoute !== null && !exiting) return [];
  return pins.filter((pin) => activeCategoryId === null || pin.categoryId === activeCategoryId);
}

/**
 * Taps on the map itself (MapView's viewport): a tap on a pin's art, or in
 * a tap area drawn for it in the CMS, opens its details, as its marker
 * does. The art is baked into the tiles, so this hit-tests in map units
 * (src/data/artworkHit.ts). Marker taps never get here: they stop
 * propagation once handled.
 */
export function useMapTargetTap(): TapHandlers {
  const controls = useMapControls();
  const { openDetails } = useDetails();
  const { pins } = useDestinationPins();
  const tappable = useTappablePins();
  const { artTolerancePx } = useTouchSettings().pinTap;

  // Rasterize every pin's art mask once the pins load, one at a time in
  // idle moments, so the first tap doesn't wait on it.
  useEffect(() => {
    let cancelled = false;
    const queue = pins.flatMap((pin) => artworkPiece(pin.artwork) ?? []);
    const next = () => {
      const piece = queue.shift();
      if (cancelled || !piece) return;
      void prepareArtworkHit(piece).then(() => requestIdleCallback(next));
    };
    const id = requestIdleCallback(next);
    return () => {
      cancelled = true;
      cancelIdleCallback(id);
    };
  }, [pins]);

  const tap = useMapTap(({ x, y }) => {
    const point = controls.clientToContent(x, y);
    const target = mapTargetAt(tappable, [point.x, point.y], artTolerancePx / controls.state.scale);
    if (target) openDetails(target.pin.id);
  });
  // A keyboard click on the viewport has no position: nothing to open.
  return { ...tap, onClick: () => {} };
}
