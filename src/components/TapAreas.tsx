import { CONFIG } from "../config";
import { useFilter } from "../hooks/FilterContext";
import { useRoute } from "../hooks/RouteContext";
import { useDestinationPins } from "../hooks/useDestinationPins";
import { usePinClick } from "../hooks/usePinClick";
import type { Point } from "../routing/types";
import type { DestinationPin } from "../types/pins";

/**
 * Each pin's tap areas, drawn in the CMS: invisible polygons in map units
 * where a tap opens the pin, exactly like its marker. Each pin's areas are
 * their own element with the marker's own tap handling (usePinClick), so a
 * tap is judged only on the finger that landed on it: another finger on
 * the map (a second hand panning, another visitor) can't make a pan read
 * as a tap here.
 *
 * Rendered under the markers, so a marker over an area takes the tap.
 * Largest pins first, so where areas overlap (a stall on a market) the
 * smaller one sits on top and takes it. Follows the markers' visibility
 * (DestinationMarkers): hidden by the category filter and while directions
 * show. ?debug=touch fills them in (index.css).
 */
export default function TapAreas() {
  const { pins } = useDestinationPins();
  const { activeCategoryId } = useFilter();
  const { displayedRoute, exiting } = useRoute();
  const routeShowing = displayedRoute !== null && !exiting;

  const withAreas = pins
    .filter((pin) => pin.tapArea?.length)
    .map((pin) => ({ pin, size: pin.tapArea!.reduce((sum, ring) => sum + Math.abs(ringArea(ring)), 0) }))
    .sort((a, b) => b.size - a.size);
  if (!withAreas.length) return null;

  return (
    <svg
      className="tap-areas pointer-events-none absolute inset-0 size-full overflow-visible"
      viewBox={`0 0 ${CONFIG.map.width} ${CONFIG.map.height}`}
    >
      {withAreas.map(({ pin }) => (
        <TapArea
          key={pin.id}
          pin={pin}
          visible={!routeShowing && (activeCategoryId === null || pin.categoryId === activeCategoryId)}
        />
      ))}
    </svg>
  );
}

function TapArea({ pin, visible }: { pin: DestinationPin; visible: boolean }) {
  const tap = usePinClick(pin.id);
  return (
    <g className={`tap-area ${visible ? "" : "tap-area-hidden"}`} data-pin-id={pin.id} data-tap-area="" {...tap}>
      {pin.tapArea!.map((ring, i) => (
        <polygon key={i} points={ring.map((p) => p.join(",")).join(" ")} fillRule="evenodd" />
      ))}
    </g>
  );
}

/** Signed shoelace area. */
function ringArea(ring: readonly Point[]): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += (ring[j]![0] + ring[i]![0]) * (ring[j]![1] - ring[i]![1]);
  return area / 2;
}
