import { useRef } from "react";
import { useLottieAnimation } from "../hooks/useLottieAnimation";
import { useTap } from "../hooks/useTap";

// cta_viewmap's comp (Figma's 368x339 frame inside build-lottie's 16px pad)
// and the center of the circle Figma laid it out around (hidden in the
// design, so not in the export) — centered on the button, with the
// radiating lines overflowing it.
const COMP_WIDTH = 400;
const COMP_HEIGHT = 371;
const CENTER_X = 199.4;
const CENTER_Y = 188.2;
const BUTTON_SIZE = 299;
// The label's cap top in the comp (Figma "CTA - view all", 2394:4242: 113px
// into its 368x339 frame, plus build-lottie's 16px pad). Live text rather
// than part of the animation, so it can change without a re-export.
const LABEL_TOP = 129;

type ExploreCtaProps = {
  onClick: () => void;
  /** Whether the welcome overlay is showing; the animation pauses while it's faded out. */
  visible: boolean;
};

export default function ExploreCta({ onClick, visible }: ExploreCtaProps) {
  const tap = useTap(onClick);
  const animationRef = useRef<HTMLDivElement | null>(null);
  useLottieAnimation(animationRef, "cta_viewmap", { active: visible });

  return (
    <button
      type="button"
      aria-label="View all"
      {...tap}
      className="explore-cta relative"
      style={{ width: BUTTON_SIZE, height: BUTTON_SIZE }}
    >
      <div
        ref={animationRef}
        className="explore-cta-animation pointer-events-none absolute"
        style={{
          left: BUTTON_SIZE / 2 - CENTER_X,
          top: BUTTON_SIZE / 2 - CENTER_Y,
          width: COMP_WIDTH,
          height: COMP_HEIGHT,
        }}
      />
      <span
        className="explore-cta-label pointer-events-none absolute inset-x-0 font-vision text-[42px] font-extrabold uppercase leading-[46px] tracking-[4.2px] text-white [text-box:trim-both_cap_alphabetic]"
        style={{ top: BUTTON_SIZE / 2 - CENTER_Y + LABEL_TOP }}
      >
        view
        <br />
        all
      </span>
    </button>
  );
}
