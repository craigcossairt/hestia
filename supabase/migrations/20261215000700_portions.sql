-- Batches preserve the nutrition of the actual dish. A user can move
-- portions into or out of the freezer without changing scheduled meals.
begin;
create function public.available_batches()
returns table(id uuid,recipe_id uuid,name text,plan_entry_id uuid,remaining_portions numeric,
 frozen_portions numeric,reserved numeric,cooked_at timestamptz,thaw_on date)
language sql stable security invoker set search_path=public as $$
 select b.id,b.recipe_id,coalesce(v.snapshot->>'name',r.name),b.plan_entry_id,b.remaining_portions,b.frozen_portions,
   coalesce((select sum(e.servings_used) from meal_plan_entries e where e.user_id=b.user_id and e.status='planned'
       and e.is_leftover_of=b.plan_entry_id),0)::numeric,b.cooked_at,b.thaw_on
 from cooking_batches b join recipes r on r.id=b.recipe_id
 left join recipe_versions v on v.recipe_id=b.recipe_id and v.user_id=b.user_id and v.revision=b.recipe_revision
 where b.user_id=(select auth.uid()) and b.remaining_portions>0
 order by b.thaw_on asc nulls last,b.cooked_at asc
$$;
create function public.set_frozen_portions(p_id uuid,p_frozen numeric,p_thaw date,p_previous numeric,p_previous_date date)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); batch cooking_batches%rowtype; reserve numeric;
begin
 if uid is null then raise exception 'Please sign in again';end if;
 perform 1 from profiles where id=uid for update;
 select * into batch from cooking_batches where user_id=uid and id=p_id for update;
 if not found or batch.frozen_portions is distinct from p_previous or batch.thaw_on is distinct from p_previous_date then
   raise exception 'This batch changed. Refresh the batch before saving.';
 end if;
 select coalesce(sum(servings_used),0) into reserve from meal_plan_entries
   where user_id=uid and is_leftover_of=batch.plan_entry_id and status='planned';
 if p_frozen is null or p_frozen<0 or p_frozen>batch.remaining_portions-reserve then
   raise exception 'Only remaining portions without a scheduled meal can be frozen.';
 end if;
 update cooking_batches set frozen_portions=p_frozen,thaw_on=case when p_frozen>0 then p_thaw end where id=batch.id;
end $$;
revoke all on function public.available_batches(),public.set_frozen_portions(uuid,numeric,date,numeric,date) from public,anon;
grant execute on function public.available_batches(),public.set_frozen_portions(uuid,numeric,date,numeric,date) to authenticated;

create or replace function public.log_household_meal(p_payload jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); prof profiles%rowtype; ent meal_plan_entries%rowtype;
 rec recipes%rowtype; batch cooking_batches%rowtype; log_id uuid; req uuid;
 batch_request uuid; reserve numeric; multiplier numeric:=1;
 rid uuid; member_id text; entry_id uuid; linked_entry_id uuid; stamp timestamptz; slot_value text; qty numeric;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 select * into strict prof from profiles where id=uid for update;
 req:=nullif(p_payload->>'request_id','')::uuid;
 if req is not null then
  select id into log_id from meal_logs where user_id=uid and request_id=req;
  if found then return log_id; end if;
 end if;
 batch_request:=nullif(p_payload->>'batch_id','')::uuid;
 entry_id:=nullif(p_payload->>'plan_entry_id','')::uuid;
 member_id:=nullif(p_payload->>'family_member_id','');
 if member_id is not null and not exists(select 1 from jsonb_array_elements(coalesce(prof.family_json,'[]'::jsonb)) m where m->>'id'=member_id::text) then raise exception 'Household member not found'; end if;
 stamp:=coalesce((p_payload->>'logged_at')::timestamptz,now());
 slot_value:=p_payload->>'slot'; qty:=coalesce((p_payload->>'portions')::numeric,1);
 if qty<=0 or qty>100 then raise exception 'Invalid portion count'; end if;
 if batch_request is not null then
  if entry_id is not null or req is null then raise exception 'Choose one batch or one planned meal'; end if;
  select * into strict batch from cooking_batches where user_id=uid and id=batch_request for update;
  rid:=batch.recipe_id;
 elsif entry_id is not null then
  select id into log_id from meal_logs where user_id=uid and plan_entry_id=entry_id;
  if found then return log_id; end if;
  select * into strict ent from meal_plan_entries where id=entry_id and user_id=uid for update;
  if (p_payload ? 'expected_recipe' and ent.recipe_id is distinct from (p_payload->>'expected_recipe')::uuid)
     or (p_payload ? 'expected_slot' and ent.slot is distinct from (p_payload->>'expected_slot')) then
   raise exception 'This meal changed. Reopen it before marking it eaten.';
  end if;
  if ent.status='skipped' then raise exception 'This meal was skipped'; end if;
  if (stamp at time zone prof.timezone)::date<>ent.date then raise exception 'Meal date does not match plan'; end if;
  rid:=ent.recipe_id; slot_value:=ent.slot;
  if ent.is_leftover_of is not null and (p_payload->>'portions') is null then
    qty:=coalesce(ent.servings_used,1);
    if qty<=0 or qty>100 then raise exception 'Invalid reserved portion count';end if;
  end if;
 else
  rid:=nullif(p_payload->>'recipe_id','')::uuid;
 end if;
 if rid is not null then
  select * into strict rec from recipes where id=rid and (owner_id=uid or owner_id is null);
 elsif nullif(trim(p_payload->>'custom_name'),'') is null then raise exception 'A meal name is required';
 end if;
 linked_entry_id:=entry_id;
 -- A separate meal eaten during the same time slot never silently consumes a
 -- planned batch. Only an explicit plan entry or batch can deduct portions.
 if linked_entry_id is not null then
  select * into batch from cooking_batches where user_id=uid and plan_entry_id=coalesce(ent.is_leftover_of,ent.id) for update;
  if not found and ent.is_leftover_of is not null then raise exception 'Record the original cooking session before eating leftovers'; end if;
  if batch.id is null and exists(select 1 from meal_plan_entries
      where user_id=uid and is_leftover_of=ent.id and status='planned') then
    raise exception 'Use Finish cooking to set aside the planned leftovers before logging this meal.';
  end if;
 end if;
 if batch.id is not null then
  if batch.recipe_id is distinct from rid then raise exception 'Reopen this meal to check the cooked recipe'; end if;
  select coalesce(sum(servings_used),0) into reserve from meal_plan_entries
    where user_id=uid and is_leftover_of=batch.plan_entry_id and status='planned' and id is distinct from linked_entry_id;
  if batch.remaining_portions-batch.frozen_portions-reserve<qty then
    raise exception 'These portions are frozen, reserved for another meal or already used. Check the batch first.';
  end if;
  if batch.recipe_revision is not null and rec.revision<>batch.recipe_revision then
    select version.* into rec from recipe_versions h,lateral jsonb_populate_record(null::recipes,h.snapshot) version
    where h.user_id=uid and h.recipe_id=rid and h.revision=batch.recipe_revision;
    -- Missing history must leave nutrition unknown.
  end if;
  multiplier:=coalesce(batch.ingredient_portions/batch.portions_cooked,1);
  update cooking_batches set remaining_portions=remaining_portions-qty where id=batch.id;
 end if;
 insert into meal_logs(user_id,recipe_id,custom_name,slot,family_member_id,logged_at,kcal,protein,carbs,fat,plan_entry_id,batch_id,portions,request_id)
 values(uid,rid,p_payload->>'custom_name',slot_value,member_id,stamp,
  case when batch.id is not null or entry_id is not null then round(rec.kcal*qty*multiplier)::int else (p_payload->>'kcal')::int end,
  case when batch.id is not null or entry_id is not null then round(rec.protein*qty*multiplier)::int else (p_payload->>'protein')::int end,
  case when batch.id is not null or entry_id is not null then round(rec.carbs*qty*multiplier)::int else (p_payload->>'carbs')::int end,
  case when batch.id is not null or entry_id is not null then round(rec.fat*qty*multiplier)::int else (p_payload->>'fat')::int end,
  linked_entry_id,batch.id,qty,req) returning id into log_id;
 if linked_entry_id is not null then update meal_plan_entries set status='logged' where id=linked_entry_id; end if;
 return log_id;
end $$;

commit;
