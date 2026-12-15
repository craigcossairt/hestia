-- The production advisor found a direct anon grant left on the historical RPC.
-- Keep signed-in callers working during the application rollout.
revoke all on function public.swap_or_move_meal_plan_entry(uuid, date, text) from public, anon;
grant execute on function public.swap_or_move_meal_plan_entry(uuid, date, text) to authenticated;
