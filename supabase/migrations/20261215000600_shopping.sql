-- A flexible dinner is a committed meal without a day yet. It can be
-- scheduled once, retaining its ID. Suggestions never enter this table.
begin;
-- Cart submission requires a confirmed product UPC, which can differ from the catalog ID.
alter table public.kroger_price_cache add column upc text;
create table public.flexible_dinners(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 week_start date not null check(extract(isodow from week_start)=1),
 recipe_id uuid not null references public.recipes(id) on delete cascade,
 batch_servings numeric not null check(batch_servings between .25 and 100),
 include_in_shop boolean not null default true,
 created_at timestamptz not null default now()
);
create index current_dinner_choices on public.flexible_dinners(user_id,week_start);
alter table public.flexible_dinners enable row level security;
create policy "read own choices" on public.flexible_dinners for select to authenticated using(user_id=(select auth.uid()));

create function public.change_flexible_dinner(p_action text,p_id uuid,p_week date,p_recipe uuid default null,
 p_batch numeric default null,p_day date default null,p_include boolean default true) returns uuid
language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); dinner flexible_dinners%rowtype; target date; portions numeric;
begin
 if uid is null or p_id is null or p_week is null or extract(isodow from p_week)<>1 then raise exception 'Check selected week';end if;
 perform 1 from profiles where id=uid for update;
 if p_action in ('choose','carry') then
  target:=case when p_action='carry' then p_week+7 else p_week end;
  if exists(select 1 from flexible_dinners where id=p_id and user_id=uid and week_start=target
    and (p_action='carry' or recipe_id=p_recipe)) then return p_id;end if;
  if (select count(*) from flexible_dinners where week_start=target and user_id=uid)>=4 then raise exception 'All four choices are filled. Schedule or remove one first.';end if;
 end if;
 if p_action='choose' then
  select coalesce(p_batch,r.servings) into portions from recipes r where id=p_recipe and (owner_id=uid or owner_id is null);
  if not found or exists(select 1 from meal_plan_entries where id=p_id) then raise exception 'Recipe or choice is unavailable';end if;
  insert into flexible_dinners(id,user_id,week_start,recipe_id,batch_servings,include_in_shop)
    values(p_id,uid,p_week,p_recipe,portions,p_include);
  return p_id;
 end if;
 select * into dinner from flexible_dinners where user_id=uid and id=p_id and week_start=p_week for update;
 if not found then
   if p_action='schedule' and exists(select 1 from meal_plan_entries where id=p_id and user_id=uid and date=p_day and slot='dinner')
   then return p_id;end if;
   raise exception 'That dinner changed. Refresh the plan first.';
 end if;
 case p_action
 when 'schedule' then
   if p_day is null or p_day<p_week or p_day>=p_week+7 then raise exception 'Choose a day in this week';end if;
   if exists(select 1 from meal_plan_entries where user_id=uid and date=p_day and slot='dinner') then raise exception 'That dinner slot is taken. Move it or choose another day.';end if;
   insert into meal_plan_entries(id,user_id,recipe_id,date,slot,batch_servings)
    values(p_id,uid,dinner.recipe_id,p_day,'dinner',dinner.batch_servings);
   delete from flexible_dinners where id=p_id;
 when 'settings' then
   update flexible_dinners set batch_servings=coalesce(p_batch,dinner.batch_servings), include_in_shop=p_include where id=p_id;
 when 'carry' then update flexible_dinners set week_start=target where id=p_id;
 when 'remove' then delete from flexible_dinners where id=p_id;
 else raise exception 'Unknown dinner action';
 end case;
 return p_id;
end $$;

alter table public.profiles add column shopping_trip uuid not null default gen_random_uuid();
create table public.shopping_extras(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 trip uuid not null,name text not null check(length(trim(name)) between 1 and 160),
 qty numeric not null check(qty>0 and qty<=10000),
 unit text not null check(length(unit) between 1 and 50),
 aisle text not null check(aisle in ('produce','protein','bakery','dairy','frozen','pantry','spices','household')),
 added_at timestamptz not null default now()
);
create index current_shopping_extras on public.shopping_extras(user_id,trip);
alter table public.shopping_extras enable row level security;
create policy "own shopping extras" on public.shopping_extras for all to authenticated
 using (user_id=(select auth.uid())) with check(user_id=(select auth.uid()) and
    exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.shopping_trip=trip));

create function public.start_shopping_trip(p_previous uuid) returns uuid
language plpgsql security invoker set search_path=public as $$
declare uid uuid:=auth.uid(); next_trip uuid:=gen_random_uuid();
begin
 perform 1 from profiles where id=uid and shopping_trip=p_previous for update;
 if not found then raise exception 'This trip has ended. Refresh your list.';end if;
 delete from shopping_extras i where user_id=uid and trip=p_previous and exists(
   select 1 from grocery_overrides g where g.user_id=uid and g.item_key=p_previous::text||':extra:'||i.id and checked);
 update profiles set shopping_trip=next_trip where id=uid;
 update shopping_extras set trip=next_trip where user_id=uid and trip=p_previous;
 delete from grocery_overrides where user_id=uid and item_key like p_previous::text||':%';
 return next_trip;
end $$;

-- Both calendar views read seven days. Flexible choices belong to the week
-- containing the first day. Skip cooked slots at the source, not in the UI.
create function public.shopping_meals(p_start date)
returns table(id uuid, recipe_id uuid, name text, ingredients jsonb, servings int, batch numeric, flexible boolean, meal_date date)
language sql stable security invoker set search_path=public as $$
 with meals as (
  select e.id,e.recipe_id,e.batch_servings,false as flexible,e.date as meal_date from meal_plan_entries e
   where e.user_id=(select auth.uid()) and e.date>=p_start and e.date<p_start+7 and e.status='planned'
     and e.is_leftover_of is null and not exists(
      select 1 from cooking_batches b where b.user_id=(select auth.uid()) and b.plan_entry_id=e.id)
  union all
  select d.id,d.recipe_id,d.batch_servings,true,d.week_start from flexible_dinners d
   where d.user_id=(select auth.uid()) and d.week_start=date_trunc('week',p_start::timestamp)::date and d.include_in_shop
 )
 select m.id,r.id,r.name,r.ingredients_json,r.servings,coalesce(m.batch_servings,r.servings),m.flexible,m.meal_date
 from meals m join recipes r on r.id=m.recipe_id order by m.meal_date,m.id
$$;
revoke all on function public.shopping_meals(date),public.start_shopping_trip(uuid),
 public.change_flexible_dinner(text,uuid,date,uuid,numeric,date,boolean) from public,anon;
grant execute on function public.shopping_meals(date),public.start_shopping_trip(uuid),
 public.change_flexible_dinner(text,uuid,date,uuid,numeric,date,boolean) to authenticated;
commit;
