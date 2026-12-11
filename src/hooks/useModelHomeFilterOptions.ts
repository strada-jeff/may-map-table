import { useEffect, useState } from "react";
import { getModelHomeFilterOptions } from "../data/api";
import type { ModelHomeFilterOptions } from "../types/pins";

const EMPTY: ModelHomeFilterOptions = { closeTo: [], priceBands: [] };

/** The model home filters' choices from the CMS (Close To list, Kiosk Settings' price bands). */
export function useModelHomeFilterOptions(): ModelHomeFilterOptions {
  const [options, setOptions] = useState<ModelHomeFilterOptions>(EMPTY);

  useEffect(() => {
    let cancelled = false;

    getModelHomeFilterOptions().then((result) => {
      if (!cancelled) setOptions(result);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return options;
}
