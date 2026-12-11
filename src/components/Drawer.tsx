import { useMemo, useRef } from "react";
import { useDestinationPins } from "../hooks/useDestinationPins";
import { useCategories } from "../hooks/useCategories";
import { useBuilders } from "../hooks/useBuilders";
import { useFilter } from "../hooks/FilterContext";
import { useDrawer } from "../hooks/DrawerContext";
import { useSideModal } from "../hooks/SideModalContext";
import { MODEL_HOMES_CATEGORY_ID } from "../types/pins";
import { usePinVisible } from "../hooks/usePinVisible";
import { useModelHomeFilterOptions } from "../hooks/useModelHomeFilterOptions";
import editPencil from "../assets/icons/edit-pencil.svg";
import { drawerTransform, useDrawerSwipe } from "../hooks/useDrawerSwipe";
import DrawerCard from "./DrawerCard";
import FilterChip from "./FilterChip";
import { useTap } from "../hooks/useTap";
import { CONFIG } from "../config";
import PullTab from "./PullTab";

// model-homes has no flag color of its own (it uses the balloon icon, not
// the flag) — this is only the dot shown on its filter chip.
const MODEL_HOMES_CHIP_COLOR = "#82b1dd";
const ALL_CHIP_COLOR = "#82b1dd";
const PANEL_WIDTH = CONFIG.drawer.panelWidthPx;
const PEEK_PX = CONFIG.drawer.peekPx;

export default function Drawer() {
  const { open, setOpen } = useDrawer();
  const { pins } = useDestinationPins();
  const categories = useCategories();
  const builders = useBuilders();
  const { activeCategoryId, setActiveCategoryId } = useFilter();
  const toggleTap = useTap(() => setOpen((o) => !o));
  const { open: openSideModal } = useSideModal();
  const editFiltersTap = useTap(() => openSideModal("modelHomeFilters"));
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const swipe = useDrawerSwipe(drawerRef, {
    open,
    setOpen,
    panelWidth: PANEL_WIDTH,
    peekPx: PEEK_PX,
  });

  const builderNameById = useMemo(
    () => new Map(builders.map((b) => [b.id, b.name])),
    [builders],
  );
  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const pinVisible = usePinVisible();
  const visiblePins = pins.filter(pinVisible);
  const filterOptions = useModelHomeFilterOptions();
  const modelHomesPicked = activeCategoryId === MODEL_HOMES_CATEGORY_ID;
  const canEditFilters = filterOptions.closeTo.length > 0 || filterOptions.priceBands.length > 0;

  return (
    <div
      ref={drawerRef}
      {...swipe}
      className="drawer absolute left-0 top-0 z-[45] h-full select-none transition-transform duration-300 ease-out"
      style={{ transform: drawerTransform(open, PEEK_PX) }}
    >
      <div className="flex h-full flex-col bg-mayfair-navy" style={{ width: PANEL_WIDTH }}>
        <div className="relative min-h-0 flex-1">
          {/* Cards and chips fade out while closed: the peek is wide enough
              (to clear the bezel) that their right edges would show in it. */}
          <div className={`drawer-scroll transition-opacity duration-300 ${open ? "" : "opacity-0"} ml-[calc(var(--bezel)+31px)] flex h-full flex-col gap-[14px] overflow-y-auto pb-[152px] pl-[34px] pr-[64px] pt-[calc(var(--bezel)+51px)]`}>
            {modelHomesPicked && visiblePins.length === 0 && pins.length > 0 && (
              <p className="drawer-no-matches pt-[40px] font-vision text-[26px] font-extrabold uppercase leading-[40px] tracking-[2.6px] text-white">
                No model homes match those filters.
              </p>
            )}
            {visiblePins.map((pin) => (
              <DrawerCard
                key={pin.id}
                pin={pin}
                category={categoryById.get(pin.categoryId)}
                builderName={
                  pin.kind === "model-home"
                    ? builderNameById.get(pin.builderId)
                    : undefined
                }
              />
            ))}
          </div>

          {/* The gradient span of Figma's fade; below it the panel's own
              navy behind the chips is the fade's solid part. */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[152px] bg-gradient-to-b from-mayfair-navy/0 to-mayfair-navy" />
        </div>

        <div className={`flex shrink-0 flex-wrap items-center transition-opacity duration-300 ${open ? "" : "opacity-0"} gap-x-[20px] gap-y-[25px] pb-[calc(var(--bezel)+63px)] pl-[calc(var(--bezel)+82px)] pr-[60px] pt-[6px]`}>
          <FilterChip
            label="all"
            color={ALL_CHIP_COLOR}
            selected={activeCategoryId === null}
            onClick={() => setActiveCategoryId(null)}
          />
          {categories.map((category) => (
            <FilterChip
              key={category.id}
              label={category.label.replace(/^See /i, "")}
              color={category.color ?? MODEL_HOMES_CHIP_COLOR}
              selected={activeCategoryId === category.id}
              onClick={() => setActiveCategoryId(category.id)}
            />
          ))}
          {/* Figma cards_overlay_models' "edit CTA" (2681:12264): under the
              chips, 25px in from them, only while model homes are the
              filter and the CMS has filter choices. Padded past its text
              for a finger, the padding eating into the row gap above. */}
          {modelHomesPicked && canEditFilters && (
            <div className="basis-full">
              <button
                type="button"
                {...editFiltersTap}
                className="drawer-edit-filters -mb-[14px] ml-[25px] mt-[-11px] flex items-center gap-[6px] py-[14px] font-vision text-[24px] font-extrabold uppercase leading-none whitespace-nowrap text-white"
              >
                edit model home filters
                <img src={editPencil} alt="" className="h-[9.56px] w-[22.78px] max-w-none -rotate-45" />
              </button>
            </div>
          )}
        </div>
      </div>

      <PullTab
        {...toggleTap}
        label={open ? "hide" : "show"}
        direction={open ? "left" : "right"}
        tone="navy"
      />
    </div>
  );
}
