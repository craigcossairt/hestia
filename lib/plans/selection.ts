import type { PlanSlot } from "@/lib/ai/prompts/plan-week";
export type WeekOptions = {
  dinners_only?: boolean;
  include_snack?: boolean;
  include_dessert?: boolean;
  include_beverage?: boolean;
};
export function selectedSlots(options: WeekOptions): PlanSlot[] {
  if (options.dinners_only) return ["dinner"];
  const slots: PlanSlot[] = ["breakfast", "lunch", "dinner"];
  if (options.include_snack) slots.push("snack");
  if (options.include_dessert) slots.push("dessert");
  if (options.include_beverage) slots.push("beverage");
  return slots;
}

type Idea = { date: string; slot: string; recipe?: unknown; is_leftover_of_index?: number };
// Keep only selected meals. A leftover cannot be linked to another suggested
// meal by accident when the user unchecks an earlier row.
export function chooseMeals<T extends Idea>(ideas: T[], indices: Set<number>): T[] {
  const result: T[] = [];
  const next = new Map<number, number>();
  for (const [i, dish] of ideas.entries()) {
    if (!indices.has(i)) continue;
    const linked = dish.is_leftover_of_index;
    if (linked != null) {
      const source = next.get(linked);
      if (source == null || !result[source].recipe || dish.recipe || result[source].date > dish.date)
        continue;
      result.push({ ...dish, is_leftover_of_index: source });
    } else if (dish.recipe) result.push(dish);
    else continue;
    next.set(i, result.length - 1);
  }
  return result;
}
export function toggleChoice(ideas: Idea[], chosen: Set<number>, index: number) {
  const next = new Set(chosen);
  if (next.has(index)) {
    next.delete(index);
    ideas.forEach((idea, i) => {
      if (idea.is_leftover_of_index === index) next.delete(i);
    });
  } else {
    const source = ideas[index]?.is_leftover_of_index;
    if (source != null) next.add(source);
    next.add(index);
  }
  return next;
}
