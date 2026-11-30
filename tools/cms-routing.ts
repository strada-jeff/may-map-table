/**
 * Entry for cms/theme/assets/routing.js (npm run build:cms-routing): the
 * app's route planner, for the admin map field's route preview — so what
 * the editor sees is what the kiosk draws, from the same code.
 */
import { planRoutes } from "../src/routing/planner";

declare global {
  interface Window {
    maytableRouting: { planRoutes: typeof planRoutes };
  }
}

window.maytableRouting = { planRoutes };
