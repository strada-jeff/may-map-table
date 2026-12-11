import { useState } from "react";
import { MODEL_HOMES_CATEGORY_ID, type Category } from "../types/pins";
import ExploreMayfairLogo from "./ExploreMayfairLogo";
import TextIconCta from "./TextIconCta";
import ExploreCta from "./ExploreCta";
import { ModelHomeFilterGroups, ViewModelHomesButton } from "./ModelHomeFilters";
import { useCategories } from "../hooks/useCategories";
import { useFilter } from "../hooks/FilterContext";
import { useWelcome } from "../hooks/WelcomeContext";
import { useDrawer } from "../hooks/DrawerContext";

// Only clicking a button should dismiss the overlay — clicks on the
// backdrop itself must not, so background activity never bubbles up to
// the window-level idle listener.
const stopBubble = (e: { stopPropagation: () => void }) => e.stopPropagation();

export default function WelcomeOverlay() {
  const { isIdle, dismiss, explore } = useWelcome();
  const categories = useCategories();
  const { setActiveCategoryId, modelHomeFilters, setModelHomeFilters } = useFilter();
  const { setOpen: setDrawerOpen } = useDrawer();
  // Set by whichever button dismissed the overlay. The logo only zooms up
  // toward the viewer on the way out via "view the map"; it has no
  // transition otherwise, so it snaps back to normal size when the overlay
  // returns.
  const [exitByExplore, setExitByExplore] = useState(false);
  const logoZooming = exitByExplore && !isIdle;
  // The band's ticks are a draft that "view model homes" applies; each
  // return of the screen starts it from the filters in force (cleared by
  // the idle reset).
  const [filterDraft, setFilterDraft] = useState(modelHomeFilters);
  const [wasIdle, setWasIdle] = useState(isIdle);
  if (isIdle !== wasIdle) {
    setWasIdle(isIdle);
    if (isIdle) setFilterDraft(modelHomeFilters);
  }

  const viewCategory = (categoryId: Category["id"]) => {
    setExitByExplore(false);
    setActiveCategoryId(categoryId);
    // Open the drawer alongside the filter (same batch), so the
    // category fit in FilterEffects frames pins clear of it.
    setDrawerOpen(true);
    dismiss();
  };

  return (
    <div
      className={`absolute inset-0 z-50 flex flex-col overflow-hidden items-center bg-mayfair-navy/92 px-6 pt-[199px] text-center transition-opacity duration-700 ${
        isIdle ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
      onPointerDown={stopBubble}
      onTouchStart={stopBubble}
      onWheel={stopBubble}
      onKeyDown={stopBubble}
    >
      <ExploreMayfairLogo
        play={isIdle}
        className={logoZooming ? "scale-250 transition-transform duration-700 ease-in" : ""}
      />

      {/* Figma Map_start's "model homes" band (2681:13906): the model home
          filters between two rules, with model homes' own CTA. The CTA is
          centered on the band, the filters hang from its top, their
          choices wrapping within their columns (the band grows if the CMS
          has more than two rows' worth). */}
      <div className="welcome-model-homes mt-[125px] flex min-h-[260px] w-[2202px] shrink-0 items-center border-y-[1.5px] border-mayfair-blue pl-[43px] pr-[50px]">
        <ModelHomeFilterGroups
          selection={filterDraft}
          onChange={setFilterDraft}
          layout="wrap"
          className="flex flex-1 self-start"
          closeToClassName="w-[783px] pt-[47.5px] pr-[57px] pb-[56px]"
          priceClassName="flex-1 pt-[47.5px] pr-[48px] pb-[56px]"
        />
        <ViewModelHomesButton
          onClick={() => {
            setModelHomeFilters(filterDraft);
            viewCategory(MODEL_HOMES_CATEGORY_ID);
          }}
        />
      </div>

      {/* The other categories, as wide together as the band's contents,
          each growing from its own width. */}
      <div className="welcome-categories mt-[58px] flex w-[2109px] shrink-0 gap-[24px]">
        {categories
          .filter((category) => category.id !== MODEL_HOMES_CATEGORY_ID)
          .map((category) => (
            <TextIconCta
              key={category.id}
              text={`view ${category.label.replace(/^See /i, "")}`}
              icon={category.icon}
              color={category.color}
              onClick={() => viewCategory(category.id)}
              className="grow"
            />
          ))}
      </div>

      <div className="mt-[172px]">
        <ExploreCta
          onClick={() => {
            setExitByExplore(true);
            explore();
          }}
          visible={isIdle}
        />
      </div>
    </div>
  );
}
