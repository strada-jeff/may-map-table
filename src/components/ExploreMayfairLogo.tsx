import { useLayoutEffect, useRef } from "react";
import exploreSvg from "../assets/explore-mayfair/explore.svg?raw";
import mayfairSvg from "../assets/explore-mayfair/mayfair.svg?raw";
import pinArt from "../assets/explore-mayfair/pin.svg";

/**
 * Figma Map_start's "Explore Mayfair logo" (2394:4238) and its 2.6s intro
 * (get_motion_context): "Explore" writes itself in, stroke by stroke,
 * MAYFAIR's letters pop up left to right, then the pin drops in. Plays
 * each time `play` turns true (the welcome screen showing) and holds its
 * last frame.
 *
 * The SVGs are inlined so their parts can move: "Explore"'s fill is
 * revealed by a mask of 12 hand-drawn strokes (Figma's "handwritten
 * stroke mask"), each drawn on by its dash; MAYFAIR's 7 letters each pop
 * on their own.
 */
const DURATION_MS = 2600;

// Motion's named eases, as Figma's code gives them.
const EASE_OUT = "cubic-bezier(0, 0, 0.58, 1)";
const EASE_IN_OUT = "cubic-bezier(0.42, 0, 0.58, 1)";
const DRAW = "cubic-bezier(0.25, 0.18, 0.75, 0.82)";

// Each mask stroke, in the SVG's order: when it starts and finishes
// drawing, as fractions of the 2.6s. It fades up over its first ~28ms (so
// its round cap isn't a dot before it draws).
const STROKES: [start: number, end: number][] = [
  [0.015, 0.054], // E • top flourish
  [0.046, 0.1], // E • downstroke
  [0.088, 0.115], // E • crossbar
  [0.108, 0.138], // E • baseline
  [0.119, 0.165], // x • curved downstroke
  [0.15, 0.181], // x • diagonal
  [0.169, 0.208], // p • downstroke
  [0.188, 0.242], // p • loop
  [0.227, 0.288], // l • ascending loop
  [0.283, 0.335], // o • loop
  [0.327, 0.381], // r • shoulder
  [0.373, 0.438], // e • final loop
];

// When each MAYFAIR letter, left to right, starts its pop.
const LETTER_STARTS = [0.2692, 0.3038, 0.3385, 0.3731, 0.4077, 0.4423, 0.4769];
const PIN_START = 0.55;

type Track = { values: (string | number)[]; times: number[]; eases: string[] };

/** Animates one CSS property through Figma's keyframes, over the whole 2.6s. */
function animate(el: Element, property: string, { values, times, eases }: Track): Animation {
  return el.animate(
    values.map((value, i) => ({ [property]: value, offset: times[i], easing: eases[i] ?? "linear" })),
    { duration: DURATION_MS, fill: "both" },
  );
}

function strokeTracks([start, end]: [number, number]): Record<string, Track> {
  return {
    opacity: { values: [0, 0, 1, 1], times: [0, start, start + 0.0108, 1], eases: ["linear", EASE_OUT, "linear"] },
    strokeDasharray: { values: ["0 1", "0 1", "1 1", "1 1"], times: [0, start, end, 1], eases: ["linear", DRAW, "linear"] },
  };
}

function letterTracks(s: number): Record<string, Track> {
  return {
    opacity: { values: [0, 0, 1, 1], times: [0, s, s + 0.0212, 1], eases: [EASE_OUT, EASE_OUT, "linear"] },
    scale: {
      values: [0.38, 0.38, 1.12, 0.97, 1, 1],
      times: [0, s, s + 0.0692, s + 0.1115, s + 0.15, 1],
      eases: [EASE_OUT, EASE_OUT, EASE_IN_OUT, EASE_OUT, "linear"],
    },
    translate: {
      values: ["0 26px", "0 26px", "0 -5px", "0 0", "0 0"],
      times: [0, s, s + 0.0692, s + 0.15, 1],
      eases: [EASE_OUT, EASE_OUT, EASE_OUT, "linear"],
    },
  };
}

const s = PIN_START;
const PIN_TRACKS: Record<string, Track> = {
  opacity: { values: [0, 0, 1, 1], times: [0, s, 0.5673, 1], eases: [EASE_OUT, EASE_OUT, "linear"] },
  rotate: { values: ["-12deg", "-12deg", "4deg", "0deg", "0deg"], times: [0, s, 0.6231, 0.7346, 1], eases: [EASE_OUT, EASE_OUT, EASE_OUT, "linear"] },
  scale: {
    values: [0.12, 0.12, 1.2, 0.93, 1, 1],
    times: [0, s, 0.6231, 0.6731, 0.7346, 1],
    eases: [EASE_OUT, EASE_OUT, EASE_IN_OUT, EASE_OUT, "linear"],
  },
  translate: { values: ["0 35px", "0 35px", "0 -8px", "0 0", "0 0"], times: [0, s, 0.6231, 0.7346, 1], eases: [EASE_OUT, EASE_OUT, EASE_OUT, "linear"] },
};

export default function ExploreMayfairLogo({ play, className }: { play: boolean; className?: string }) {
  const exploreRef = useRef<HTMLDivElement | null>(null);
  const mayfairRef = useRef<HTMLDivElement | null>(null);
  const pinRef = useRef<HTMLImageElement | null>(null);

  // Before paint, so the finished logo never flashes ahead of its intro.
  useLayoutEffect(() => {
    if (!play) return;
    const animations: Animation[] = [];
    const run = (el: Element, tracks: Record<string, Track>) => {
      for (const [property, track] of Object.entries(tracks)) animations.push(animate(el, property, track));
    };

    exploreRef.current?.querySelectorAll("mask path").forEach((path, i) => {
      const stroke = STROKES[i];
      // Dashes in fractions of the stroke's own length.
      path.setAttribute("pathLength", "1");
      if (stroke) run(path, strokeTracks(stroke));
    });
    // Left to right, whatever order the SVG lists them in.
    const letters = [...(mayfairRef.current?.querySelectorAll<SVGPathElement>("path") ?? [])].sort(
      (a, b) => a.getBBox().x - b.getBBox().x,
    );
    letters.forEach((letter, i) => run(letter, letterTracks(LETTER_STARTS[i] ?? LETTER_STARTS.at(-1)!)));
    if (pinRef.current) run(pinRef.current, PIN_TRACKS);

    return () => animations.forEach((a) => a.cancel());
  }, [play]);

  return (
    // Figma's group, its three parts placed as laid out there.
    <div role="img" aria-label="Explore Mayfair" className={`explore-mayfair-logo relative h-[780.12px] w-[1147.54px] shrink-0 ${className ?? ""}`}>
      <div
        ref={mayfairRef}
        className="explore-mayfair-logo-mayfair absolute top-[179.77px] left-0 h-[371.1px] w-[1147.54px]"
        dangerouslySetInnerHTML={{ __html: mayfairSvg }}
      />
      <div
        ref={exploreRef}
        className="explore-mayfair-logo-explore absolute top-0 left-[368.61px] h-[247.91px] w-[410.9px]"
        dangerouslySetInnerHTML={{ __html: exploreSvg }}
      />
      <img
        ref={pinRef}
        src={pinArt}
        alt=""
        className="explore-mayfair-logo-pin absolute top-[514.86px] left-[454.84px] h-[265.27px] w-[237.83px]"
      />
    </div>
  );
}
