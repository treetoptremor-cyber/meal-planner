import { MACRO_NUTRIENT_IDS, type FoodDetails, type NutritionTransport } from "./types";

const BASE = "https://api.nal.usda.gov/fdc/v1";

interface RawPortion {
  amount?: number;
  gramWeight?: number;
  modifier?: string;
  portionDescription?: string;
  measureUnit?: { name?: string };
}

interface RawFood {
  fdcId: number;
  description: string;
  dataType: string;
  foodNutrients?: { nutrient?: { id: number; name?: string; unitName: string }; amount?: number }[];
  foodPortions?: RawPortion[];
  gtinUpc?: string;
  brandName?: string;
  brandOwner?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
}

/** Search results list nutrients in a flatter shape than food details do. */
interface RawHit {
  fdcId: number;
  description: string;
  dataType: string;
  gtinUpc?: string;
  foodNutrients?: { nutrientId?: number; unitName?: string; value?: number }[];
}

// Search results are only for choosing between foods, which needs the macros. Everything
// else comes with the chosen food's details, unfiltered.
const macroNutrient = (id: number | undefined, unit: string | undefined, amount: number | undefined) =>
  id !== undefined && typeof amount === "number" && MACRO_NUTRIENT_IDS.has(id)
    ? [{ id, unit: (unit ?? "").toLowerCase(), amount }]
    : [];

/** FDC describes a portion differently in each dataset. This makes "1 cup, chopped" of them all. */
function portionLabel({ amount, modifier, portionDescription, measureUnit }: RawPortion): string {
  if (portionDescription) return /^quantity not specified$/i.test(portionDescription) ? "" : portionDescription;
  const unit = measureUnit?.name && measureUnit.name !== "undetermined" ? measureUnit.name : "";
  // In SR Legacy the unit is the start of the modifier; Survey foods put a numeric code there.
  const rest = modifier && !/^\d+$/.test(modifier) ? modifier : "";
  const words = [unit, rest].filter(Boolean).join(", ");
  return words ? `${amount ?? 1} ${words}` : "";
}

function portionsOf(food: RawFood) {
  const measured = (food.foodPortions ?? []).map((portion) => ({
    label: portionLabel(portion),
    grams: portion.gramWeight ?? 0,
  }));
  // A label's serving. Drinks are listed per 100 ml, so their millilitres stand in for grams.
  if (food.servingSize && /^(g|grm|ml|mlt)$/i.test(food.servingSizeUnit ?? "")) {
    measured.unshift({ label: food.householdServingFullText?.trim() || "1 serving", grams: food.servingSize });
  }
  return measured.filter((portion) => portion.label && Number.isFinite(portion.grams) && portion.grams > 0);
}

export function liveNutritionTransport(apiKey: string): NutritionTransport {
  async function post<T>(path: string, body: unknown): Promise<T> {
    const response = await fetch(`${BASE}${path}`, {
      method: "POST",
      // The key goes in a header so it never appears in a logged URL.
      headers: { "Content-Type": "application/json", "X-Api-Key": apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`FoodData Central request failed with status ${response.status}`);
    return (await response.json()) as T;
  }

  return {
    async search(query, dataTypes, pageSize) {
      const data = await post<{ foods?: RawHit[] }>("/foods/search", { query, dataType: dataTypes, pageSize });
      return (data.foods ?? []).map(({ fdcId, description, dataType, gtinUpc, foodNutrients }) => ({
        fdcId,
        description,
        dataType,
        ...(gtinUpc && { gtinUpc }),
        nutrients: foodNutrients?.flatMap((n) => macroNutrient(n.nutrientId, n.unitName, n.value)),
      }));
    },
    async foods(ids) {
      const data = await post<RawFood[]>("/foods", { fdcIds: ids, format: "full" });
      const byId = new Map<number, FoodDetails>(
        data.map((food) => [
          food.fdcId,
          {
            fdcId: food.fdcId,
            description: food.description,
            dataType: food.dataType,
            nutrients: (food.foodNutrients ?? []).flatMap(({ nutrient, amount }) =>
              nutrient && typeof amount === "number" && Number.isFinite(amount)
                ? [{ id: nutrient.id, name: nutrient.name, unit: (nutrient.unitName ?? "").toLowerCase(), amount }]
                : [],
            ),
            portions: portionsOf(food),
            gtinUpc: food.gtinUpc,
            brand: food.brandName || food.brandOwner,
          },
        ]),
      );
      return ids.map((id) => byId.get(id) ?? null);
    },
  };
}
