import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Category } from "../types/pins";
import { NO_MODEL_HOME_FILTERS, type ModelHomeFilterSelection } from "../data/modelHomeFilters";
import { useRoute } from "./RouteContext";

type FilterContextValue = {
  /** null means "All" — no category filter applied. */
  activeCategoryId: Category["id"] | null;
  setActiveCategoryId: (categoryId: Category["id"] | null) => void;
  /**
   * The model home filters as last applied ("view model homes" on the
   * welcome screen or the filters overlay). They narrow model homes while
   * the model homes category is picked (usePinVisible).
   */
  modelHomeFilters: ModelHomeFilterSelection;
  setModelHomeFilters: (selection: ModelHomeFilterSelection) => void;
};

const FilterContext = createContext<FilterContextValue | null>(null);

/**
 * Single shared category filter driving both the drawer's card list and the
 * map's destination markers, so picking a filter anywhere keeps both in
 * sync. Single-select: choosing a category clears any other selection,
 * "All" clears back to null. Must live inside a RouteProvider — changing
 * the filter clears any active route, since its destination pin may no
 * longer be visible. The model home filters sit alongside it, for the same
 * reasons.
 */
export function FilterProvider({ children }: { children: ReactNode }) {
  const [activeCategoryId, setActiveCategoryIdState] = useState<Category["id"] | null>(null);
  const [modelHomeFilters, setModelHomeFiltersState] = useState<ModelHomeFilterSelection>(NO_MODEL_HOME_FILTERS);
  const { clearRoute } = useRoute();

  const setActiveCategoryId = useCallback(
    (categoryId: Category["id"] | null) => {
      setActiveCategoryIdState(categoryId);
      clearRoute();
    },
    [clearRoute],
  );

  const setModelHomeFilters = useCallback(
    (selection: ModelHomeFilterSelection) => {
      setModelHomeFiltersState(selection);
      clearRoute();
    },
    [clearRoute],
  );

  const value = useMemo(
    () => ({ activeCategoryId, setActiveCategoryId, modelHomeFilters, setModelHomeFilters }),
    [activeCategoryId, setActiveCategoryId, modelHomeFilters, setModelHomeFilters],
  );

  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>;
}

export function useFilter(): FilterContextValue {
  const context = useContext(FilterContext);
  if (!context) throw new Error("useFilter must be used within a FilterProvider");
  return context;
}
