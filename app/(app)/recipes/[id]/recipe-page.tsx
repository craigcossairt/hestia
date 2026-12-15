import "./kitchen.css";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getRevision } from "./kitchen-actions";
import { withStepPhotos } from "@/lib/recipes/step-photos";
import { CookShell } from "@/components/recipe/cook-shell";
import { getViewer } from "@/lib/supabase/viewer";
import { dateInTimeZone, normalizeTimeZone } from "@/lib/dates";
import { cookingContext, type CookingSlot } from "@/lib/plans/meal-link";
import { flowSchema } from "@/lib/recipes/flow-schema";
import { recipeConflicts, selectDiners } from "@/lib/recipes/diners";
import { SEED_RECIPES } from "@/lib/seed/recipes";
import type { FamilyMember } from "@/lib/family";
import type { Recipe } from "@/lib/types/database";

export type RecipePageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ plan?: string; view?: string; batch?: string; unplanned?: string }>;
};

export async function RecipePage({
  params,
  searchParams,
  immersive = false,
}: RecipePageProps & { immersive?: boolean }) {
  const [{ id }, query, { supabase, user }] = await Promise.all([params, searchParams, getViewer()]);
  if (!user) redirect("/login");
  if (!z.string().uuid().safeParse(id).success) notFound();
  const requested = query.plan ? (z.string().uuid().safeParse(query.plan).data ?? "invalid") : undefined;
  const [recipeResult, profileResult, stock, slots, stars, history, versions] = await Promise.all([
    supabase
      .from("recipes")
      .select(
        `
      id, owner_id, name, photo_url, revision, flow_json, origin, recipe_notes,
      yield_confirmed, nutrition_source, tips_json, family_notes_json, source_url,
      ingredients_json, steps_json, kcal, protein, carbs, fat, time_min, prep_min,
      cook_min, servings, tags, created_at, has_source_text, recipe_originals(recipe_id), recipe_dishes(id,step_id)
    `,
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("profiles")
      .select(
        "name,family_json,timezone,never_shop_items,usual_staples,nutrition_tracking,allergies,dietary_restrictions",
      )
      .eq("id", user.id)
      .single(),
    supabase
      .from("pantry_items")
      .select("name,qty,unit,package_size")
      .eq("user_id", user.id)
      .or("expires_at.is.null,expires_at.gte.now"),
    supabase.rpc("recipe_cooking_slots", {
      p_recipe: id,
      p_requested: requested === "invalid" ? null : (requested ?? null),
    }),
    supabase.from("recipe_ratings").select("rating").eq("user_id", user.id).eq("recipe_id", id).maybeSingle(),
    supabase
      .from("cooking_batches")
      .select(
        "id,request_id,plan_entry_id,recipe_revision,cooked_at,cook_note,make_again,cook_label,portions_cooked,remaining_portions,frozen_portions,thaw_on",
      )
      .eq("user_id", user.id)
      .eq("recipe_id", id)
      .order("cooked_at", { ascending: false })
      .limit(20),
    supabase
      .from("recipe_versions")
      .select("revision,replaced_at")
      .eq("recipe_id", id)
      .eq("user_id", user.id)
      .order("replaced_at", { ascending: false })
      .limit(20),
  ]);
  if ([recipeResult, stock, profileResult, slots, history, versions, stars].some((r) => r.error))
    throw new Error("Couldn’t check your recipe, meal or household. Please retry.");
  if (!recipeResult.data) notFound();
  const {
    recipe_originals: original,
    recipe_dishes: photos,
    has_source_text: hasSource,
    ...row
  } = recipeResult.data;
  const hasScan = !!(Array.isArray(original) ? original.length : original);
  const context = cookingContext(id, requested, (slots.data ?? []) as CookingSlot[]);
  const batchRevision = context.target?.recipe_revision;
  // Logging leftovers already uses the original batch. Show the cook that
  // same recipe even if ingredients or nutritional values have since changed.
  const previous =
    batchRevision && batchRevision !== row.revision ? await getRevision(id, batchRevision) : null;
  if (batchRevision && batchRevision !== row.revision && !previous) {
    throw new Error("Couldn’t load the recipe used for this batch. Reopen the meal to try again.");
  }
  const recipe = {
    ...(previous ?? row),
    photo_url: row.photo_url,
    source_text: null,
    source_image_url: null,
  } as Recipe;
  const profile = profileResult.data!;
  const timezone = normalizeTimeZone(profile.timezone);
  const members = ((profile.family_json ?? []) as FamilyMember[]).map(({ id, name }) => ({ id, name }));
  const names = new Set(members.map((p) => p.name?.trim().toLowerCase()));
  recipe.family_notes_json =
    recipe.owner_id === user.id
      ? (recipe.family_notes_json ?? []).filter((n) => names.has(n.member_name?.trim().toLowerCase()))
      : [];
  recipe.flow_json = flowSchema.safeParse(recipe.flow_json).data ?? null;
  recipe.ingredients_json ??= [];
  recipe.steps_json = withStepPhotos(recipe.steps_json ?? [], previous ? null : photos);
  recipe.servings = recipe.servings || 1;
  const starter =
    recipe.origin === "seed" && !recipe.yield_confirmed && !versions.data?.length
      ? SEED_RECIPES.find((s) => s.name === recipe.name)
      : undefined;
  const alerts = recipeConflicts(
    {
      name: recipe.name,
      ingredients: recipe.ingredients_json,
      steps: recipe.steps_json,
      tips: recipe.tips_json,
      family_modifications: recipe.family_notes_json,
    },
    selectDiners(profile),
  );
  const view =
    query.view === "recipe" || query.view === "flow" || query.view === "cook" || query.view === "print"
      ? query.view
      : immersive
        ? "cook"
        : "flow";
  return (
    <CookShell
      key={id + "-" + (requested ?? "library")}
      ownerId={user.id}
      latest={recipe}
      context={context}
      hasScan={hasScan}
      hasSource={!!hasSource}
      explicitUnplanned={query.unplanned === "1"}
      initialView={view}
      pantry={stock.data ?? []}
      history={history.data ?? []}
      revisions={versions.data ?? []}
      policy={{ neverShop: profile.never_shop_items ?? [], staples: profile.usual_staples ?? [] }}
      starterYield={starter?.servings}
      alerts={alerts}
      nutrition={profile.nutrition_tracking === true}
      today={dateInTimeZone(new Date(), timezone)}
      timezone={timezone}
      rating={stars.data?.rating ?? 0}
      diners={[{ id: "self", name: profile.name || "Me" }, ...members]}
    />
  );
}
