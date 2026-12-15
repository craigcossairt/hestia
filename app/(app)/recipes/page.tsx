import { H } from "@/components/ds";
import { getViewer } from "@/lib/supabase/viewer";
import { SessionShelf } from "@/components/recipe/session-shelf";
import { LibraryTabs } from "@/components/recipe/library-tabs";
import { LibraryControls } from "@/components/recipe/library-controls";
import { AddRecipeFab } from "@/components/recipe/add-recipe-fab";
import { LoadStarterButton } from "@/components/recipe/load-starter-button";
import { parseLibrarySearch } from "@/lib/recipes/library-search";
import { redirect } from "next/navigation";

interface RecipeCardRow {
  id: string;
  name: string;
  photo_url: string | null;
  kcal: number | null;
  time_min: number | null;
  origin: import("@/lib/types/database").RecipeOrigin;
  nutrition_source: string | null;
  tags: string[];
  saved: boolean;
  rating: number;
}
export default async function RecipesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const search = parseLibrarySearch(await searchParams);
  const { supabase, user } = await getViewer();
  if (!user) redirect("/login");
  const [{ data, error }, drafts] = await Promise.all([
    supabase.rpc("search_recipe_library", {
      p_query: search.q,
      p_tab: search.tab,
      p_filters: search.filters,
      p_meals: search.meals,
      p_sources: search.sources,
      p_sort: search.sort,
      p_page: search.page,
      p_page_size: 24,
      p_ingredient: search.ingredient,
    }),
    supabase
      .from("recipe_drafts")
      .select("id,title,updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false }),
  ]);
  if (drafts.error) throw new Error("Unable to load drafts. Please retry.");
  if (error) throw new Error("Unable to search the recipe library.");
  const result = data as { items: RecipeCardRow[]; total: number; page: number; pageSize: number };
  const emptyMessage =
    search.tab === "saved"
      ? "Nothing bookmarked matches. Save recipes using their bookmark button."
      : search.tab === "rated"
        ? "No rated recipes match. Rate a recipe from its detail page."
        : "No recipes match. Try another search or clear your filters.";
  const unfiltered =
    !search.ingredient &&
    !search.q &&
    !search.filters.length &&
    !search.meals.length &&
    !search.sources.length &&
    search.tab === "all";
  return (
    <div className="px-4 md:px-10 py-6 md:py-9 max-w-6xl mx-auto flex flex-col gap-4 relative">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <H size="lg" as="h1" className="text-[2.15rem]">
            Recipes
          </H>
          <AddRecipeFab drafts={drafts.data ?? []} />
        </div>
      </header>
      <SessionShelf ownerId={user.id} />
      <LibraryTabs />
      <LibraryControls
        key={`${search.q}|${search.tab}`}
        recipes={result.items}
        saved={new Set(result.items.filter((r) => r.saved).map((r) => r.id))}
        ratings={new Map(result.items.map((r) => [r.id, r.rating]))}
        emptyMessage={emptyMessage}
        search={search}
        total={result.total}
        page={result.page}
        pageSize={result.pageSize}
      />
      {unfiltered && <LoadStarterButton more={result.total > 0} />}
    </div>
  );
}
