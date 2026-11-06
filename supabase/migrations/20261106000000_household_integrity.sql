-- Atomic household mutations. Apply after every earlier migration.
begin;
alter table public.profiles add column if not exists timezone text not null default 'UTC';
alter table public.profiles add column if not exists nutrition_tracking boolean not null default true;

create or replace function public.increment_daily_ai_usage(p_user_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); n int;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 insert into daily_ai_usage(user_id,day,count) values(uid,current_date,1)
 on conflict(user_id,day) do update set count=daily_ai_usage.count+1 returning count into n;
 return n;
end $$;
revoke all on function public.increment_daily_ai_usage(uuid) from public, anon;
grant execute on function public.increment_daily_ai_usage(uuid) to authenticated;

create table if not exists public.cooking_batches (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 recipe_id uuid not null references public.recipes(id) on delete cascade,
 plan_entry_id uuid references public.meal_plan_entries(id) on delete set null,
 request_id uuid not null,
 portions_cooked numeric not null check(portions_cooked>0 and portions_cooked<=100),
 remaining_portions numeric not null check(remaining_portions>=0),
 cooked_at timestamptz not null default now(),
 inventory_consumed boolean not null default false,
 unique(user_id,request_id), unique(plan_entry_id),
 check(remaining_portions<=portions_cooked)
);
alter table public.cooking_batches add column if not exists inventory_consumed boolean not null default false;
alter table public.cooking_batches enable row level security;
drop policy if exists "read own cooking batches" on public.cooking_batches;
create policy "read own cooking batches" on public.cooking_batches for select to authenticated using(user_id=(select auth.uid()));
-- Mutations go through the atomic functions below.
alter table public.meal_logs add column if not exists plan_entry_id uuid references public.meal_plan_entries(id) on delete set null;
alter table public.meal_logs add column if not exists batch_id uuid references public.cooking_batches(id) on delete set null;
alter table public.meal_logs add column if not exists portions numeric not null default 1 check(portions>0 and portions<=100);
alter table public.meal_logs add column if not exists request_id uuid;
create unique index if not exists meal_logs_plan_entry_unique on public.meal_logs(plan_entry_id) where plan_entry_id is not null;
create unique index if not exists meal_logs_request_unique on public.meal_logs(user_id,request_id) where request_id is not null;
create index if not exists cooking_batches_user_idx on public.cooking_batches(user_id,cooked_at desc);

-- Resolve the user inside every definer function. Serialize household mutations
-- on the profile row, so concurrent requests cannot consume the same portions.
create or replace function public.log_household_meal(p_payload jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); prof profiles%rowtype; ent meal_plan_entries%rowtype;
 rec recipes%rowtype; batch cooking_batches%rowtype; log_id uuid; req uuid;
 rid uuid; member_id text; entry_id uuid; linked_entry_id uuid; stamp timestamptz; slot_value text; qty numeric;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 select * into strict prof from profiles where id=uid for update;
 req:=nullif(p_payload->>'request_id','')::uuid;
 if req is not null then
  select id into log_id from meal_logs where user_id=uid and request_id=req;
  if found then return log_id; end if;
 end if;
 entry_id:=nullif(p_payload->>'plan_entry_id','')::uuid;
 member_id:=nullif(p_payload->>'family_member_id','');
 if member_id is not null and not exists(select 1 from jsonb_array_elements(coalesce(prof.family_json,'[]'::jsonb)) m where m->>'id'=member_id::text) then raise exception 'Household member not found'; end if;
 stamp:=coalesce((p_payload->>'logged_at')::timestamptz,now());
 slot_value:=p_payload->>'slot'; qty:=coalesce((p_payload->>'portions')::numeric,1);
 if qty<=0 or qty>100 then raise exception 'Invalid portion count'; end if;
 if entry_id is not null then
  select id into log_id from meal_logs where user_id=uid and plan_entry_id=entry_id;
  if found then return log_id; end if;
  select * into strict ent from meal_plan_entries where id=entry_id and user_id=uid for update;
  if ent.status='skipped' then raise exception 'This meal was skipped'; end if;
  if (stamp at time zone prof.timezone)::date<>ent.date then raise exception 'Meal date does not match plan'; end if;
  rid:=ent.recipe_id; slot_value:=ent.slot;
 else
  rid:=nullif(p_payload->>'recipe_id','')::uuid;
 end if;
 if rid is not null then
  select * into strict rec from recipes where id=rid and (owner_id=uid or owner_id is null);
 elsif nullif(trim(p_payload->>'custom_name'),'') is null then raise exception 'A meal name is required';
 end if;
 linked_entry_id:=entry_id;
 if entry_id is null and member_id is null and slot_value is not null then
  select * into ent from meal_plan_entries e where e.user_id=uid and e.date=(stamp at time zone prof.timezone)::date and e.slot=slot_value and e.status='planned' and not exists(select 1 from meal_logs l where l.plan_entry_id=e.id);
  linked_entry_id:=ent.id;
 end if;
 if linked_entry_id is not null and ent.recipe_id=rid then
  select * into batch from cooking_batches where user_id=uid and plan_entry_id=coalesce(ent.is_leftover_of,ent.id) for update;
  if found then
   if batch.remaining_portions<qty then raise exception 'Not enough portions remain in this cooked batch'; end if;
   update cooking_batches set remaining_portions=remaining_portions-qty where id=batch.id;
  elsif ent.is_leftover_of is not null then raise exception 'Record the original cooking session before eating leftovers';
  end if;
 end if;
 insert into meal_logs(user_id,recipe_id,custom_name,slot,family_member_id,logged_at,kcal,protein,carbs,fat,plan_entry_id,batch_id,portions,request_id)
 values(uid,rid,p_payload->>'custom_name',slot_value,member_id,stamp,
  case when entry_id is not null then round(rec.kcal*qty)::int else (p_payload->>'kcal')::int end,
  case when entry_id is not null then round(rec.protein*qty)::int else (p_payload->>'protein')::int end,
  case when entry_id is not null then round(rec.carbs*qty)::int else (p_payload->>'carbs')::int end,
  case when entry_id is not null then round(rec.fat*qty)::int else (p_payload->>'fat')::int end,
  linked_entry_id,batch.id,qty,req) returning id into log_id;
 if linked_entry_id is not null then update meal_plan_entries set status='logged' where id=linked_entry_id; end if;
 return log_id;
end $$;

create or replace function public.remove_household_meal(p_log_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); item meal_logs%rowtype;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 perform 1 from profiles where id=uid for update;
 select * into item from meal_logs where id=p_log_id and user_id=uid for update;
 if not found then return; end if;
 delete from meal_logs where id=item.id;
 if item.batch_id is not null then update cooking_batches set remaining_portions=least(portions_cooked,remaining_portions+item.portions) where id=item.batch_id and user_id=uid; end if;
 if item.plan_entry_id is not null then update meal_plan_entries set status='planned' where id=item.plan_entry_id and user_id=uid and status='logged'; end if;
end $$;

create or replace function public.complete_household_cooking(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); prof profiles%rowtype; rec recipes%rowtype; ent meal_plan_entries%rowtype;
 batch cooking_batches%rowtype; req uuid; rid uuid; entry_id uuid; qty numeric; eaten numeric:=0;
 eater jsonb; member_id text; portion numeric; stamp timestamptz; slot_value text; ing jsonb;
 needed numeric; take_qty numeric; conversion numeric; ingredient_index int:=0; stock pantry_items%rowtype; leftover jsonb; unmatched jsonb:='[]'::jsonb;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 select * into strict prof from profiles where id=uid for update;
 req:=(p_payload->>'requestId')::uuid; rid:=(p_payload->>'recipeId')::uuid; qty:=(p_payload->>'servings')::numeric;
 entry_id:=nullif(p_payload->>'planEntryId','')::uuid;
 if req is null or qty is null or qty<=0 or qty>100 then raise exception 'Invalid cooking session'; end if;
 select * into batch from cooking_batches where user_id=uid and (request_id=req or (entry_id is not null and plan_entry_id=entry_id));
 if found then return jsonb_build_object('ok',true,'batchId',batch.id,'remainingPortions',batch.remaining_portions,'inventoryUpdated',batch.inventory_consumed); end if;
 select * into strict rec from recipes where id=rid and (owner_id=uid or owner_id is null);
 if entry_id is not null then
  select * into strict ent from meal_plan_entries where id=entry_id and user_id=uid;
  if ent.recipe_id<>rid or ent.is_leftover_of is not null then raise exception 'Choose the original cooking slot for this recipe'; end if;
  if ent.status<>'planned' then raise exception 'Undo the eaten or skipped meal before recording cooking'; end if;
  if exists(select 1 from meal_logs where plan_entry_id=entry_id) then raise exception 'This meal is already logged; remove its log before completing cooking'; end if;
 end if;
 stamp:=coalesce((p_payload->>'loggedAt')::timestamptz,now()); slot_value:=coalesce(p_payload->>'slot',ent.slot,'dinner');
 if entry_id is not null and ent.date<>(stamp at time zone prof.timezone)::date then raise exception 'Cooking date must match the planned day'; end if;
 for eater in select value from jsonb_array_elements(coalesce(p_payload->'eaters','[]'::jsonb)) loop
  portion:=(eater->>'portions')::numeric;
  if portion is null or portion<=0 or portion>100 then raise exception 'Invalid portions eaten'; end if;
  eaten:=eaten+portion;
  member_id:=nullif(eater->>'familyMemberId','');
  if member_id is not null and not exists(select 1 from jsonb_array_elements(coalesce(prof.family_json,'[]'::jsonb)) m where m->>'id'=member_id::text) then raise exception 'Household member not found'; end if;
 end loop;
 if eaten>qty then raise exception 'Portions eaten exceed portions cooked'; end if;
 insert into cooking_batches(user_id,recipe_id,plan_entry_id,request_id,portions_cooked,remaining_portions,cooked_at,inventory_consumed)
 values(uid,rid,entry_id,req,qty,qty-eaten,stamp,coalesce(prof.auto_decrement_pantry,false)) returning * into batch;
 -- Consume matching inventory once per batch. Exact normalized names and units
 -- avoid silently treating salt as garlic salt or volume as weight.
 if prof.auto_decrement_pantry then
 for ing in select value from jsonb_array_elements(rec.ingredients_json) loop
  needed:=greatest(0,coalesce((ing->>'qty')::numeric,0))*qty/greatest(1,coalesce(rec.servings,1));
  for stock in select * from pantry_items p where p.user_id=uid and (
   (lower(trim(p.name))=lower(trim(ing->>'name')) and lower(trim(p.unit))=lower(trim(ing->>'unit'))) or
   exists(select 1 from jsonb_array_elements(coalesce(p_payload->'inventoryMatches','[]'::jsonb)) x where (x->>'ingredientIndex')::int=ingredient_index and x->>'pantryId'=p.id::text and x->>'pantryName'=p.name and x->>'pantryUnit'=p.unit and x->>'recipeName'=ing->>'name' and x->>'recipeUnit'=ing->>'unit')
  ) order by expires_at nulls last,added_at for update loop
   exit when needed<=0;
   select (x->>'factor')::numeric into conversion from jsonb_array_elements(coalesce(p_payload->'inventoryMatches','[]'::jsonb)) x where (x->>'ingredientIndex')::int=ingredient_index and x->>'pantryId'=stock.id::text and x->>'pantryName'=stock.name and x->>'pantryUnit'=stock.unit and x->>'recipeName'=ing->>'name' and x->>'recipeUnit'=ing->>'unit' limit 1;
   conversion:=coalesce(conversion,1);
   if conversion<=0 or conversion>1000000000 then raise exception 'Invalid inventory conversion'; end if;
   take_qty:=least(greatest(0,stock.qty),needed*conversion);
   if stock.qty<=take_qty then delete from pantry_items where id=stock.id;
   else update pantry_items set qty=pantry_items.qty-take_qty where id=stock.id; end if;
   needed:=greatest(0,needed-take_qty/conversion);
  end loop;
  if needed>0.00001 then unmatched:=unmatched||jsonb_build_array(ing->>'name'); end if;
  ingredient_index:=ingredient_index+1;
 end loop;
 end if;
 for eater in select value from jsonb_array_elements(coalesce(p_payload->'eaters','[]'::jsonb)) loop
  portion:=(eater->>'portions')::numeric; member_id:=nullif(eater->>'familyMemberId','');
  insert into meal_logs(user_id,recipe_id,slot,family_member_id,logged_at,kcal,protein,carbs,fat,plan_entry_id,batch_id,portions)
  values(uid,rid,slot_value,member_id,stamp,round(rec.kcal*portion)::int,round(rec.protein*portion)::int,round(rec.carbs*portion)::int,round(rec.fat*portion)::int,
   case when member_id is null then entry_id else null end,batch.id,portion);
 end loop;
 if entry_id is not null and exists(select 1 from jsonb_array_elements(coalesce(p_payload->'eaters','[]'::jsonb)) person where nullif(person->>'familyMemberId','') is null) then
  update meal_plan_entries set status='logged' where id=entry_id;
 end if;
 leftover:=p_payload->'leftover';
 if leftover is not null and leftover<>'null'::jsonb then
  if entry_id is null then raise exception 'Schedule leftovers from a planned cooking slot'; end if;
  if (leftover->>'portions')::numeric<=0 or (leftover->>'portions')::numeric>batch.remaining_portions then raise exception 'Not enough leftovers for that meal'; end if;
  if (leftover->>'date')::date<ent.date then raise exception 'Leftovers cannot precede cooking'; end if;
  insert into meal_plan_entries(user_id,date,slot,recipe_id,status,is_leftover_of,servings_used)
  values(uid,(leftover->>'date')::date,leftover->>'slot',rid,'planned',entry_id,(leftover->>'portions')::numeric);
 end if;
 return jsonb_build_object('ok',true,'batchId',batch.id,'remainingPortions',batch.remaining_portions,'inventoryUnmatched',unmatched,'inventoryUpdated',batch.inventory_consumed);
end $$;

create table if not exists public.plan_save_requests (
 user_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null, result jsonb not null, created_at timestamptz not null default now(),
 primary key(user_id,request_id)
);
alter table public.plan_save_requests enable row level security;

create or replace function public.save_household_plan(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); req uuid; saved jsonb; m jsonb; r jsonb; row_id uuid; recipe_id_value uuid;
 source_id uuid; source_row meal_plan_entries%rowtype; current_row meal_plan_entries%rowtype; ids uuid[]:='{}';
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
 if jsonb_typeof(p_payload->'meals')<>'array' or jsonb_array_length(p_payload->'meals')>60 then raise exception 'Invalid meal list'; end if;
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
   ids:=array_append(ids,current_row.id); skipped:=skipped+1; i:=i+1; continue;
  end if;
  source_id:=null; recipe_id_value:=null;
  if m->>'is_leftover_of_existing_entry_id' is not null then source_id:=(m->>'is_leftover_of_existing_entry_id')::uuid;
  elsif m->>'is_leftover_of_index' is not null then
   source_index:=(m->>'is_leftover_of_index')::int;
   if source_index<0 or source_index>=i then raise exception 'Leftover source must be an earlier meal'; end if;
   source_id:=ids[source_index+1];
  end if;
  if source_id is not null then
   select * into strict source_row from meal_plan_entries where id=source_id and user_id=uid;
   if source_row.is_leftover_of is not null or source_row.date>target_date then raise exception 'Invalid leftover source'; end if;
   recipe_id_value:=source_row.recipe_id;
  else
   r:=m->'recipe';
   if r is null or nullif(trim(r->>'name'),'') is null then raise exception 'Recipe required'; end if;
   select id into recipe_id_value from recipes where owner_id=uid and name=r->>'name' and kcal=(r->>'kcal')::int and protein=(r->>'protein')::int and 'auto-generated'=any(tags) limit 1;
   if recipe_id_value is null then
    insert into recipes(owner_id,name,ingredients_json,steps_json,kcal,protein,carbs,fat,time_min,servings,family_notes_json,tips_json,tags)
    values(uid,r->>'name',r->'ingredients',r->'steps',(r->>'kcal')::int,(r->>'protein')::int,(r->>'carbs')::int,(r->>'fat')::int,(r->>'time_min')::int,
     coalesce((r->>'servings')::int,1),coalesce(r->'family_modifications','[]'::jsonb),coalesce(r->'tips','[]'::jsonb),
     array(select distinct value from jsonb_array_elements_text(coalesce(r->'tags','[]'::jsonb)||'["auto-generated"]'::jsonb)))
    on conflict do nothing returning id into recipe_id_value;
    if recipe_id_value is null then select id into strict recipe_id_value from recipes where owner_id=uid and name=r->>'name' and kcal=(r->>'kcal')::int and protein=(r->>'protein')::int and 'auto-generated'=any(tags); end if;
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
 saved:=jsonb_build_object('ok',true,'created',created,'added',jsonb_array_length(created),'removed',removed,'skipped',skipped,'photos',photos);
 if req is not null then insert into plan_save_requests(user_id,request_id,result) values(uid,req,saved); end if;
 return saved;
end $$;

create table if not exists public.plan_undo_tokens (
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,
 kind text not null,payload jsonb not null,expires_at timestamptz not null default now()+interval '10 minutes'
);
alter table public.plan_undo_tokens enable row level security;

create or replace function public.remove_plan_entry(p_entry_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); item meal_plan_entries%rowtype; token uuid; children jsonb;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 perform 1 from profiles where id=uid for update;
 select * into strict item from meal_plan_entries where id=p_entry_id and user_id=uid;
 if item.status<>'planned' or exists(select 1 from cooking_batches where plan_entry_id=item.id) then raise exception 'Cannot remove an eaten or cooked meal'; end if;
 select coalesce(jsonb_agg(id),'[]'::jsonb) into children from meal_plan_entries where user_id=uid and is_leftover_of=item.id;
 if jsonb_array_length(children)>0 then raise exception 'Remove linked leftover meals first'; end if;
 insert into plan_undo_tokens(user_id,kind,payload) values(uid,'remove',jsonb_build_object('row',to_jsonb(item),'children',children)) returning id into token;
 delete from meal_plan_entries where id=item.id;
 return jsonb_build_object('undo_token',token);
end $$;

create or replace function public.restore_plan_entry(p_token uuid)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); token plan_undo_tokens%rowtype; item meal_plan_entries%rowtype;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 perform 1 from profiles where id=uid for update;
 select * into strict token from plan_undo_tokens where id=p_token and user_id=uid and kind='remove' and expires_at>now() for update;
 select * into item from jsonb_populate_record(null::meal_plan_entries,token.payload->'row');
 if exists(select 1 from meal_plan_entries where user_id=uid and date=item.date and slot=item.slot) then raise exception 'That slot is now occupied'; end if;
 insert into meal_plan_entries select item.*;
 delete from plan_undo_tokens where id=token.id;
end $$;

create or replace function public.move_plan_entry(p_entry_id uuid,p_date date,p_slot text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); item meal_plan_entries%rowtype; other meal_plan_entries%rowtype; token uuid; parking date:=date '0001-01-01';
begin
 if uid is null then raise exception 'Authentication required'; end if;
 perform 1 from profiles where id=uid for update;
 select * into strict item from meal_plan_entries where id=p_entry_id and user_id=uid;
 select * into other from meal_plan_entries where user_id=uid and date=p_date and slot=p_slot;
 if item.status<>'planned' or (other.id is not null and other.status<>'planned') or exists(select 1 from cooking_batches where plan_entry_id in(item.id,other.id)) then raise exception 'Cannot move an eaten or cooked meal'; end if;
 if item.date=p_date and item.slot=p_slot then return '{}'::jsonb; end if;
 insert into plan_undo_tokens(user_id,kind,payload) values(uid,'move',jsonb_build_object('from',to_jsonb(item),'other',to_jsonb(other),'to_date',p_date,'to_slot',p_slot)) returning id into token;
 while exists(select 1 from meal_plan_entries where user_id=uid and date=parking and slot=item.slot) loop parking:=parking+1; end loop;
 update meal_plan_entries set date=parking where id=item.id;
 if other.id is not null then update meal_plan_entries set date=item.date,slot=item.slot where id=other.id; end if;
 update meal_plan_entries set date=p_date,slot=p_slot where id=item.id;
 if exists(select 1 from meal_plan_entries c join meal_plan_entries s on c.is_leftover_of=s.id where c.user_id=uid and c.date<s.date) then raise exception 'Leftovers cannot be scheduled before cooking'; end if;
 return jsonb_build_object('undo_token',token);
end $$;

create or replace function public.undo_plan_move(p_token uuid)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); token plan_undo_tokens%rowtype; item meal_plan_entries%rowtype; other meal_plan_entries%rowtype; result jsonb;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 perform 1 from profiles where id=uid for update;
 select * into strict token from plan_undo_tokens where id=p_token and user_id=uid and kind='move' and expires_at>now() for update;
 select * into item from jsonb_populate_record(null::meal_plan_entries,token.payload->'from');
 select * into other from jsonb_populate_record(null::meal_plan_entries,token.payload->'other');
 if not exists(select 1 from meal_plan_entries where id=item.id and user_id=uid and date=(token.payload->>'to_date')::date and slot=token.payload->>'to_slot' and recipe_id is not distinct from item.recipe_id) then raise exception 'The moved meal changed; undo is no longer safe'; end if;
 if other.id is null then
  if exists(select 1 from meal_plan_entries where user_id=uid and date=item.date and slot=item.slot) then raise exception 'The original slot is now occupied'; end if;
 elsif not exists(select 1 from meal_plan_entries where id=other.id and user_id=uid and date=item.date and slot=item.slot and recipe_id is not distinct from other.recipe_id) then raise exception 'The swapped meal changed; undo is no longer safe'; end if;
 result:=move_plan_entry(item.id,item.date,item.slot);
 delete from plan_undo_tokens where id in(token.id,(result->>'undo_token')::uuid);
end $$;

create or replace function public.set_plan_slot(p_date date,p_slot text,p_recipe_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); item meal_plan_entries%rowtype;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 perform 1 from profiles where id=uid for update;
 if not exists(select 1 from recipes where id=p_recipe_id and (owner_id=uid or owner_id is null)) then raise exception 'Recipe not found'; end if;
 select * into item from meal_plan_entries where user_id=uid and date=p_date and slot=p_slot;
 if found then
  if item.status<>'planned' or exists(select 1 from cooking_batches where plan_entry_id=item.id) then raise exception 'Cannot replace an eaten or cooked meal'; end if;
  if exists(select 1 from meal_plan_entries where is_leftover_of=item.id) then raise exception 'Change linked leftovers before replacing their original meal'; end if;
  update meal_plan_entries set recipe_id=p_recipe_id,is_leftover_of=null where id=item.id;
 else insert into meal_plan_entries(user_id,date,slot,recipe_id,status) values(uid,p_date,p_slot,p_recipe_id,'planned');
 end if;
end $$;
revoke all on function public.set_plan_slot(date,text,uuid) from public,anon;
grant execute on function public.set_plan_slot(date,text,uuid) to authenticated;

revoke all on function public.log_household_meal(jsonb),public.remove_household_meal(uuid),public.complete_household_cooking(jsonb),public.save_household_plan(jsonb),public.remove_plan_entry(uuid),public.restore_plan_entry(uuid),public.move_plan_entry(uuid,date,text),public.undo_plan_move(uuid) from public,anon;
grant execute on function public.log_household_meal(jsonb),public.remove_household_meal(uuid),public.complete_household_cooking(jsonb),public.save_household_plan(jsonb),public.remove_plan_entry(uuid),public.restore_plan_entry(uuid),public.move_plan_entry(uuid,date,text),public.undo_plan_move(uuid) to authenticated;
commit;
