"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  describeResize,
  parseHouseholdChange,
  type HouseholdChange,
} from "@/lib/plans/household-rescale";

export interface ResizePlanResult {
  ok: true;
  summary: string;
  householdSize: number;
  previousSize: number;
  recipesScaled: number;
  mealsKept: number;
  memberName: string;
  kind: HouseholdChange["kind"];
}

// Resize only the planned batches. The original recipe and its Flow remain intact.
export async function rescaleUpcomingPlan(
  reason: string,
): Promise<ResizePlanResult | { error: string }> {
  const change = parseHouseholdChange(reason);
  if (!change) {
    return { error: "That note is not a household size change." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to update the plan." };

  const { data, error } = await supabase.rpc("resize_upcoming_meals", { p_kind: change.kind });
  if (error) return { error: error.message };
  const { mealsKept, recipesScaled, householdSize, previousSize } = data;

  revalidatePath("/plan");
  revalidatePath("/today");
  revalidatePath("/shop");
  revalidatePath("/recipes");

  return {
    ok: true,
    summary: describeResize({ mealsKept, recipesScaled, householdSize }),
    householdSize,
    previousSize,
    recipesScaled,
    mealsKept,
    memberName: change.name,
    kind: change.kind,
  };
}
