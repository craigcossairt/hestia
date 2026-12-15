export type Leftover = {
  id: string;
  recipe_id: string;
  plan_entry_id: string | null;
  name: string;
  remaining_portions: number;
  frozen_portions: number;
  reserved: number;
  cooked_at: string;
  thaw_on: string | null;
};
export function freePortions(batch: Leftover) {
  return Math.max(0, batch.remaining_portions - batch.reserved - batch.frozen_portions);
}
export function thawReminders(batches: Leftover[], today: string) {
  return batches.filter((batch) => batch.frozen_portions > 0 && batch.thaw_on && batch.thaw_on <= today);
}
