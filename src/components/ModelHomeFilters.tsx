import { useState } from "react";
import { useTap } from "../hooks/useTap";
import { useFilter } from "../hooks/FilterContext";
import { useModelHomeFilterOptions } from "../hooks/useModelHomeFilterOptions";
import type { ModelHomeFilterSelection } from "../data/modelHomeFilters";
import { MODEL_HOMES_CATEGORY_ID, type FilterChoice } from "../types/pins";
import RoundCloseButton from "./RoundCloseButton";
import checkIcon from "../assets/icons/filter-check.svg";
import balloonIcon from "../assets/icons/cta-balloon.svg";

/**
 * The model homes filter overlay (Figma edit_filters, 2702:14413), a
 * SidePanel mode opened from the drawer's "edit model home filters" link:
 * the CMS's "close to" and price band choices as two columns of
 * checkboxes, a "view model homes" CTA, and the shared close button.
 *
 * Ticks are a draft, starting from the filters in force each time the
 * overlay opens: "view model homes" applies them, close drops them.
 */
export default function ModelHomeFilters({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { modelHomeFilters, setModelHomeFilters, setActiveCategoryId } = useFilter();
  const [draft, setDraft] = useState(modelHomeFilters);
  // Restart the draft on each opening (the panel stays mounted between).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(modelHomeFilters);
  }

  return (
    // Figma has the block's top at 749px, 119px below where centering
    // would put it: the top padding is twice that, as the panel centers.
    <div className="model-home-filters flex flex-col items-center pt-[238px]">
      <ModelHomeFilterGroups
        selection={draft}
        onChange={setDraft}
        layout="column"
        className="flex text-left"
        closeToClassName="w-[488px]"
        priceClassName="w-[272px]"
      />

      <ViewModelHomesButton
        onClick={() => {
          setModelHomeFilters(draft);
          setActiveCategoryId(MODEL_HOMES_CATEGORY_ID);
          onClose();
        }}
        className="mt-[134px]"
      />

      <RoundCloseButton onClose={onClose} className="mt-[210px]" />
    </div>
  );
}

/**
 * The "I want to be close to" and "my price point is" groups, from the
 * CMS's choices; a group with no choices is left out. `column` is the
 * overlay's one choice per row; `wrap` is the welcome screen's band,
 * choices flowing along rows.
 */
export function ModelHomeFilterGroups({
  selection,
  onChange,
  layout,
  className,
  closeToClassName,
  priceClassName,
}: {
  selection: ModelHomeFilterSelection;
  onChange: (next: ModelHomeFilterSelection) => void;
  layout: "column" | "wrap";
  className?: string;
  closeToClassName?: string;
  priceClassName?: string;
}) {
  const options = useModelHomeFilterOptions();

  return (
    <div className={className}>
      {options.closeTo.length > 0 && (
        <FilterGroup
          heading="i want to be close to:"
          choices={options.closeTo}
          selected={selection.closeTo}
          onChange={(closeTo) => onChange({ ...selection, closeTo })}
          layout={layout}
          itemGap={57}
          className={closeToClassName}
        />
      )}
      {options.priceBands.length > 0 && (
        <FilterGroup
          heading="my price point is:"
          choices={options.priceBands}
          selected={selection.priceBands}
          onChange={(priceBands) => onChange({ ...selection, priceBands })}
          layout={layout}
          itemGap={48}
          className={priceClassName}
        />
      )}
    </div>
  );
}

/** Figma's "view model homes" CTA: a 495px pill with the balloon. */
export function ViewModelHomesButton({ onClick, className }: { onClick: () => void; className?: string }) {
  const tap = useTap(onClick);

  return (
    <button
      type="button"
      {...tap}
      className={`view-model-homes flex h-[78px] w-[495px] shrink-0 items-center justify-center gap-[32px] rounded-full border-[3.5px] border-mayfair-blue font-vision text-[26px] font-extrabold uppercase leading-none tracking-[2.6px] whitespace-nowrap text-white ${className ?? ""}`}
    >
      view model homes
      <img src={balloonIcon} alt="" className="h-[60.56px] w-[31.06px]" />
    </button>
  );
}

/** A heading over its checkboxes, one per row or wrapping along rows (`itemGap` apart). */
function FilterGroup({
  heading,
  choices,
  selected,
  onChange,
  layout,
  itemGap,
  className,
}: {
  heading: string;
  choices: readonly FilterChoice[];
  selected: ReadonlySet<string>;
  onChange: (next: ReadonlySet<string>) => void;
  layout: "column" | "wrap";
  itemGap: number;
  className?: string;
}) {
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };

  return (
    <div role="group" aria-label={heading} className={`model-home-filters-group flex flex-col text-left ${className ?? ""}`}>
      <p className="font-vision text-[26px] font-extrabold uppercase leading-none tracking-[2.6px] whitespace-nowrap text-mayfair-blue [text-box:trim-both_cap_alphabetic]">
        {heading}
      </p>
      <div
        className={`mt-[40px] flex ${layout === "column" ? "flex-col items-start" : "flex-wrap"}`}
        style={{ rowGap: 30, columnGap: itemGap }}
      >
        {choices.map((choice) => (
          <FilterCheckbox
            key={choice.id}
            label={choice.label}
            checked={selected.has(choice.id)}
            onToggle={() => toggle(choice.id)}
          />
        ))}
      </div>
    </div>
  );
}

/** Figma's checkbox (2681:13819): a 34px box, white with a navy check when ticked, and its label. */
function FilterCheckbox({ label, checked, onToggle }: { label: string; checked: boolean; onToggle: () => void }) {
  const tap = useTap(onToggle);

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      {...tap}
      className={`model-home-filters-checkbox flex h-[34px] items-center gap-[19px] font-vision text-[26px] font-extrabold uppercase leading-none tracking-[2.6px] whitespace-nowrap ${
        checked ? "text-white" : "text-mayfair-blue"
      }`}
    >
      <span
        className={`flex size-[34px] shrink-0 items-center justify-center border-[3.5px] ${
          checked ? "border-white bg-white" : "border-mayfair-blue"
        }`}
      >
        {checked && <img src={checkIcon} alt="" className="h-[16.24px] w-[21.4px] max-w-none" />}
      </span>
      {label}
    </button>
  );
}
