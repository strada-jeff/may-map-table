import { useCallback } from "react";
import { MODEL_HOMES_CATEGORY_ID, type DestinationPin } from "../types/pins";
import { matchesModelHomeFilters } from "../data/modelHomeFilters";
import { useFilter } from "./FilterContext";
import { useModelHomeFilterOptions } from "./useModelHomeFilterOptions";

/**
 * Whether the filters leave a pin showing: in the picked category (any,
 * for "All"), and — while that's model homes — passing the model home
 * filters. Shared by the drawer's cards, the map's markers and tap areas,
 * and the fit to them (FilterEffects), so all of them agree.
 */
export function usePinVisible(): (pin: DestinationPin) => boolean {
  const { activeCategoryId, modelHomeFilters } = useFilter();
  const options = useModelHomeFilterOptions();

  return useCallback(
    (pin: DestinationPin) => {
      if (activeCategoryId === null) return true;
      if (pin.categoryId !== activeCategoryId) return false;
      if (activeCategoryId !== MODEL_HOMES_CATEGORY_ID || pin.kind !== "model-home") return true;
      return matchesModelHomeFilters(pin, modelHomeFilters, options);
    },
    [activeCategoryId, modelHomeFilters, options],
  );
}
