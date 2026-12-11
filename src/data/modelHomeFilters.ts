import type { ModelHome, ModelHomeFilterOptions } from "../types/pins";

/** Which model home filter choices are ticked, by id. */
export type ModelHomeFilterSelection = {
  closeTo: ReadonlySet<string>;
  priceBands: ReadonlySet<string>;
};

export const NO_MODEL_HOME_FILTERS: ModelHomeFilterSelection = { closeTo: new Set(), priceBands: new Set() };

export function hasModelHomeFilters(selection: ModelHomeFilterSelection): boolean {
  return selection.closeTo.size > 0 || selection.priceBands.size > 0;
}

/**
 * Whether a model home passes the filters: close to any ticked place, and
 * in any ticked price band. A group with nothing ticked doesn't filter.
 */
export function matchesModelHomeFilters(
  home: ModelHome,
  selection: ModelHomeFilterSelection,
  options: ModelHomeFilterOptions,
): boolean {
  if (selection.closeTo.size > 0 && !home.closeTo?.some((id) => selection.closeTo.has(id))) return false;
  if (selection.priceBands.size > 0) {
    const inBand = options.priceBands.some(
      (band) =>
        selection.priceBands.has(band.id) &&
        home.priceValue >= band.min &&
        (band.max === undefined || home.priceValue <= band.max),
    );
    if (!inBand) return false;
  }
  return true;
}
