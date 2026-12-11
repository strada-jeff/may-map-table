import type { Rig } from "../lottie";
import { burstLines, centerOf, range } from "../motion";
import type { SvgModel } from "../svg-model";

// "Outer lines expand and contract in a cartoony stop-motion-like movement."
//
// Interactive: ExploreCta's button on the welcome overlay. The arrow is
// an outlined shape in the export and stays still (shape 0); the burst
// lines follow it. The label ("VIEW ALL") was taken out of the export and
// is live text in ExploreCta, so it can change without a re-export.
const FRAMES = 72;
const LINES = range(1, 16);

export default function ctaViewmap({ shapes }: SvgModel): Rig {
  return {
    frames: FRAMES,
    parts: burstLines({ lines: LINES, center: centerOf(shapes, LINES), frames: FRAMES, hold: 8 }),
    // Lines reach the frame edge; at 108% they overshoot it by ~15px.
    pad: 16,
  };
}
