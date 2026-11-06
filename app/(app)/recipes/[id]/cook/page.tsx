import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CookShell } from "@/components/recipe/cook-shell";
import type { Ingredient, Step } from "@/lib/types/database";
import type { FamilyMember } from "@/lib/family";
import { dateInTimeZone, normalizeTimeZone } from "@/lib/dates";

export default async function CookPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ plan?: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const { plan: planId } = await searchParams;
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = user ? await supabase.from("profiles").select("name,family_json,timezone").eq("id", user.id).maybeSingle() : { data: null };
  const { data: plan } = user && planId ? await supabase.from("meal_plan_entries").select("id,date,slot,recipe_id").eq("id", planId).eq("user_id", user.id).eq("recipe_id", id).maybeSingle() : { data: null };

  const { data: recipe } = await supabase
    .from("recipes")
    .select("id, name, servings, steps_json, ingredients_json")
    .eq("id", id)
    .maybeSingle();

  if (!recipe) notFound();

  return (
    <CookShell
      recipeId={recipe.id}
      recipeName={recipe.name}
      steps={(recipe.steps_json ?? []) as Step[]}
      ingredients={(recipe.ingredients_json ?? []) as Ingredient[]}
      servings={recipe.servings ?? 1}
      members={((profile?.family_json ?? []) as FamilyMember[]).map((member) => ({ id: member.id, name: member.name }))}
      profileName={profile?.name ?? "Me"}
      planEntryId={plan?.id ?? null}
      initialDate={plan?.date ?? dateInTimeZone(new Date(), normalizeTimeZone(profile?.timezone))}
      initialSlot={plan?.slot ?? "dinner"}
      timezone={normalizeTimeZone(profile?.timezone)}
    />
  );
}
