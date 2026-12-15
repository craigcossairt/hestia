-- Shortlist only. The application evaluates exclusions, quantities,
-- preferences, use-soon dates and the recorded last cook on the server.
begin;
create function public.dinner_candidates(p_use text[] default '{}')
returns table(id uuid,name text,time_min integer,ingredients_json jsonb,steps_json jsonb,
  saved boolean,rating integer,cooks integer,again boolean)
language sql stable security invoker set search_path=public as $$
 with history as (
  select b.recipe_id,count(*)::int cooks,(array_agg(b.make_again order by b.cooked_at desc)
    filter(where b.make_again is not null))[1] again
  from cooking_batches b where user_id=(select auth.uid()) group by b.recipe_id
 ), choice as (
  select r.id,r.name,r.time_min,r.ingredients_json,r.steps_json,s.recipe_id is not null saved,
   coalesce(rr.rating,0)::int rating,coalesce(h.cooks,0) cooks,h.again,r.created_at,
   case when cardinality(p_use)>0 then (select count(*) from unnest(p_use) n where (r.food_demand->'names') ? n) else 0 end matches
  from recipes r left join history h on h.recipe_id=r.id
   left join recipe_ratings rr on rr.user_id=(select auth.uid()) and rr.recipe_id=r.id
   left join saved_recipes s on s.user_id=(select auth.uid()) and s.recipe_id=r.id
  where (select auth.uid()) is not null and (r.owner_id=(select auth.uid()) or r.owner_id is null)
   and jsonb_array_length(r.ingredients_json)>0 and jsonb_array_length(r.steps_json)>0
   and ('dinner'=any(r.tags) or not(coalesce(r.tags,'{}')&&array['breakfast','dessert','beverage','snack']))
   and h.again is distinct from false
   and coalesce(rr.rating,5)>2
 )
 select id,name,time_min,ingredients_json,steps_json,saved,rating,cooks,again from choice
 order by matches desc,again desc nulls last,cooks desc,rating desc,saved desc,created_at desc,id limit 48
$$;
revoke all on function public.dinner_candidates(text[]) from public,anon;
grant execute on function public.dinner_candidates(text[]) to authenticated;
commit;
