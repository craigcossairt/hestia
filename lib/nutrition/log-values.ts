export interface NutritionValues {
  kcal: number | null; protein: number | null; carbs: number | null; fat: number | null;
}
const keys = ["kcal", "protein", "carbs", "fat"] as const;
export function parseNutrition(values: Record<keyof NutritionValues, string>): NutritionValues {
  const result = {} as NutritionValues;
  for (const key of keys) {
    const raw = values[key].trim();
    const value = raw === "" ? null : Number(raw);
    if (value != null && (!Number.isFinite(value) || value < 0)) throw new Error("Nutrition must be a non-negative number.");
    result[key] = value;
  }
  return result;
}
export function validateNutritionEstimate(value: unknown): NutritionValues {
  if (!value || typeof value !== "object") throw new Error("No usable nutrition estimate returned.");
  const data = value as Record<string, unknown>;
  for (const key of keys) {
    if (typeof data[key] !== "number" || !Number.isFinite(data[key]) || (data[key] as number) < 0) {
      throw new Error("The nutrition estimate was incomplete. Retry or enter values manually.");
    }
  }
  return Object.fromEntries(keys.map((key) => [key, data[key]])) as unknown as NutritionValues;
}
