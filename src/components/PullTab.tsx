import type { ButtonHTMLAttributes } from "react";
import tabChevrons from "../assets/icons/tab-chevrons.svg";

// Figma "hide" tab (2603:6526): a rounded rectangle, 84px of it tucked
// under its panel's edge, the chevrons and a vertical label in the part
// that shows. Its padding around them is Figma's plus 25% (Figma's tab is
// 169 x 176: 2px left of the chevrons, 8 right of the label, 50.5 above
// and below the label's 75).
const CONTENT_WIDTH_PX = 21 + 54; // chevrons + label
const CONTENT_HEIGHT_PX = 75;
const PAD_LEFT_PX = 2 * 1.25;
const PAD_RIGHT_PX = 8 * 1.25;
const PAD_Y_PX = 50.5 * 1.25;
export const PULL_TAB_TUCK_PX = 84;
const WIDTH_PX = PULL_TAB_TUCK_PX + PAD_LEFT_PX + CONTENT_WIDTH_PX + PAD_RIGHT_PX;
const HEIGHT_PX = CONTENT_HEIGHT_PX + 2 * PAD_Y_PX;
const RADIUS_PX = 55;
// Bottom edge where the old tab's was (1793 + 250), clear of the bezel.
const TOP_PX = 2043 - HEIGHT_PX;

type PullTabProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  label: string;
  /** Which way the chevrons point: toward where the panel will go. */
  direction: "left" | "right";
  tone: "navy" | "white";
};

/**
 * The show/hide tab on a sliding panel's right edge (the drawer, the details
 * view): one size and type everywhere. Position it inside the panel; it
 * hangs off its right edge. Extra classes (a shadow, a clip) go through
 * `className`.
 */
export default function PullTab({ label, direction, tone, className = "", style, ...props }: PullTabProps) {
  return (
    <button
      type="button"
      {...props}
      className={`absolute flex items-center ${tone === "navy" ? "bg-mayfair-navy text-white" : "bg-white text-mayfair-navy"} ${className}`}
      style={{
        left: `calc(100% - ${PULL_TAB_TUCK_PX}px)`,
        top: TOP_PX,
        width: WIDTH_PX,
        height: HEIGHT_PX,
        borderRadius: RADIUS_PX,
        paddingLeft: PULL_TAB_TUCK_PX + PAD_LEFT_PX,
        ...style,
      }}
    >
      {/* The asset points up and is navy: turned to `direction`, and made
          white on the navy tab. */}
      <span aria-hidden="true" className="flex h-[31.5px] w-[21px] shrink-0 items-center justify-center">
        <img
          src={tabChevrons}
          alt=""
          width={33.0723}
          height={24.0388}
          className={`max-w-none ${direction === "left" ? "-rotate-90" : "rotate-90"} ${tone === "navy" ? "brightness-0 invert" : ""}`}
        />
      </span>
      <span className="w-[54px] text-center font-vision text-[30px] font-extrabold uppercase leading-[54px] tracking-[0.1em] [writing-mode:vertical-rl]">
        {label}
      </span>
    </button>
  );
}
