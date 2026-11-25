import helpIcon from "../assets/icons/help-icon.svg";
import keepInTouchIcon from "../assets/icons/keep-in-touch.svg";
import flagIcon from "../assets/icons/key-flag.svg";
import balloonIcon from "../assets/icons/key-balloon.svg";
import { useTap } from "../hooks/useTap";
import { useSideModal } from "../hooks/SideModalContext";
import { useDetails } from "../hooks/DetailsContext";
import { useRoute } from "../hooks/RouteContext";

const keyLabel = "font-vision text-[26px] font-extrabold uppercase leading-[26px] tracking-[0.52px] whitespace-nowrap";

/**
 * Figma "key/help area" (2598:6142): a white pill centred along the bottom
 * edge, on the bezel. A map key (what flags and balloons are) on the left,
 * then the help and "keep in touch" buttons. Gaps and padding are Figma's.
 * Drops off the bottom edge while a pin's details or a route is up, out of
 * the way of the panel and the route's labels.
 */
export default function KeyHelpBar() {
  const { open } = useSideModal();
  const helpTap = useTap(() => open("help"));
  const signupTap = useTap(() => open("signup"));
  const { activePinId } = useDetails();
  const { activeRoute } = useRoute();
  const hidden = activePinId !== null || activeRoute !== null;

  return (
    <div
      aria-hidden={hidden}
      className={`key-help-bar absolute bottom-[var(--bezel)] left-1/2 z-40 flex h-[124px] w-[1308px] -translate-x-1/2 items-center rounded-[110px] bg-white pl-[57px] shadow-[0_4px_10px_0_rgba(0,0,0,0.2)] transition-[translate,opacity] duration-300 ease-out ${
        hidden ? "pointer-events-none translate-y-[calc(100%+var(--bezel)+20px)] opacity-0" : ""
      }`}
    >
      <span className={`${keyLabel} text-[#939598]`}>click to view:</span>
      <span className={`${keyLabel} ml-[41px] text-mayfair-navy`}>landmarks</span>
      {/* The key's icons sit a few px below centre in Figma. */}
      <img src={flagIcon} alt="" width={76.643} height={74} className="mt-[6px] ml-[17px] max-w-none" />
      <span className={`${keyLabel} ml-[41px] text-mayfair-navy`}>model homes</span>
      <img src={balloonIcon} alt="" width={47} height={99.3598} className="mt-[7px] ml-[12px] max-w-none" />

      <button
        type="button"
        {...helpTap}
        aria-label="Help"
        className="help-cta relative ml-[50px] size-[65px] shrink-0 cursor-pointer"
      >
        {/* 85px export = the 65px circle plus its drop-shadow margin. */}
        <img src={helpIcon} alt="" className="pointer-events-none absolute left-[-10px] top-[-6px] h-[85px] w-[85px] max-w-none" />
      </button>

      <button
        type="button"
        {...signupTap}
        className="signup-cta relative ml-[24px] h-[65px] w-[312px] shrink-0 cursor-pointer rounded-full bg-mayfair-navy text-white"
      >
        <span className={`${keyLabel} absolute left-[34.5px] top-[18px]`}>keep in touch</span>
        {/* 28 x 24 export = the 24.6 x 20.6 icon plus its stroke's overhang. */}
        <img
          src={keepInTouchIcon}
          alt=""
          width={28.0862}
          height={24.0621}
          className="pointer-events-none absolute left-[243.25px] top-[20.25px] max-w-none"
        />
      </button>
    </div>
  );
}
