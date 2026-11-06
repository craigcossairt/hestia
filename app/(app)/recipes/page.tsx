import { H, Body, Label } from "@/components/ds";
import { createClient } from "@/lib/supabase/server";
import { LibraryTabs } from "@/components/recipe/library-tabs";
import { LibraryControls } from "@/components/recipe/library-controls";
import { AddRecipeFab } from "@/components/recipe/add-recipe-fab";
import { LoadStarterButton } from "@/components/recipe/load-starter-button";
import { parseLibrarySearch } from "@/lib/recipes/library-search";
import { redirect } from "next/navigation";

interface RecipeCardRow {
  id: string; name: string; photo_url: string | null; kcal: number | null;
  time_min: number | null; protein: number | null; tags: string[];
  saved: boolean; rating: number;
}
export default async function RecipesPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const search = parseLibrarySearch(await searchParams);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data, error } = await supabase.rpc("search_recipe_library", {
    p_query: search.q, p_tab: search.tab, p_filters: search.filters,
    p_meals: search.meals, p_sources: search.sources, p_sort: search.sort,
    p_page: search.page, p_page_size: 24, p_ingredient: search.ingredient,
  });
  if (error) throw new Error("Unable to search the recipe library.");
  const result = data as { items: RecipeCardRow[]; total: number; page: number; pageSize: number };
  const emptyMessage = search.tab === "saved" ? "Nothing bookmarked matches. Save recipes using their bookmark button."
    : search.tab === "rated" ? "No rated recipes match. Rate a recipe from its detail page."
    : "No recipes match. Try another search or clear your filters.";
  const unfiltered = !search.ingredient && !search.q && !search.filters.length && !search.meals.length && !search.sources.length && search.tab === "all";
  return <div className="px-6 md:px-12 py-8 md:py-12 max-w-6xl mx-auto flex flex-col gap-6 relative">
    <header className="flex flex-col gap-3"><Label>library</Label><H size="xl" as="h1">Recipes</H>
      <Body size="lg" dim>Saved, rated, and everything you have added.</Body></header>
    <LibraryTabs />
    <LibraryControls key={`${search.q}|${search.tab}`} recipes={result.items}
      saved={new Set(result.items.filter((r) => r.saved).map((r) => r.id))}
      ratings={new Map(result.items.map((r) => [r.id, r.rating]))}
      emptyMessage={emptyMessage} search={search} total={result.total} page={result.page} pageSize={result.pageSize} />
    {unfiltered && result.total === 0 && <LoadStarterButton />}
    <AddRecipeFab />
  </div>;
}
