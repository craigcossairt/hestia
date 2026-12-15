"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isCalendarDate } from "@/lib/dates";

const Slot = z.enum(["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"]);
const Completion = z.object({
  recipeId: z.string().uuid(),
  planEntryId: z.string().uuid().nullable().optional(),
  ingredientPortions: z.number().positive().max(100).optional(),
  recipeRevision: z.string().uuid().optional(),
  planDate: z.string().refine(isCalendarDate).optional(),
  plannedBatch: z.number().positive().max(100).nullable().optional(),
  note: z.string().trim().max(3000).optional(),
  makeAgain: z.boolean().optional(),
  cookLabel: z.string().trim().max(80).optional(),
  frozen: z.number().min(0).max(100).optional(),
  thawOn: z.string().refine(isCalendarDate).optional(),
  optionalIds: z.array(z.string().max(90)).max(300).optional(),
  servings: z.number().finite().positive().max(100),
  requestId: z.string().uuid(),
  eaters: z
    .array(
      z.object({
        familyMemberId: z.string().min(1).max(100).nullable(),
        portions: z.number().finite().positive().max(100),
      }),
    )
    .max(20)
    .optional(),
  loggedAt: z.string().datetime({ offset: true }).optional(),
  slot: Slot.optional(),
  leftover: z
    .object({
      date: z.string().refine(isCalendarDate),
      slot: Slot,
      portions: z.number().finite().positive().max(100),
    })
    .optional(),
});
export type CookingCompletion = z.infer<typeof Completion>;
export async function completeCooking(
  payload: CookingCompletion,
): Promise<
  | {
      ok: true;
      batchId: string;
      remainingPortions: number;
      inventoryUnmatched?: string[];
      inventoryUpdated?: boolean;
    }
  | { error: string }
> {
  const parsed = Completion.safeParse(payload);
  if (!parsed.success) return { error: "Check the portions, date and people who ate." };
  const eaters = parsed.data.eaters ?? [];
  if (new Set(eaters.map((person) => person.familyMemberId)).size !== eaters.length)
    return { error: "List each person only once." };
  if (eaters.reduce((sum, person) => sum + person.portions, 0) > parsed.data.servings)
    return { error: "Portions eaten exceed portions cooked." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to record cooking." };
  const { data, error } = await supabase.rpc("complete_household_cooking", { p_payload: parsed.data });
  if (error)
    return {
      error:
        error.code === "23505"
          ? "That meal slot is already occupied. Choose another slot for leftovers."
          : error.message,
    };
  for (const path of [
    "/today",
    "/plan",
    "/inventory",
    "/shop",
    "/stats",
    "/recipes",
    `/recipes/${payload.recipeId}`,
  ])
    revalidatePath(path);
  return data as {
    ok: true;
    batchId: string;
    remainingPortions: number;
    inventoryUnmatched?: string[];
    inventoryUpdated?: boolean;
  };
}
