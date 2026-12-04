import { createRoot } from "react-dom/client";
import type { RecipeVersion } from "../../src/features/kitchen/domain";
import { NutritionPage } from "../../src/features/nutrition/NutritionPanel";

declare global {
  interface Window {
    reportFixturePortion: (grams: number) => Promise<void>;
  }
}

const response = await fetch("/recipes.json", { cache: "no-store" });
if (!response.ok) throw new Error("Synthetic recipes unavailable");
const versions: RecipeVersion[] = await response.json();
const container = document.getElementById("fixture");
if (!container) throw new Error("Synthetic recipe view unavailable");
createRoot(container).render(
  <NutritionPage
    versions={versions}
    onPrivatePortion={(grams) => void window.reportFixturePortion(grams)}
  />,
);
