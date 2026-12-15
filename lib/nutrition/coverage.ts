export type Macros = Record<"kcal" | "protein" | "carbs" | "fat", number | null>;
export function intake(logs: Macros[]) {
  function measure(field: keyof Macros) {
    const values = logs
      .map((r) => r[field])
      .filter((n): n is number => typeof n === "number" && Number.isFinite(n));
    return {
      known: values.length,
      total: values.length ? values.reduce((a, b) => a + b, 0) : null,
      complete: values.length > 0 && values.length === logs.length,
    };
  }
  return {
    kcal: measure("kcal"),
    protein: measure("protein"),
    carbs: measure("carbs"),
    fat: measure("fat"),
    meals: logs.length,
  };
}
