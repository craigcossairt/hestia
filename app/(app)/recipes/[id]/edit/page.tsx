import { withStepPhotos } from "@/lib/recipes/step-photos";
import { notFound, redirect } from "next/navigation";
import { recipeHref } from "@/lib/plans/meal-link";
import Link from "next/link";
import { H, Body, Label } from "@/components/ds";
import { createClient } from "@/lib/supabase/server";
import { EditRecipeForm } from "@/components/recipe/edit-recipe-form";
import type { Ingredient, Step } from "@/lib/types/database";

export default async function EditRecipePage({
  params,
  searchParams,
}: {
  searchParams: Promise<{ plan?: string }>;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const back = recipeHref(id, (await searchParams).plan);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: recipe } = await supabase
    .from("recipes")
    .select("*,recipe_dishes(id,step_id)")
    .eq("id", id)
    .maybeSingle();

  if (!recipe) notFound();
  // Owner-only: bounce back to the detail page if someone tries to edit
  // a recipe they don't own. The server action would also reject, but a
  // pre-flight check keeps the UX clean.
  if (recipe.owner_id !== user.id) redirect(back);

  return (
    <div className="px-6 md:px-12 py-8 md:py-12 max-w-3xl mx-auto flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <Label>edit recipe</Label>
        <H size="xl" as="h1">
          {recipe.name}
        </H>
        <Body size="sm" dim>
          Save to create a revision. Dish and step photos save immediately. Save new steps before adding a
          photo.{" "}
          <Link href={back} className="underline underline-offset-2 hover:text-ink">
            Back to recipe
          </Link>
        </Body>
      </header>

      <EditRecipeForm
        recipeId={id}
        back={back}
        initial={{
          name: recipe.name,
          revision: recipe.revision,
          yield_confirmed: recipe.yield_confirmed,
          nutrition_source: recipe.nutrition_source ?? "unknown",
          photo_url: recipe.photo_url ?? null,
          time_min: recipe.time_min,
          prep_min: recipe.prep_min,
          cook_min: recipe.cook_min,
          servings: recipe.servings,
          kcal: recipe.kcal,
          protein: recipe.protein,
          carbs: recipe.carbs,
          fat: recipe.fat,
          ingredients: (recipe.ingredients_json ?? []) as Ingredient[],
          steps: withStepPhotos((recipe.steps_json ?? []) as Step[], recipe.recipe_dishes),
          tags: recipe.tags ?? [],
          tips: recipe.tips_json ?? [],
        }}
      />
    </div>
  );
}
