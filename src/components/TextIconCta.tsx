import ButtonFlagIcon from "./ButtonFlagIcon";
import { useTap } from "../hooks/useTap";

type TextIconCtaProps = {
  text: string;
  /** Static glyph for a category with no flag color, e.g. model homes. */
  icon?: string;
  /** Flag color for a category using the shared flag icon. */
  color?: string;
  onClick: () => void;
  className?: string;
};

export default function TextIconCta({
  text,
  icon,
  color,
  onClick,
  className,
}: TextIconCtaProps) {
  const tap = useTap(onClick);

  return (
    <button
      type="button"
      {...tap}
      className={`flex h-[78px] items-center justify-center gap-[18px] whitespace-nowrap rounded-full border-[3.5px] border-mayfair-blue px-[40px] text-white ${className ?? ""}`}
    >
      <span className="font-vision text-[26px] font-extrabold uppercase leading-none tracking-[0.1em]">
        {text}
      </span>
      {/* Fixed 96x66 slot (the flag artwork's own box) so the balloon glyph
          lines up with the flags instead of shrinking the button. */}
      <span className="flex h-[66px] w-[96px] shrink-0 items-center justify-center">
        {color ? (
          <ButtonFlagIcon color={color} className="size-full" />
        ) : (
          <img src={icon} alt="" className="h-[60px] w-[31px]" />
        )}
      </span>
    </button>
  );
}
