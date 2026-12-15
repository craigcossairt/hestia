-- Tie leftovers and saved recipes to the exact meals reviewed in preview.
begin;
create function public.recipe_body(rows_json jsonb)
returns jsonb language sql immutable set search_path=public as $$
 select coalesce(jsonb_agg(row-'id' order by idx),'[]'::jsonb)
 from jsonb_array_elements(rows_json) with ordinality as a(row,idx)
$$;
revoke all on function public.recipe_body(jsonb) from public,anon,authenticated;

create or replace function public.save_household_plan(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); req uuid; saved jsonb; m jsonb; r jsonb; row_id uuid; recipe_id_value uuid;
 recipe_tags text[]; source_id uuid; source_row meal_plan_entries%rowtype; current_row meal_plan_entries%rowtype; ids uuid[]:='{}';
 i int:=0; source_index int; created jsonb:='[]'; photos jsonb:='[]'; removed int:=0; skipped int:=0; remove_ids uuid[];
 target_date date; target_slot text; regenerate boolean:=coalesce((p_payload->>'regenerate')::boolean,false);
begin
 if uid is null then raise exception 'Authentication required'; end if;
 perform 1 from profiles where id=uid for update;
 req:=nullif(p_payload->>'request_id','')::uuid;
 if req is not null then
  select result into saved from plan_save_requests where user_id=uid and request_id=req;
  if found then return saved; end if;
 end if;
 if jsonb_typeof(p_payload->'meals') is distinct from 'array' or jsonb_array_length(p_payload->'meals')>60 then raise exception 'Invalid meal list'; end if;
 if exists(select 1 from jsonb_array_elements(p_payload->'meals') x group by x->>'date',x->>'slot' having count(*)>1) then raise exception 'Each meal slot must be unique'; end if;
 select coalesce(array_agg(value::uuid),'{}'::uuid[]) into remove_ids from jsonb_array_elements_text(coalesce(p_payload->'remove_ids','[]'::jsonb));
 if exists(select 1 from unnest(remove_ids) x where not exists(select 1 from meal_plan_entries e where e.id=x and e.user_id=uid and e.status='planned' and not exists(select 1 from cooking_batches b where b.plan_entry_id=e.id))) then raise exception 'A meal to remove changed or was already cooked'; end if;
 if exists(select 1 from meal_plan_entries where user_id=uid and is_leftover_of=any(remove_ids) and not(id=any(remove_ids))) then raise exception 'Remove or replace linked leftovers before their original meal'; end if;
 delete from meal_plan_entries where user_id=uid and id=any(remove_ids);
 get diagnostics removed=row_count;
 for m in select value from jsonb_array_elements(p_payload->'meals') loop
  target_date:=(m->>'date')::date; target_slot:=m->>'slot';
  if target_date is null or target_slot is null then raise exception 'Meal date and slot required'; end if;
  if p_payload->>'week_start' is not null and (target_date<(p_payload->>'week_start')::date or target_date>=(p_payload->>'week_start')::date+7) then raise exception 'Meal outside selected week'; end if;
  select * into current_row from meal_plan_entries where user_id=uid and date=target_date and slot=target_slot for update;
  if found and (not regenerate or current_row.status<>'planned' or exists(select 1 from cooking_batches where plan_entry_id=current_row.id)) then
   -- A skipped proposal must not become the source of another proposal's lunch.
   ids:=array_append(ids,null::uuid); skipped:=skipped+1; i:=i+1; continue;
  end if;
  source_id:=null; recipe_id_value:=null;
  if m->>'is_leftover_of_existing_entry_id' is not null then source_id:=(m->>'is_leftover_of_existing_entry_id')::uuid;
  elsif m->>'is_leftover_of_index' is not null then
   source_index:=(m->>'is_leftover_of_index')::int;
   if source_index<0 or source_index>=i then raise exception 'Leftover source must be an earlier meal'; end if;
   source_id:=ids[source_index+1];
   if source_id is null then
    ids:=array_append(ids,null::uuid);skipped:=skipped+1;i:=i+1;continue;
   end if;
  end if;
  if source_id is not null then
   select * into strict source_row from meal_plan_entries where id=source_id and user_id=uid;
   if source_row.is_leftover_of is not null or source_row.status='skipped' or source_row.date>target_date or source_row.id=current_row.id then raise exception 'Invalid leftover source'; end if;
   recipe_id_value:=source_row.recipe_id;
  else
   r:=m->'recipe';
   if r is null or nullif(trim(r->>'name'),'') is null then raise exception 'Recipe required'; end if;
   -- The same meal title and macros can describe different ingredients.
   -- Ignore generated row IDs only. Household changes in an old version must
   -- never replace the reviewed proposal that is being saved.
   recipe_tags:=array(select distinct value from jsonb_array_elements_text(coalesce(r->'tags','[]'::jsonb))
                     where value<>'auto-generated' order by value);
   select x.id into recipe_id_value from recipes x
    where x.owner_id=uid and x.origin='ai' and x.name=r->>'name'
      and x.kcal=(r->>'kcal')::int and x.protein=(r->>'protein')::int
      and x.carbs is not distinct from (r->>'carbs')::int and x.fat is not distinct from (r->>'fat')::int
      and x.time_min is not distinct from (r->>'time_min')::int and x.servings=coalesce((r->>'servings')::int,1)
      and x.yield_confirmed and x.nutrition_source='estimated'
      and coalesce(x.family_notes_json,'[]'::jsonb)=coalesce(r->'family_modifications','[]'::jsonb)
      and coalesce(x.tips_json,'[]'::jsonb)=coalesce(r->'tips','[]'::jsonb)
      and array_remove(x.tags,'auto-generated') @> recipe_tags and array_remove(x.tags,'auto-generated') <@ recipe_tags
      and recipe_body(x.ingredients_json)=recipe_body(r->'ingredients')
      and recipe_body(x.steps_json)=recipe_body(r->'steps')
    order by x.created_at desc,x.id limit 1 for share;
   if recipe_id_value is null then
    -- Retain the legacy partial unique index for old writers. Distinct
    -- recipes use the origin column, and the profile lock serializes saves.
    if not exists(select 1 from recipes where owner_id=uid and name=r->>'name' and
        kcal=(r->>'kcal')::int and protein=(r->>'protein')::int and 'auto-generated'=any(tags)) then
      recipe_tags:=array_append(recipe_tags,'auto-generated');
    end if;
    insert into recipes(owner_id,name,ingredients_json,steps_json,kcal,protein,carbs,fat,time_min,servings,
                        family_notes_json,tips_json,tags,origin,nutrition_source,yield_confirmed)
    values(uid,r->>'name',r->'ingredients',r->'steps',(r->>'kcal')::int,(r->>'protein')::int,
     (r->>'carbs')::int,(r->>'fat')::int,(r->>'time_min')::int,coalesce((r->>'servings')::int,1),
     coalesce(r->'family_modifications','[]'::jsonb),coalesce(r->'tips','[]'::jsonb),recipe_tags,'ai','estimated',true)
    returning id into recipe_id_value;
   end if;
   photos:=photos||jsonb_build_array(jsonb_build_object('id',recipe_id_value,'name',r->>'name','image_url',r->>'image_url'));
  end if;
  if recipe_id_value is null then raise exception 'Recipe not found'; end if;
  if current_row.id is not null then
   if exists(select 1 from meal_plan_entries where is_leftover_of=current_row.id and not exists(select 1 from jsonb_array_elements(p_payload->'meals') x where (x->>'date')::date=meal_plan_entries.date and x->>'slot'=meal_plan_entries.slot)) then raise exception 'Include linked leftovers when replacing their original meal'; end if;
   update meal_plan_entries set recipe_id=recipe_id_value,is_leftover_of=source_id where id=current_row.id returning id into row_id;
  else
   insert into meal_plan_entries(user_id,date,slot,recipe_id,status,is_leftover_of) values(uid,target_date,target_slot,recipe_id_value,'planned',source_id) returning id into row_id;
  end if;
  ids:=array_append(ids,row_id); i:=i+1;
  created:=created||jsonb_build_array(jsonb_build_object('date',target_date,'slot',target_slot,'recipe_name',coalesce(m->'recipe'->>'name','Leftovers')));
 end loop;
 -- A concurrent edit cannot partially apply a refinement after its removals.
 if removed>0 and skipped>0 then raise exception 'Some meal slots changed. Review the plan before applying changes.'; end if;
 if exists(select 1 from meal_plan_entries l join meal_plan_entries d on d.id=l.is_leftover_of
    where l.user_id=uid and (l.id=any(ids) or d.id=any(ids)) and
      (d.user_id<>uid or d.recipe_id is distinct from l.recipe_id or d.is_leftover_of is not null or d.date>l.date)) then
    raise exception 'A linked meal changed. Check the leftover source and try again.';
 end if;
 saved:=jsonb_build_object('ok',true,'created',created,'added',jsonb_array_length(created),'removed',removed,'skipped',skipped,'photos',photos);
 if req is not null then insert into plan_save_requests(user_id,request_id,result) values(uid,req,saved); end if;
 return saved;
end $$;
revoke all on function public.save_household_plan(jsonb) from public,anon;
grant execute on function public.save_household_plan(jsonb) to authenticated;

-- Calendar and log cards must describe the same food as the batch opened
-- from the card. Project the few fields each card uses, keeping notes,
-- versions and scans out of the response. Both views run with the caller's RLS.
create view public.scheduled_meal_cards with (security_invoker=true) as
 select e.id,e.user_id,e.date,e.slot,e.status,e.recipe_id,e.is_leftover_of,
   e.batch_servings,e.cook_label,b.id is not null as prepared,
   case when e.slot='dinner' and e.status='planned' and e.is_leftover_of is null and b.id is null
     then r.ingredients_json end as ingredients_json,
   case when r.id is not null then jsonb_build_object(
     'name',case when m.historical then coalesce(h.name,'Prepared meal') else r.name end,
     'time_min',case when m.historical then h.time_min else r.time_min end,
     'photo_url',case when m.historical then h.photo_url else r.photo_url end,
     'servings',case when m.historical then h.servings else r.servings end,
     'nutrition_source',case when m.historical then coalesce(h.nutrition_source,'unknown') else r.nutrition_source end,
     'kcal',round((case when m.historical then h.kcal else r.kcal end)*m.multiplier),
     'protein',round((case when m.historical then h.protein else r.protein end)*m.multiplier)
   ) end as recipes,e.servings_used
 from public.meal_plan_entries e
 left join public.recipes r on r.id=e.recipe_id
 left join public.cooking_batches b on b.user_id=e.user_id and b.recipe_id=e.recipe_id
      and b.plan_entry_id=coalesce(e.is_leftover_of,e.id)
 cross join lateral (select
    b.recipe_revision is not null and b.recipe_revision<>r.revision as historical,
    coalesce(b.ingredient_portions/b.portions_cooked,1) as multiplier
 ) m
 left join public.recipe_versions v on m.historical and v.user_id=e.user_id
      and v.recipe_id=r.id and v.revision=b.recipe_revision
 left join lateral jsonb_to_record(v.snapshot) as
    h(name text,time_min integer,photo_url text,servings numeric,nutrition_source text,kcal numeric,protein numeric) on true
 where e.user_id=(select auth.uid());

create view public.logged_meal_cards with (security_invoker=true) as
 select l.id,l.user_id,l.family_member_id,l.logged_at,l.slot,l.recipe_id,l.kcal,l.protein,l.carbs,l.fat,l.portions,
   case when b.recipe_revision is not null and b.recipe_revision<>r.revision
      then coalesce(v.snapshot->>'name','Prepared meal')
      else coalesce(r.name,l.custom_name) end as name
 from public.meal_logs l
 left join public.recipes r on r.id=l.recipe_id
 left join public.cooking_batches b on b.user_id=l.user_id and b.recipe_id=l.recipe_id and b.id=l.batch_id
 left join public.recipe_versions v on v.recipe_id=l.recipe_id and v.user_id=l.user_id and v.revision=b.recipe_revision
 where l.user_id=(select auth.uid());

revoke all on public.scheduled_meal_cards,public.logged_meal_cards from public,anon,authenticated;
grant select on public.scheduled_meal_cards,public.logged_meal_cards to authenticated;

-- Skipping a leftover releases its portion. Resuming, reassigning or
-- undoing a removal must recheck that the household can still reserve it.
create function public.check_lunch_reservation()
returns trigger language plpgsql security invoker set search_path=public as $$
declare dinner meal_plan_entries%rowtype; available numeric; reserved numeric;
begin
 select * into dinner from meal_plan_entries where user_id=new.user_id and id=new.is_leftover_of;
 if not found or dinner.is_leftover_of is not null or dinner.recipe_id is distinct from new.recipe_id or dinner.date>new.date then
   raise exception 'The original meal changed. Choose the source again.';
 end if;
 -- All meal mutations already hold the household profile lock. This
 -- read also runs for callers with read-only access to cooking_batches.
 select remaining_portions-frozen_portions into available from cooking_batches
    where user_id=new.user_id and plan_entry_id=dinner.id;
 if not found then
   if dinner.status<>'planned' then raise exception 'Restore or cook the original meal first.';end if;
   if dinner.batch_servings is null then return new;end if;
   available:=dinner.batch_servings-coalesce(dinner.portions_today,0);
 end if;
 select sum(servings_used) into reserved from meal_plan_entries
    where user_id=new.user_id and is_leftover_of=dinner.id and status='planned';
 if reserved>available then raise exception 'Not enough portions left for this meal. Check other reservations and frozen portions.';end if;
 return new;
end $$;
revoke all on function public.check_lunch_reservation() from public,anon,authenticated;
create trigger check_lunch_reservation after insert or update of status,is_leftover_of,servings_used,recipe_id
 on public.meal_plan_entries for each row
 when (new.status='planned' and new.is_leftover_of is not null) execute function public.check_lunch_reservation();

create function public.set_meal_skipped(p_id uuid,p_recipe uuid,p_date date,p_slot text,p_skip boolean)
returns void language plpgsql security invoker set search_path=public as $$
declare uid uuid:=auth.uid(); meal meal_plan_entries%rowtype;
begin
 if uid is null or p_skip is null then raise exception 'Choose a meal first.';end if;
 perform 1 from profiles where id=uid for update;
 select * into meal from meal_plan_entries where id=p_id and user_id=uid
   and recipe_id=p_recipe and date=p_date and slot=p_slot for update;
 if not found or meal.status='logged' then raise exception 'This meal changed. Please refresh.';end if;
 if p_skip and exists(select 1 from meal_plan_entries where user_id=uid and is_leftover_of=p_id and status='planned')
    and not exists(select 1 from cooking_batches where user_id=uid and plan_entry_id=p_id) then
    raise exception 'Skip or change the linked leftovers before skipping dinner.';
 end if;
 update meal_plan_entries set status=case when p_skip then 'skipped' else 'planned' end
   where id=p_id and user_id=uid and status=case when p_skip then 'planned' else 'skipped' end;
end $$;
revoke all on function public.set_meal_skipped(uuid,uuid,date,text,boolean) from public,anon;
grant execute on function public.set_meal_skipped(uuid,uuid,date,text,boolean) to authenticated;
commit;
