-- One authored recipe, separately sized planned batches, and replayable cooking history.
begin;
alter table public.recipes
  add column revision uuid not null default gen_random_uuid(),
  add column flow_json jsonb,
  add column source_text text,
  add column origin text check (origin in ('manual','family','url','paste','photo','ai','seed','import')),
  add column nutrition_source text check (nutrition_source in ('unknown','source','estimated','verified')),
  add column yield_confirmed boolean not null default false,
  add column recipe_notes text;

alter table public.pantry_items add column package_size text;
alter table public.profiles add column usual_staples text[] not null default '{}';

-- Previously implicit defaults are intentionally left unconfirmed.
update public.recipes set origin=case when owner_id is null then 'seed'
  when source_url is not null then 'url'
  when 'auto-generated'=any(tags) then 'ai' else 'manual' end,
  nutrition_source=case when kcal is null and protein is null and fat is null and carbs is null then 'unknown'
  when 'auto-generated'=any(tags) then 'estimated' else 'source' end;
-- Exact matches for the twelve unmodified starter rows (ingredient AND step
-- JSON before IDs). Ownership, name or a default of four alone is insufficient.
-- Existing yields require confirmation before resizing, including these.
update public.recipes r set origin='seed',nutrition_source='estimated'
from (values
 ('Greek yogurt parfait with walnuts','b205d09ccc817f8054e9d8cbe2488203'),
 ('Veggie scramble with toast','76676745a648bc176f9057812751ed03'),
 ('Overnight oats with peanut butter','4b7c942d4576f4e64e9dd1cec475beeb'),
 ('Chicken caesar lunch bowl','d3c3375048f350a710dec5fb88405a80'),
 ('Turkey hummus wrap','e58738c758e4a7edfc2ddfb04d4664e4'),
 ('Quinoa power bowl','87b14caf0524b5badeb0bf48c44f7051'),
 ('Sheet pan salmon and broccoli','faf3637421ce1b50ada8bd76b680f2fc'),
 ('Chicken stir-fry with brown rice','328330be679d453c5d2ae63af10212ff'),
 ('Black bean tacos','1e76766eb2cb2f4e77764f1808cb304d'),
 ('Spaghetti with garlic shrimp','831d5818949f59c86daf085328b5f90e'),
 ('Turkey chili','fb0210ff972c64248c475126eaff5b42'),
 ('Mediterranean chicken bowl','6747e6ed2eb57eee0b2a5f2c6fe61c5d')
) as starter(name,fingerprint)
where r.name=starter.name and r.source_url is null and r.origin='manual'
 and md5(r.ingredients_json::text||r.steps_json::text)=starter.fingerprint;
alter table public.recipes alter column origin set not null;

create table public.recipe_versions (
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  revision uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  snapshot jsonb not null,
  replaced_at timestamptz not null default now(),
  primary key (recipe_id,revision)
);
create index versions_for_user on public.recipe_versions(user_id,recipe_id,replaced_at desc);
alter table public.recipe_versions enable row level security;
create policy "read own versions" on public.recipe_versions for select to authenticated using(user_id=(select auth.uid()));

create function public.with_recipe_ids(rows_json jsonb)
returns jsonb language sql volatile set search_path=public as $$
  select coalesce(jsonb_agg(case when coalesce(row->>'id','')='' then row||jsonb_build_object('id',gen_random_uuid()) else row end order by idx),'[]')
  from jsonb_array_elements(rows_json) with ordinality as a(row,idx)
$$;


-- These are the database equivalents of grocery/units.ts and
-- grocery/availability.ts. The same arithmetic drives the library filter
-- and the locked deduction. A client-provided conversion is never needed.
create function public.food_word(w text) returns text immutable language sql set search_path=public as $$
 select case when length(w)<4 or w in ('asparagus','hummus','couscous','molasses','citrus','bass','swiss','watercress')
           or w~'(oats|greens|grits|chips|sprouts|leaves|seeds|nuts|peas|berries)$' then w
   when w like '%ies' then left(w,-3)||'y'
   when w~'(ches|shes|xes|oes)$' then left(w,-2)
   when w like '%s' and w not like '%ss' then left(w,-1)
   else w end
$$;
create type public.food_unit as (item text,bucket text,factor numeric,check_pack boolean);
create function public.food_measure(n text,u text,pack text) returns public.food_unit
language plpgsql immutable set search_path=public as $$
declare
 item text; word text; category text:='count'; factor numeric:=1; check_pack boolean:=false; size_label text;
 unit text:=lower(trim(coalesce(u,'')));
begin
 item:='';
 foreach word in array regexp_split_to_array(trim(regexp_replace(lower(coalesce(n,'')),'\([^)]*\)',' ','g')),'\s+') loop
  item:=item||' '||food_word(word);
 end loop;
 item:=trim(item);
 unit:=case unit
   when 'boxes' then 'box' when 'pinches' then 'pinch' when 'bunches' then 'bunch' when 'loaves' then 'loaf'
   when 'packs' then 'package' when 'milliliters' then 'ml' when 'millilitres' then 'ml'
   when 'each.' then 'each' when 'eachs' then 'each'
   else case when unit~'^(cups|gallons|tablespoons|teaspoons|pounds|lbs|ounces|ozs|grams|kilograms|kgs|liters|litres|mls|packages|cans|bags|bottles|jars|cartons|sticks|blocks|containers|cloves|slices|sprigs|heads|pints|quarts|tsps|tbsps)$' then left(unit,-1) else unit end end;
 if unit in ('tsp','teaspoon','tbsp','tablespoon','fl oz','fluid ounce','cup','pint','pt','quart','qt','gallon','gal','ml','l','liter','litre') then
  category:='volume';
  factor:=case when unit in ('tbsp','tablespoon') then 3 when unit in ('fl oz','fluid ounce') then 6
    when unit='cup' then 48 when unit in ('pint','pt') then 96 when unit in ('quart','qt') then 192
    when unit in ('gallon','gal') then 768 when unit='ml' then 0.2029 when unit in ('l','liter','litre') then 202.9 else 1 end;
 elsif unit in ('g','gram','kg','kilogram','oz','ounce','lb','pound','mg') then
  category:='weight';
  factor:=case when unit in ('kg','kilogram') then 1000 when unit in ('oz','ounce') then 28.3495
    when unit in ('lb','pound') then 453.592 when unit='mg' then 0.001 else 1 end;
 elsif unit in ('dozen','doz') then factor:=12;
 elsif unit in ('can','box','bag','bottle','jar','carton','package','pack','loaf','stick','block','container','head','clove','pinch','slice','bunch','sprig') then
  size_label:=regexp_replace(lower(coalesce(nullif(pack,''),substring(lower(n) from '\(\s*(\d+(?:\.\d+)?\s*(?:fl\s*oz|oz|g|kg|lb|ml|l))\s*\)'),'')),'\s','','g');
  check_pack:=size_label='' and unit in ('can','box','bag','bottle','jar','carton','package','pack','container');
  category:='package:'||unit||':'||size_label;
 elsif unit not in ('','each','ea','count','small','medium','med','large','lg','xl','extra large','jumbo') then
  item:=trim(regexp_replace(food_word(unit)||' '||item,'\s+',' ','g'));
 end if;
 return (item,jsonb_build_array(item,category)::text,factor,check_pack)::food_unit;
end $$;

-- Cache normalized names at write time. Repeat lines share stock once.
create function public.food_demand(lines jsonb) returns jsonb immutable language sql set search_path=public as $$
 with normalized as materialized (
   select food_measure(ing->>'name',ing->>'unit',ing->>'package_size') as part,
    case when coalesce(ing->>'amount_kind','exact')='exact' and ing->>'qty'~'^\d+(\.\d+)?$' then (ing->>'qty')::numeric else 0 end qty
   from jsonb_array_elements(lines) ing where coalesce(ing->>'optional','false')<>'true'
 ), grouped as (
   select (part).bucket key, (part).item name,
     case when bool_and(qty>0 and not (part).check_pack) then sum(qty*(part).factor) else 0 end need
   from normalized group by 1,2
 )
 select jsonb_build_object('lines',coalesce(jsonb_object_agg(key,need),'{}'::jsonb),
  'names',coalesce(jsonb_agg(distinct name),'[]'::jsonb)) from grouped
$$;
alter table public.pantry_items add column food_unit public.food_unit generated always as (public.food_measure(name,unit,package_size)) stored;
alter table public.recipes add column has_source_text boolean generated always as (nullif(source_text,'') is not null) stored;
alter table public.recipes add column food_demand jsonb generated always as (public.food_demand(ingredients_json)) stored;

create function public.track_recipe_revision()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op='INSERT' then
    new.origin:=coalesce(new.origin,case when new.owner_id is null then 'seed' when new.source_url is not null then 'url'
      when 'auto-generated'=any(new.tags) then 'ai' else 'manual' end);
    new.nutrition_source:=coalesce(new.nutrition_source,case when new.kcal is null then 'unknown'
      when new.origin='ai' then 'estimated' else 'source' end);
    if new.origin='ai' and 'auto-generated'=any(new.tags) then new.yield_confirmed:=true; end if;
  end if;
  new.ingredients_json:=with_recipe_ids(new.ingredients_json);
  new.steps_json:=with_recipe_ids(new.steps_json);
  if tg_op='UPDATE' then
    new.revision:=old.revision;
    if (new.ingredients_json,new.steps_json,new.servings) is distinct from (old.ingredients_json,old.steps_json,old.servings)
      and new.flow_json is not distinct from old.flow_json and new.flow_json is not null then
      new.flow_json:=jsonb_set(new.flow_json,'{reviewed}','false'::jsonb);
    end if;
    -- A new picture alone need not interrupt cooking.
    if (to_jsonb(new)-array['photo_url','updated_at','food_demand','has_source_text'])=(to_jsonb(old)-array['photo_url','updated_at','food_demand','has_source_text']) then return new; end if;
    if old.owner_id is not null then
      insert into recipe_versions(user_id,recipe_id,revision,snapshot) values(old.owner_id,old.id,old.revision,to_jsonb(old)-array['food_demand','has_source_text']);
    end if;
  end if;
  new.revision:=gen_random_uuid();
  return new;
end $$;
revoke all on function public.track_recipe_revision() from public,anon,authenticated;
update public.recipes set ingredients_json=public.with_recipe_ids(ingredients_json),steps_json=public.with_recipe_ids(steps_json);
create trigger track_recipe_revision before insert or update on public.recipes for each row execute function public.track_recipe_revision();

alter table public.meal_plan_entries
  add column batch_servings numeric check(batch_servings between 0.25 and 100),
  add column portions_today numeric check(portions_today between 0 and 100),
  add column sized_for int check(sized_for>0),
  add column cook_label text check(length(cook_label)<=80);
alter table public.cooking_batches
  add column recipe_revision uuid,
  add column ingredient_portions numeric check(ingredient_portions>0 and ingredient_portions<=100),
  add column cook_label text check(length(cook_label)<=80),
  add column cook_note text check(length(cook_note)<=3000),
  add column make_again boolean,
  add column frozen_portions numeric not null default 0 check(frozen_portions>=0 and frozen_portions<=remaining_portions),
  add column thaw_on date,
  add column inventory_unmatched jsonb not null default '[]';
create index batches_for_recipe on public.cooking_batches(user_id,recipe_id,cooked_at desc);
create index upcoming_recipe_slots on public.meal_plan_entries(user_id,recipe_id,date);

create function public.clear_replaced_batch()
returns trigger language plpgsql set search_path=public as $$
begin
  if new.recipe_id is distinct from old.recipe_id or new.is_leftover_of is distinct from old.is_leftover_of then
    new.batch_servings:=null; new.portions_today:=null; new.sized_for:=null; new.cook_label:=null;
    if new.is_leftover_of is null then new.servings_used:=1; end if;
  end if;
  return new;
end $$;
create trigger clear_replaced_batch before update on public.meal_plan_entries for each row execute function public.clear_replaced_batch();

-- Only a selected meal or matching upcoming meals can be offered to the cook.
create function public.recipe_cooking_slots(p_recipe uuid,p_requested uuid default null)
returns table(id uuid,recipe_id uuid,date date,slot text,status text,is_leftover_of uuid,batch_servings numeric,
              portions_today numeric,servings_used numeric,cook_label text,remaining numeric,frozen numeric,
              recipe_revision uuid,prepared_portions numeric,reserved_elsewhere numeric)
language sql stable security invoker set search_path=public as $$
 select e.id,e.recipe_id,e.date,e.slot,e.status,e.is_leftover_of,e.batch_servings,e.portions_today,e.servings_used,
        e.cook_label,b.remaining_portions,b.frozen_portions,b.recipe_revision,b.ingredient_portions,
        coalesce((select sum(c.servings_used) from meal_plan_entries c
          where c.user_id=e.user_id and c.is_leftover_of=coalesce(e.is_leftover_of,e.id)
          and c.id<>e.id and c.status='planned'),0)
 from meal_plan_entries e join profiles p on p.id=e.user_id
 left join cooking_batches b on b.plan_entry_id=coalesce(e.is_leftover_of,e.id) and b.user_id=e.user_id
 where e.user_id=auth.uid() and e.recipe_id=p_recipe and (e.id=p_requested or
    (e.status='planned' and e.date between (now() at time zone p.timezone)::date and (now() at time zone p.timezone)::date+28))
 order by e.date,e.slot
$$;

create function public.size_planned_batch(p_entry uuid,p_recipe uuid,p_date date,p_slot text,p_portions numeric,p_eat numeric,p_cook text)
returns void language plpgsql security invoker set search_path=public as $$
declare uid uuid:=auth.uid();
begin
 perform 1 from profiles where id=uid for update;
 if p_portions is null or p_eat is null or p_eat>p_portions then raise exception 'Check your batch size and portions to save'; end if;
 if p_portions-p_eat<(select coalesce(sum(servings_used),0) from meal_plan_entries where user_id=uid and is_leftover_of=p_entry and status='planned') then
  raise exception 'Keep enough portions for the planned leftover meals'; end if;
 update meal_plan_entries e set batch_servings=p_portions, portions_today=p_eat, cook_label=nullif(trim(p_cook),''),
 sized_for=1+coalesce((select jsonb_array_length(family_json) from profiles where id=uid),0)
 where e.id=p_entry and e.user_id=uid and e.recipe_id=p_recipe and e.date=p_date and e.slot=p_slot
   and e.is_leftover_of is null and e.status='planned' and not exists(select 1 from cooking_batches where plan_entry_id=e.id);
 if not found then raise exception 'That meal changed or has already been cooked. Reopen it from Plan.'; end if;
end $$;

-- Changing family size must not edit the cookbook, detach history, resize cooked
-- food or resize a leftover independently. This operation is idempotent by size.
create function public.resize_upcoming_meals(p_kind text)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare uid uuid:=auth.uid(); prof profiles%rowtype; current_size int; prior_size int; n int; changed int;
begin
 select * into strict prof from profiles where id=uid for update;
 if p_kind not in ('removed','added') then raise exception 'Unknown household change'; end if;
 select 1+count(*) into current_size from jsonb_array_elements(coalesce(prof.family_json,'[]')) m where nullif(trim(m->>'name'),'') is not null;
 prior_size:=greatest(1,current_size+case when p_kind='added' then -1 else 1 end);
 with eligible as (
  select e.id,e.recipe_id,coalesce(e.batch_servings,r.servings,1) portions,
     coalesce(e.sized_for,prior_size) previous,e.portions_today,
     (select coalesce(sum(c.servings_used),0) from meal_plan_entries c where c.user_id=uid and c.is_leftover_of=e.id and c.status='planned') reserved
  from meal_plan_entries e join recipes r on r.id=e.recipe_id
  where e.user_id=uid and e.status='planned' and e.date>=(now() at time zone prof.timezone)::date
  and e.is_leftover_of is null and not exists(select 1 from cooking_batches b where b.plan_entry_id=e.id)
 ), sizes as (
  select *,greatest(1,round(portions*current_size/previous),reserved+1) portions_new from eligible
 ), resized as (
  update meal_plan_entries e set batch_servings=s.portions_new,
    portions_today=least(s.portions_new-s.reserved,coalesce(round(s.portions_today*current_size/s.previous),current_size)),
    sized_for=current_size from sizes s where e.id=s.id and s.previous<>current_size
    returning e.recipe_id
 )
 select (select count(*) from eligible),count(distinct recipe_id) into n,changed from resized;
 return jsonb_build_object('mealsKept',n,'recipesScaled',changed,'householdSize',current_size,'previousSize',prior_size);
end $$;

create or replace function public.complete_household_cooking(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); prof profiles%rowtype; rec recipes%rowtype; ent meal_plan_entries%rowtype;
 batch cooking_batches%rowtype; req uuid; rid uuid; entry_id uuid; qty numeric; eaten numeric:=0;
 eater jsonb; member_id text; portion numeric; stamp timestamptz; slot_value text; ing jsonb;
 needed numeric; take_qty numeric; conversion numeric; measure food_unit; stock pantry_items%rowtype; leftover jsonb; unmatched jsonb:='[]'::jsonb;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 select * into strict prof from profiles where id=uid for update;
 req:=(p_payload->>'requestId')::uuid; rid:=(p_payload->>'recipeId')::uuid; qty:=(p_payload->>'servings')::numeric;
 entry_id:=nullif(p_payload->>'planEntryId','')::uuid;
 if req is null or qty is null or qty<=0 or qty>100 then raise exception 'Invalid cooking session'; end if;
 select * into batch from cooking_batches where user_id=uid and request_id=req;
 if found and (batch.recipe_id<>rid or batch.plan_entry_id is distinct from entry_id) then raise exception 'This save belongs to another meal. Refresh the recipe.'; end if;
 if found then return jsonb_build_object('ok',true,'batchId',batch.id,'remainingPortions',batch.remaining_portions,'inventoryUpdated',batch.inventory_consumed,'inventoryUnmatched',batch.inventory_unmatched); end if;
 if entry_id is not null and exists(select 1 from cooking_batches where user_id=uid and plan_entry_id=entry_id) then
  raise exception 'This meal has already been cooked. Reopen the meal to see its batch.';
 end if;
 select * into strict rec from recipes where id=rid and (owner_id=uid or owner_id is null) for share;
 -- A resumed cook must consume ingredients from the exact revision on screen.
 if p_payload->>'recipeRevision' is not null and rec.revision<>(p_payload->>'recipeRevision')::uuid then
   select v.* into rec from recipe_versions h, lateral jsonb_populate_record(null::recipes,h.snapshot) v
     where h.recipe_id=rid and h.user_id=uid and h.revision=(p_payload->>'recipeRevision')::uuid;
   if not found then raise exception 'The original recipe is unavailable. Check your recipe before recording.'; end if;
 end if;
 if entry_id is not null then
  select * into ent from meal_plan_entries where id=entry_id and user_id=uid for update;
  if not found or ent.recipe_id is distinct from rid or
    (p_payload->>'slot' is not null and p_payload->>'slot'<>ent.slot) or
    (p_payload->>'planDate' is not null and (p_payload->>'planDate')::date<>ent.date) or
    (p_payload ? 'plannedBatch' and (p_payload->>'plannedBatch')::numeric is distinct from ent.batch_servings)
    then raise exception 'This meal changed. Reopen it from Plan before recording.'; end if;
  if ent.is_leftover_of is not null then raise exception 'Choose the original cooking slot for this recipe'; end if;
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
 insert into cooking_batches(user_id,recipe_id,plan_entry_id,request_id,portions_cooked,remaining_portions,cooked_at,inventory_consumed,recipe_revision,ingredient_portions,cook_label,cook_note,make_again,frozen_portions,thaw_on)
 values(uid,rid,entry_id,req,qty,qty-eaten,stamp,coalesce(prof.auto_decrement_pantry,false),
  rec.revision,coalesce((p_payload->>'ingredientPortions')::numeric,qty),coalesce(nullif(trim(p_payload->>'cookLabel'),''),ent.cook_label),nullif(trim(p_payload->>'note'),''),
  (p_payload->>'makeAgain')::boolean,coalesce((p_payload->>'frozen')::numeric,0),(p_payload->>'thawOn')::date) returning * into batch;
 -- Consume matching inventory once per batch. Exact normalized names and units
 -- avoid silently treating salt as garlic salt or volume as weight.
 if prof.auto_decrement_pantry then
 for ing in select value from jsonb_array_elements(rec.ingredients_json) loop
  if coalesce((ing->>'optional')::boolean,false) and not coalesce((p_payload->'optionalIds') ? (ing->>'id'),false) then
    continue;
  end if;
  if coalesce(ing->>'amount_kind','exact')<>'exact' or coalesce((ing->>'qty')::numeric,0)<=0 then
    unmatched:=unmatched||jsonb_build_array(ing->>'name');
    continue;
  end if;
  needed:=greatest(0,coalesce((ing->>'qty')::numeric,0))*batch.ingredient_portions/greatest(1,coalesce(rec.servings,1));
  measure:=food_measure(ing->>'name',ing->>'unit',ing->>'package_size');
  for stock in select * from pantry_items p where p.user_id=uid and (p.expires_at is null or p.expires_at>=now()) and not measure.check_pack and (p.food_unit).bucket=measure.bucket
     order by expires_at nulls last,added_at,id for update loop
   exit when needed<=0;
   conversion:=measure.factor/(stock.food_unit).factor;
   if conversion<=0 or conversion>1000000000 then raise exception 'Invalid inventory conversion'; end if;
   take_qty:=least(greatest(0,stock.qty),needed*conversion);
   if stock.qty<=take_qty then delete from pantry_items where id=stock.id;
   else update pantry_items set qty=pantry_items.qty-take_qty where id=stock.id; end if;
   needed:=greatest(0,needed-take_qty/conversion);
  end loop;
  if needed>0.00001 then unmatched:=unmatched||jsonb_build_array(ing->>'name'); end if;
 end loop;
 end if;
 for eater in select value from jsonb_array_elements(coalesce(p_payload->'eaters','[]'::jsonb)) loop
  portion:=(eater->>'portions')::numeric; member_id:=nullif(eater->>'familyMemberId','');
  insert into meal_logs(user_id,recipe_id,slot,family_member_id,logged_at,kcal,protein,carbs,fat,plan_entry_id,batch_id,portions)
  values(uid,rid,slot_value,member_id,stamp,round(rec.kcal*portion*batch.ingredient_portions/qty)::int,round(rec.protein*portion*batch.ingredient_portions/qty)::int,round(rec.carbs*portion*batch.ingredient_portions/qty)::int,round(rec.fat*portion*batch.ingredient_portions/qty)::int,
   case when member_id is null then entry_id else null end,batch.id,portion);
 end loop;
 if entry_id is not null and exists(select 1 from jsonb_array_elements(coalesce(p_payload->'eaters','[]'::jsonb)) person where nullif(person->>'familyMemberId','') is null) then
  update meal_plan_entries set status='logged' where id=entry_id;
 end if;
 leftover:=p_payload->'leftover';
 if leftover is not null and leftover<>'null'::jsonb then
  if entry_id is null then raise exception 'Schedule leftovers from a planned cooking slot'; end if;
  if (leftover->>'portions')::numeric<=0 or (leftover->>'portions')::numeric>batch.remaining_portions-batch.frozen_portions then raise exception 'Not enough leftovers for that meal'; end if;
  if (leftover->>'date')::date<ent.date then raise exception 'Leftovers cannot precede cooking'; end if;
  insert into meal_plan_entries(user_id,date,slot,recipe_id,status,is_leftover_of,servings_used)
  values(uid,(leftover->>'date')::date,leftover->>'slot',rid,'planned',entry_id,(leftover->>'portions')::numeric);
 end if;
 if entry_id is not null and (select coalesce(sum(servings_used),0) from meal_plan_entries where is_leftover_of=entry_id and user_id=uid and status='planned') > batch.remaining_portions-batch.frozen_portions then
  raise exception 'Set aside enough portions for planned leftovers or adjust those meals first.';
 end if;
 update cooking_batches set inventory_unmatched=unmatched where id=batch.id;
 return jsonb_build_object('ok',true,'batchId',batch.id,'remainingPortions',batch.remaining_portions,'inventoryUnmatched',unmatched,'inventoryUpdated',batch.inventory_consumed);
end $$;


revoke all on function public.recipe_cooking_slots(uuid,uuid),public.resize_upcoming_meals(text),
 public.size_planned_batch(uuid,uuid,date,text,numeric,numeric,text) from public,anon;
grant execute on function public.recipe_cooking_slots(uuid,uuid),public.resize_upcoming_meals(text),
 public.size_planned_batch(uuid,uuid,date,text,numeric,numeric,text) to authenticated;
commit;
