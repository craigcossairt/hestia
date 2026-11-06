-- Validate complete-library discovery and spend aggregation with real RLS.
begin;
insert into auth.users(id,email) values
 ('11000000-0000-4000-8000-000000000001','library-one@example.test'),
 ('11000000-0000-4000-8000-000000000002','library-two@example.test');
insert into recipes(owner_id,name,ingredients_json,tags,created_at)
 select '11000000-0000-4000-8000-000000000001', 'Recipe ' || n,
 '[{"name":"spinach","qty":1,"unit":"cup"}]'::jsonb, array['dinner','vegetarian'], now() - n * interval '1 day'
 from generate_series(1,80) n;
insert into recipes(owner_id,name,ingredients_json) values
 ('11000000-0000-4000-8000-000000000002','Other household private recipe','[]');
insert into grocery_purchases(user_id,amount_cents,purchased_at)
 select '11000000-0000-4000-8000-000000000001',100,now()-interval '1 day' from generate_series(1,9);
insert into grocery_purchases(user_id,amount_cents,purchased_at)
 values('11000000-0000-4000-8000-000000000002',10000,now()-interval '1 day');
set local role authenticated;
select set_config('request.jwt.claim.sub','11000000-0000-4000-8000-000000000001',true);
do $$
declare result jsonb;
begin
 result := search_recipe_library(p_query => 'Recipe 80');
 if (result->>'total')::int <> 1 then raise exception 'old recipe not searchable'; end if;
 result := search_recipe_library(p_page => 4);
 if (result->>'total')::int <> 80 or jsonb_array_length(result->'items') <> 8 then raise exception 'pagination or RLS failed'; end if;
 result := search_recipe_library(p_ingredient => 'spinach');
 if (result->>'total')::int <> 80 then raise exception 'ingredient filter failed'; end if;
 result := search_recipe_library(p_query => 'Other household');
 if (result->>'total')::int <> 0 then raise exception 'private recipe exposed'; end if;
 if grocery_spend_total(now()-interval '7 days') <> 900 then raise exception 'spend lost ninth purchase or crossed household'; end if;
 if (select count(*) from profiles) <> 1 then raise exception 'profile RLS failed'; end if;
end $$;
rollback;
