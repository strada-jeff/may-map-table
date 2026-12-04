import { useRef } from "react";
import { useDetails } from "./DetailsContext";
import { useMapControls } from "./MapControlsContext";
import { useTap, type TapHandlers } from "./useTap";
import { useTouchSettings } from "./touchSettings";
import type { Transform } from "./mapTransform";
import type { DestinationPin } from "../types/pins";

/**
 * A tap on the map: useTap's own movement check, plus the map-drift guard
 * below. `onTap` gets where the finger lifted, in client px. Shared by the
 * pin markers (usePinClick) and the map's own taps on artwork and tap
 * areas (useMapTargetTap), so all of them follow the same rules.
 *
 * A tap is dropped if the map moved more than the finger did: in a
 * two-finger pinch, the finger that landed on the pin can stay perfectly
 * still while the other one zooms, and lifting it shouldn't then open that
 * pin. Measured relative to the finger rather than as a fixed limit, since
 * a one-finger tap's own jitter moves the map by the same amount once it's
 * past the pan threshold.
 */
export function useMapTap(onTap: (at: { x: number; y: number }) => void): TapHandlers {
  const controls = useMapControls();
  const { maxMovePx, minContactMs, mapDriftSlackPx, maxScaleChange } = useTouchSettings().pinTap;
  const start = useRef<{ x: number; y: number; transform: Transform } | null>(null);
  const end = useRef({ x: 0, y: 0 });

  const tap = useTap(
    () => {
      const down = start.current;
      if (down) {
        const now = controls.state;
        const travel = Math.hypot(end.current.x - down.x, end.current.y - down.y);
        const drift = Math.hypot(now.x - down.transform.x, now.y - down.transform.y);
        if (
          drift > travel + mapDriftSlackPx ||
          Math.abs(now.scale / down.transform.scale - 1) > maxScaleChange
        ) {
          return;
        }
      }
      onTap(end.current);
    },
    { maxMovePx, minContactMs },
  );

  return {
    ...tap,
    onPointerDown: (e) => {
      start.current = { x: e.clientX, y: e.clientY, transform: controls.state };
      tap.onPointerDown(e);
    },
    onPointerUp: (e) => {
      end.current = { x: e.clientX, y: e.clientY };
      tap.onPointerUp(e);
    },
  };
}

/** Shared by both marker types — a pin tap always opens its details view. */
export function usePinClick(pinId: DestinationPin["id"]): TapHandlers {
  const { openDetails } = useDetails();
  return useMapTap(() => openDetails(pinId));
}
