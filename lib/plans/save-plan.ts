import { after } from "next/server";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveRecipePhoto } from "@/lib/ai/photo";
import { maybeRefineRecipe } from "@/lib/nutrition/recipe-macros";
import type { GeneratedRecipe } from "@/lib/ai/prompts/recipe";

export interface SavedPlan {
 ok: true; created: Array<{ date: string; slot: string; recipe_name: string }>;
 skipped: number; added: number; removed: number;
 photos?: Array<{id:string;name:string;image_url:string|null}>;
}

// The plan is already committed before this runs. Photos are optional enrichment:
// failed jobs keep the existing SVG fallback and never undo a saved week.
export function enrichSavedPlanPhotos(supabase: SupabaseClient, userId: string, result: SavedPlan) {
 const photos = [...new Map((result.photos ?? []).map((photo) => [photo.id, photo])).values()];
 if (!photos.length) return;
 after(async () => {
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(3, photos.length) }, async () => {
   while (cursor < photos.length) {
    const photo = photos[cursor++];
    try {
     const { data: recipe, error } = await supabase.from("recipes").select("photo_url").eq("id",photo.id).eq("owner_id",userId).single();
     if (error || recipe?.photo_url) continue;
     const resolved = await resolveRecipePhoto({recipeName:photo.name,aiImageUrl:photo.image_url,supabase,userId});
     if (resolved) {
      const { error: updateError } = await supabase.from("recipes").update({photo_url:resolved.url}).eq("id",photo.id).eq("owner_id",userId).is("photo_url",null);
      if (updateError) console.warn("plan photo persistence failed",updateError.message);
     }
    } catch (error) { console.warn("plan photo enrichment failed",error); }
   }
  }));
  for (const path of ["/plan","/recipes","/today"]) revalidatePath(path);
 });
}

// Preserve optional USDA refinement while bounding concurrent external work.
// All enrichment precedes the single database commit, so failures keep old meals.
export async function preparePlanRecipes<T extends {recipe?: GeneratedRecipe}>(meals:T[]):Promise<T[]> {
 const prepared=meals.map((meal)=>({...meal}));
 let cursor=0;
 await Promise.all(Array.from({length:Math.min(3,meals.length)},async()=>{
  while(cursor<prepared.length){
   const index=cursor++;
   if(prepared[index].recipe) prepared[index].recipe=await maybeRefineRecipe(prepared[index].recipe!);
  }
 }));
 return prepared;
}
