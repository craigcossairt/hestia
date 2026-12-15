"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getViewer } from "@/lib/supabase/viewer";
import { captureSchema, webUrl } from "@/lib/recipes/capture-schema";
import { captureIssues, type Capture } from "@/lib/recipes/capture";
import { recipeConflicts, selectDiners } from "@/lib/recipes/diners";

const uuid = z.string().uuid();
export type DraftTitle = { id: string; title: string; updated_at: string };
export async function readDraft(id: string) {
  const { supabase, user } = await getViewer();
  if (!user || !uuid.safeParse(id).success) return null;
  const { data } = await supabase
    .from("recipe_drafts")
    .select("payload")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  return captureSchema.safeParse(data?.payload).data ?? null;
}
export async function removeDraft(id: string) {
  const { supabase, user } = await getViewer();
  if (!user || !uuid.safeParse(id).success) return false;
  const { error } = await supabase.from("recipe_drafts").delete().eq("id", id).eq("user_id", user.id);
  if (!error) revalidatePath("/recipes");
  return !error;
}

export async function writeCapture(
  id: string,
  input: Capture,
  draft: boolean,
  acknowledge = false,
): Promise<{ ok: true; id: string } | { error: string; warning?: boolean }> {
  const { supabase, user } = await getViewer();
  if (!user || !uuid.safeParse(id).success) return { error: "Sign in again to save." };
  const parsed = captureSchema.safeParse(input);
  if (!parsed.success)
    return {
      error: "Check " + parsed.error.issues[0].path.join(" ") + ". " + parsed.error.issues[0].message,
    };
  const data = parsed.data;
  if (draft) {
    const title =
      data.name.trim() ||
      data.source_url ||
      data.source_text.trim().split("\n")[0] ||
      (data.original_photo ? "Photo to review" : "Untitled recipe");
    const { error } = await supabase
      .from("recipe_drafts")
      .upsert(
        {
          id,
          user_id: user.id,
          payload: data,
          title: title.slice(0, 150),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" },
      );
    if (error) return { error: error.message };
  } else {
    const { issues } = captureIssues(data);
    if (issues.length) return { error: issues.join(" ") };
    if (data.source_url && !webUrl.safeParse(data.source_url).success)
      return { error: "Check the source link." };
    const { data: profile } = await supabase
      .from("profiles")
      .select("allergies,dietary_restrictions,family_json")
      .eq("id", user.id)
      .single();
    if (!profile) return { error: "Couldn’t check household preferences." };
    const warnings = recipeConflicts(data, selectDiners(profile));
    if (warnings.length && (!acknowledge || data.origin === "ai"))
      return {
        error:
          "Check household exclusions · " +
          warnings.join(", ") +
          ". " +
          (data.origin === "ai"
            ? "Revise the suggestion before saving."
            : "Review ingredients and labels before cooking."),
        warning: data.origin !== "ai",
      };
    if ([data.kcal, data.protein, data.carbs, data.fat].every((n) => n === null))
      data.nutrition_source = "unknown";
    const { error } = await supabase.rpc("save_recipe_capture", { p_id: id, p_data: data });
    if (error) return { error: error.message };
  }
  revalidatePath("/recipes");
  return { ok: true, id };
}
export async function readOriginalPhoto(id: string) {
  const { supabase, user } = await getViewer();
  if (!user || !uuid.safeParse(id).success) return null;
  const { data } = await supabase
    .from("recipe_originals")
    .select("photo_data")
    .eq("recipe_id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  return data?.photo_data as string | null | undefined;
}

export async function readOriginalText(id: string) {
  const { supabase, user } = await getViewer();
  if (!user || !uuid.safeParse(id).success) return null;
  const { data } = await supabase
    .from("recipes")
    .select("source_text")
    .eq("id", id)
    .eq("owner_id", user.id)
    .maybeSingle();
  return (data?.source_text as string | null) ?? null;
}
