import type { PlanStatus, Slot } from "@/lib/types/database";

export type CookingSlot = {
  id: string;
  recipe_id: string;
  date: string;
  slot: Slot;
  status: PlanStatus;
  is_leftover_of: string | null;
  batch_servings: number | null;
  portions_today?: number | null;
  frozen?: number | null;
  servings_used: number;
  cook_label: string | null;
  remaining: number | null;
  recipe_revision?: string | null;
  prepared_portions?: number | null;
  reserved_elsewhere?: number;
};

export function recipeHref(recipeId: string, planId?: string | null, cook = false) {
  return `/recipes/${recipeId}${cook ? "/cook" : ""}${planId ? "?plan=" + encodeURIComponent(planId) : ""}`;
}

// A stale or swapped slot must never turn silently into an unplanned batch.
export function cookingContext(recipeId: string, requested: string | undefined, slots: CookingSlot[]) {
  const relevant = slots.filter((slot) => slot.recipe_id === recipeId);
  const target = relevant.find((slot) => slot.id === requested);
  if (requested && !target) return { state: "unavailable" } as const;
  if (!target) {
    const choices = relevant.filter(
      (s) => s.status === "planned" && !s.is_leftover_of && s.remaining == null,
    );
    return { state: "choose", choices } as const;
  }
  if (target.status === "skipped") return { state: "skipped", target } as const;
  if (target.is_leftover_of) return { state: "leftover", target } as const;
  if (target.remaining != null || target.status === "logged") return { state: "recorded", target } as const;
  return { state: "planned", target } as const;
}
