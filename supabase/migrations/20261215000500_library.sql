-- Filter the complete RLS-visible library before pagination. Only card fields
-- leave the database; ingredients stay here for the pantry availability filter.
create or replace function public.search_recipe_library(
  p_query text default '', p_tab text default 'all', p_filters text[] default '{}',
  p_meals text[] default '{}', p_sources text[] default '{}', p_sort text default 'newest',
  p_page integer default 1, p_page_size integer default 24, p_ingredient text default ''
) returns jsonb language sql stable security invoker set search_path = public as $$
  with inventory as materialized (
    select coalesce(jsonb_object_agg(key,total),'{}'::jsonb) amounts, coalesce(array_agg(distinct item),'{}'::text[]) names from (
      select (pi.food_unit).bucket key,(pi.food_unit).item item,sum(pi.qty*(pi.food_unit).factor) total
       from pantry_items pi where pi.user_id=(select auth.uid()) and pi.qty>0 and (pi.expires_at is null or pi.expires_at>=now())
       and (p_filters && array['pantry-ready','pantry-any']) group by 1,2
    ) i
  ), filtered as materialized (
    select r.id, r.name, r.photo_url, case when (select nutrition_tracking from profiles where id=(select auth.uid())) then r.kcal end kcal,
      r.time_min, r.origin, r.nutrition_source, r.tags,
      r.created_at, (s.recipe_id is not null) as saved, coalesce(rr.rating, 0) as rating
    from public.recipes r
    left join public.saved_recipes s on s.recipe_id = r.id and s.user_id = auth.uid()
    left join public.recipe_ratings rr on rr.recipe_id = r.id and rr.user_id = auth.uid()
    where auth.uid() is not null
      and (r.owner_id is null or r.owner_id = auth.uid())
      and (p_tab <> 'saved' or s.recipe_id is not null)
      and (p_tab <> 'rated' or rr.recipe_id is not null)
      and (coalesce(trim(p_query), '') = '' or strpos(lower(r.name || ' ' || coalesce(array_to_string(r.tags, ' '), '')), lower(left(trim(p_query), 200))) > 0)
      and (coalesce(trim(p_ingredient), '') = '' or exists (select 1 from jsonb_array_elements(r.ingredients_json) ing where strpos(lower(ing->>'name'), lower(left(trim(p_ingredient), 200))) > 0))
      and (coalesce(cardinality(p_meals), 0) = 0 or r.tags && p_meals)
      and (coalesce(cardinality(p_sources), 0) = 0 or
        r.origin = any(p_sources))
      and (not ('under-30min' = any(p_filters)) or r.time_min <= 30)
      and (not ('high-protein' = any(p_filters)) or r.protein >= 25)
      and (not ('vegetarian' = any(p_filters)) or exists (select 1 from unnest(r.tags) tag where tag ~* 'vegetarian|vegan'))
      and (not ('tried'=any(p_filters)) or exists(select 1 from cooking_batches b where b.user_id=auth.uid() and b.recipe_id=r.id))
      and (not ('untried'=any(p_filters)) or not exists(select 1 from cooking_batches b where b.user_id=auth.uid() and b.recipe_id=r.id))
      and (not ('pantry-any'=any(p_filters)) or (r.food_demand->'names') ?| (select names from inventory))
      and (not ('pantry-ready'=any(p_filters)) or (
        (r.food_demand->'lines')<>'{}'::jsonb and not exists (
          select 1 from jsonb_each_text(r.food_demand->'lines') need
          where need.value::numeric<=0 or need.value::numeric > coalesce(((select amounts from inventory)->>need.key)::numeric,0)+0.0000001)))
  ), paging as (
    select count(*)::int as total, greatest(1, least(coalesce(p_page_size, 24), 48)) as size from filtered
  ), bounds as (
    select *, greatest(1, least(greatest(coalesce(p_page, 1), 1), ceil(total::numeric / size)::int)) as page from paging
  ), results as (
    select * from filtered
    order by case when p_sort = 'rating' then rating end desc nulls last,
      case when p_sort = 'name' then lower(name) end asc nulls last,
      created_at desc, id
    limit (select size from bounds)
    offset (select (page - 1) * size from bounds)
  )
  select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(results) - 'created_at') from results), '[]'::jsonb),
    'total', total, 'page', page, 'pageSize', size) from bounds;
$$;
revoke all on function public.search_recipe_library(text,text,text[],text[],text[],text,integer,integer,text) from public, anon;
grant execute on function public.search_recipe_library(text,text,text[],text[],text[],text,integer,integer,text) to authenticated;
