import { MACRO_NUTRIENT_IDS, type FoodDetails, type NutritionTransport } from "./types";

const BASE = "https://api.nal.usda.gov/fdc/v1";

interface RawFood {
  fdcId: number;
  description: string;
  dataType: string;
  foodNutrients?: { nutrient?: { id: number; unitName: string }; amount?: number }[];
}

/** Search results list nutrients in a flatter shape than food details do. */
interface RawHit {
  fdcId: number;
  description: string;
  dataType: string;
  foodNutrients?: { nutrientId?: number; unitName?: string; value?: number }[];
}

const macroNutrient = (id: number | undefined, unit: string | undefined, amount: number | undefined) =>
  id !== undefined && typeof amount === "number" && MACRO_NUTRIENT_IDS.has(id)
    ? [{ id, unit: (unit ?? "").toLowerCase(), amount }]
    : [];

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
      return (data.foods ?? []).map(({ fdcId, description, dataType, foodNutrients }) => ({
        fdcId,
        description,
        dataType,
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
              macroNutrient(nutrient?.id, nutrient?.unitName, amount),
            ),
          },
        ]),
      );
      return ids.map((id) => byId.get(id) ?? null);
    },
  };
}
