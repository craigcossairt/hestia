-- An unfinished capture is never a recipe, a shopping commitment or a meal.
create table public.recipe_drafts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 title text not null, payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=1050000),
 updated_at timestamptz not null default now()
);
create index recent_recipe_drafts on public.recipe_drafts(user_id,updated_at desc);
alter table public.recipe_drafts enable row level security;
create policy "own drafts" on public.recipe_drafts for all to authenticated
 using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));

-- Scans of family cards are private. They never use the public dish-photo bucket.
create table public.recipe_originals (
 recipe_id uuid primary key references public.recipes(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 photo_data text not null check(octet_length(photo_data)<=800000 and photo_data like 'data:image/jpeg;base64,%')
);
alter table public.recipe_originals enable row level security;
create policy "own recipe scans" on public.recipe_originals for all to authenticated
 using(user_id=(select auth.uid())) with check (user_id=(select auth.uid()) and exists
 (select 1 from public.recipes r where r.id=recipe_id and r.owner_id=(select auth.uid())));

create function public.save_recipe_capture(p_id uuid,p_data jsonb) returns uuid
language plpgsql security invoker set search_path=public as $$
declare uid uuid:=auth.uid(); existing recipes%rowtype;
begin
 if uid is null then raise exception 'Please sign in';end if;
 perform 1 from profiles where id=uid for update;
 select * into existing from recipes where id=p_id and owner_id=uid;
 if found then return existing.id;end if;
 if length(trim(coalesce(p_data->>'name','')))=0 or coalesce(jsonb_array_length(p_data->'ingredients'),0)=0
 or coalesce(jsonb_array_length(p_data->'steps'),0)=0 or coalesce((p_data->>'servings')::int,0)<1 then
  raise exception 'Review title, yield, ingredients and directions';end if;
 insert into recipes(id,owner_id,origin,name,source_url,source_text,source_image_url,photo_url,ingredients_json,steps_json,
   servings,yield_confirmed,time_min,prep_min,cook_min,kcal,protein,carbs,fat,nutrition_source,tags,tips_json,family_notes_json)
 values(p_id,uid,p_data->>'origin',trim(p_data->>'name'),nullif(p_data->>'source_url',''),nullif(p_data->>'source_text',''),
  nullif(p_data->>'image_url',''),nullif(p_data->>'image_url',''),p_data->'ingredients',p_data->'steps',
  (p_data->>'servings')::int,true,(p_data->>'time_min')::int,(p_data->>'prep_min')::int,(p_data->>'cook_min')::int,
  (p_data->>'kcal')::int,(p_data->>'protein')::int,(p_data->>'carbs')::int,(p_data->>'fat')::int,p_data->>'nutrition_source',
  array(select jsonb_array_elements_text(p_data->'tags')),coalesce(p_data->'tips','[]'::jsonb),coalesce(p_data->'family_modifications','[]'::jsonb));
 if nullif(p_data->>'original_photo','') is not null then
   insert into recipe_originals(recipe_id,user_id,photo_data) values(p_id,uid,p_data->>'original_photo');
 end if;
 insert into saved_recipes(user_id,recipe_id) values(uid,p_id);
 delete from recipe_drafts where id=p_id and user_id=uid;
 return p_id;
end $$;
revoke all on function public.save_recipe_capture(uuid,jsonb) from public,anon;
grant execute on function public.save_recipe_capture(uuid,jsonb) to authenticated;
