export const ATTR_FILTERS = ["under-30min", "high-protein", "vegetarian", "pantry-ready","pantry-any","tried","untried"] as const;
export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"] as const;
export const SOURCES = ["ai", "url", "manual", "seed","family","photo","paste","import"] as const;
export type LibrarySearch = ReturnType<typeof parseLibrarySearch>;

export function parseLibrarySearch(params: Record<string, string | string[] | undefined>) {
  const first = (key: string) => Array.isArray(params[key]) ? params[key][0] ?? "" : params[key] ?? "";
  const choices = (key: string, allowed: readonly string[]) => [...new Set(first(key).split(","))].filter((v) => allowed.includes(v));
  const rawPage = Number(first("page"));
  return {
    q: first("q").trim().slice(0, 200),
    ingredient: first("ingredient").trim().slice(0, 200),
    tab: ["all", "saved", "rated"].includes(first("tab")) ? first("tab") : "all",
    filters: choices("filter", ATTR_FILTERS),
    meals: choices("meal", MEAL_TYPES),
    sources: choices("source", SOURCES),
    sort: ["newest", "name", "rating"].includes(first("sort")) ? first("sort") : first("tab") === "rated" ? "rating" : "newest",
    page: Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 100000) : 1,
  };
}
