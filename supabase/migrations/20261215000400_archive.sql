-- Each entry has a separate receipt. Interrupted restores can be replayed
-- without overwriting an existing recipe or downgrading later local edits.
begin;
create table public.recipe_restore_receipts(
 user_id uuid not null references auth.users(id) on delete cascade,
 archive_id uuid not null,source_id uuid not null,
 recipe_id uuid not null unique references public.recipes(id) on delete cascade,
 primary key(user_id,archive_id,source_id)
);
alter table public.recipe_restore_receipts enable row level security;
create policy "own archive receipts" on public.recipe_restore_receipts for select to authenticated
 using (user_id=(select auth.uid()));
create policy "own restore receipts" on public.recipe_restore_receipts for insert to authenticated with check
 (user_id=(select auth.uid()) and exists(select 1 from public.recipes r where r.id=recipe_id and r.owner_id=(select auth.uid())));


-- Dishes are read through a private, uncached route. Keep the image out of
-- recipe queries and old revision snapshots. A replacement gets a new URL.
-- An empty step_id is the cover. Step photos follow a stable instruction ID
-- across reordering, without including image bytes in recipe or plan queries.
create table public.recipe_dishes (
 id uuid primary key default gen_random_uuid(),
 recipe_id uuid not null references public.recipes(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 step_id text not null default '' check (length(step_id)<=90),
 unique(recipe_id,step_id),
 dish text not null check (octet_length(dish)<=2350000 and dish like 'data:image/%')
);
alter table public.recipe_dishes enable row level security;
create policy "own dishes" on public.recipe_dishes for all to authenticated
 using(user_id=(select auth.uid())) with check
 (user_id=(select auth.uid()) and exists(select 1 from public.recipes r where r.id=recipe_id and r.owner_id=(select auth.uid())));

create function public.attach_recipe_dish(p_recipe uuid,p_jpeg text) returns text
language plpgsql security invoker set search_path=public as $$
declare uid uuid:=auth.uid(); photo uuid:=gen_random_uuid(); path text:='/api/recipes/photos/'||photo;
begin
 if uid is null or p_jpeg is null or octet_length(p_jpeg)>800000 or p_jpeg not like 'data:image/jpeg;base64,/9j/%' then
  raise exception 'Choose a resized JPEG';end if;
 perform 1 from recipes where id=p_recipe and owner_id=uid for update;
 if not found then raise exception 'Choose one of your own recipes'; end if;
 insert into recipe_dishes(id,recipe_id,user_id,dish) values(photo,p_recipe,uid,p_jpeg)
  on conflict(recipe_id,step_id) do update set id=excluded.id,dish=excluded.dish;
 update recipes set photo_url=path where id=p_recipe and owner_id=uid;
 return path;
end $$;
revoke all on function public.attach_recipe_dish(uuid,text) from public,anon;
grant execute on function public.attach_recipe_dish(uuid,text) to authenticated;

create function public.set_step_photo(p_recipe uuid,p_revision uuid,p_step text,p_jpeg text)
returns text language plpgsql security invoker set search_path=public as $$
declare uid uuid:=auth.uid(); photo uuid:=gen_random_uuid();
begin
 if uid is null or nullif(p_step,'') is null then raise exception 'Choose a saved step';end if;
 perform 1 from recipes r where r.id=p_recipe and r.owner_id=uid and r.revision=p_revision
   and exists(select 1 from jsonb_array_elements(r.steps_json) s where s->>'id'=p_step) for update;
 if not found then raise exception 'Reload the latest recipe and choose a saved step';end if;
 if p_jpeg is null then
  delete from recipe_dishes where recipe_id=p_recipe and user_id=uid and step_id=p_step;
  return null;
 end if;
 if octet_length(p_jpeg)>800000 or p_jpeg not like 'data:image/jpeg;base64,/9j/%' then
  raise exception 'Choose a resized JPEG';end if;
 insert into recipe_dishes(id,recipe_id,user_id,step_id,dish) values(photo,p_recipe,uid,p_step,p_jpeg)
   on conflict(recipe_id,step_id) do update set id=excluded.id,dish=excluded.dish;
 return '/api/recipes/photos/'||photo;
end $$;
revoke all on function public.set_step_photo(uuid,uuid,text,text) from public,anon;
grant execute on function public.set_step_photo(uuid,uuid,text,text) to authenticated;

create function public.detach_removed_step_photos() returns trigger
language plpgsql security invoker set search_path=public as $$
begin
 delete from recipe_dishes d where d.recipe_id=old.id and d.user_id=old.owner_id and d.step_id<>''
   and not exists(select 1 from jsonb_array_elements(new.steps_json) s where s->>'id'=d.step_id);
 return new;
end $$;
create trigger detach_removed_step_photos after update of steps_json on public.recipes for each row
 when (old.steps_json is distinct from new.steps_json)
 execute function public.detach_removed_step_photos();

create function public.detach_recipe_dish() returns trigger
language plpgsql security invoker set search_path=public as $$
begin
 delete from recipe_dishes where recipe_id=old.id and user_id=old.owner_id and step_id='' and '/api/recipes/photos/'||id=old.photo_url;
 return new;
end $$;
create trigger detach_recipe_dish after update of photo_url on public.recipes for each row
 when (old.photo_url like '/api/recipes/photos/%' and new.photo_url is distinct from old.photo_url)
 execute function public.detach_recipe_dish();

create function public.restore_recipe_copy(p_archive uuid,p_record jsonb) returns uuid
language plpgsql security invoker set search_path=public as $$
declare uid uuid:=auth.uid(); src uuid:=(p_record->>'source')::uuid; rid uuid;
begin
 if uid is null then raise exception 'Sign in to restore'; end if;
 perform 1 from profiles where id=uid for update;
 select recipe_id into rid from recipe_restore_receipts where user_id=uid and archive_id=p_archive and source_id=src;
 if found then return rid;end if;
 rid:=gen_random_uuid();
 insert into recipes(id,owner_id,origin,name,source_url,source_text,source_image_url,photo_url,ingredients_json,steps_json,flow_json,
  servings,yield_confirmed,time_min,prep_min,cook_min,kcal,protein,carbs,fat,nutrition_source,tags,tips_json,recipe_notes)
 values(rid,uid,p_record->>'origin',p_record->>'name',nullif(p_record->>'source_url',''),nullif(p_record->>'source_text',''),
  coalesce(p_record->>'source_image_url',p_record->>'image_url'),case when p_record->>'dish' is not null then '/api/recipes/photos/'||rid else p_record->>'image_url' end,
  p_record->'ingredients',p_record->'steps',nullif(p_record->'flow','null'::jsonb),(p_record->>'servings')::int,(p_record->>'yield_confirmed')::boolean,
  (p_record->>'time_min')::int,(p_record->>'prep_min')::int,(p_record->>'cook_min')::int,(p_record->>'kcal')::int,(p_record->>'protein')::int,
  (p_record->>'carbs')::int,(p_record->>'fat')::int,p_record->>'nutrition_source',
  array(select value from jsonb_array_elements_text(p_record->'tags') where value<>'auto-generated'),
  coalesce(p_record->'tips','[]'::jsonb),p_record->>'notes');
 if p_record->>'original_photo' is not null then
  insert into recipe_originals(recipe_id,user_id,photo_data) values(rid,uid,p_record->>'original_photo');
 end if;
 if (p_record->>'saved')::boolean then insert into saved_recipes(user_id,recipe_id) values(uid,rid); end if;
 if p_record->>'dish' is not null then
  insert into recipe_dishes(id,recipe_id,user_id,dish) values(rid,rid,uid,p_record->>'dish');
 end if;
 insert into recipe_dishes(recipe_id,user_id,step_id,dish)
 select rid,uid,p->>'step',p->>'photo' from jsonb_array_elements(p_record->'step_photos') p
 where exists(select 1 from jsonb_array_elements(p_record->'steps') s where s->>'id'=p->>'step');
 insert into recipe_restore_receipts(user_id,archive_id,source_id,recipe_id) values(uid,p_archive,src,rid);
 return rid;
end $$;
revoke all on function public.restore_recipe_copy(uuid,jsonb) from public,anon;
grant execute on function public.restore_recipe_copy(uuid,jsonb) to authenticated;

create function public.recipe_archive_index(p_after uuid default null)
returns table(id uuid,name text,revision uuid,has_notes boolean)
language sql stable security invoker set search_path=public as $$
  select r.id,r.name,r.revision,(r.recipe_notes is not null)
  from recipes r where (r.owner_id=auth.uid() or (
    r.owner_id is null and exists(select 1 from saved_recipes s where s.user_id=auth.uid() and s.recipe_id=r.id)
  )) and (p_after is null or r.id>p_after) order by r.id limit 150
$$;
revoke all on function public.recipe_archive_index(uuid) from public,anon;
grant execute on function public.recipe_archive_index(uuid) to authenticated;
commit;
