"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isCalendarDate } from "@/lib/dates";
import { canonicalize } from "@/lib/grocery/units";

const Slot = z.enum(["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"]);
const Completion = z.object({
 recipeId: z.string().uuid(), planEntryId: z.string().uuid().nullable().optional(),
 servings: z.number().finite().positive().max(100), requestId: z.string().uuid(),
 eaters: z.array(z.object({ familyMemberId: z.string().min(1).max(100).nullable(), portions: z.number().finite().positive().max(100) })).max(20).optional(),
 loggedAt: z.string().datetime({ offset: true }).optional(), slot: Slot.optional(),
 leftover: z.object({ date: z.string().refine(isCalendarDate), slot: Slot, portions: z.number().finite().positive().max(100) }).optional(),
});
export type CookingCompletion = z.infer<typeof Completion>;
export async function completeCooking(payload: CookingCompletion): Promise<{ok:true;batchId:string;remainingPortions:number;inventoryUnmatched?:string[];inventoryUpdated?:boolean}|{error:string}> {
 const parsed = Completion.safeParse(payload);
 if (!parsed.success) return { error: "Check the portions, date and people who ate." };
 const eaters = parsed.data.eaters ?? [];
 if (new Set(eaters.map((person) => person.familyMemberId)).size !== eaters.length) return { error: "List each person only once." };
 if (eaters.reduce((sum, person) => sum + person.portions, 0) > parsed.data.servings) return { error: "Portions eaten exceed portions cooked." };
 const supabase = await createClient();
 const { data: { user } } = await supabase.auth.getUser();
 if (!user) return { error: "Sign in to record cooking." };
 const [recipeResult, pantryResult] = await Promise.all([
  supabase.from("recipes").select("ingredients_json").eq("id", parsed.data.recipeId).single(),
  supabase.from("pantry_items").select("id,name,unit").eq("user_id", user.id),
 ]);
 if (recipeResult.error || pantryResult.error) return { error: recipeResult.error?.message ?? pantryResult.error?.message ?? "Inventory could not be read." };
 const ingredients = (recipeResult.data.ingredients_json ?? []) as Array<{name:string;unit:string}>;
 const inventoryMatches = ingredients.flatMap((ingredient, ingredientIndex) => {
  const need = canonicalize(ingredient.name, ingredient.unit, 1);
  return (pantryResult.data ?? []).flatMap((stock) => {
   const have = canonicalize(stock.name, stock.unit, 1);
   if (need.name !== have.name || need.category !== have.category || (need.category === "package" && need.unit !== have.unit)) return [];
   return [{ ingredientIndex, pantryId: stock.id, pantryName: stock.name, pantryUnit: stock.unit, recipeName: ingredient.name, recipeUnit: ingredient.unit, factor: need.baseQty / have.baseQty }];
  });
 });
 const { data, error } = await supabase.rpc("complete_household_cooking", { p_payload: { ...parsed.data, inventoryMatches } });
 if (error) return { error: error.code === "23505" ? "That meal slot is already occupied. Choose another slot for leftovers." : error.message };
 for (const path of ["/today","/plan","/inventory","/shop","/stats"]) revalidatePath(path);
 return data as {ok:true;batchId:string;remainingPortions:number;inventoryUnmatched?:string[];inventoryUpdated?:boolean};
}
