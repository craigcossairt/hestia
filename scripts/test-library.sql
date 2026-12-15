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

insert into recipes(owner_id,name,ingredients_json,tags,origin) values
 (auth.uid(),'Cereal','[{"name":"milk","qty":2,"unit":"cups"}]',array['breakfast'],'seed'),
 (auth.uid(),'Pudding','[{"name":"milk","qty":6,"unit":"tbsp"},{"name":"milk","qty":0.25,"unit":"cup"}]',array['breakfast'],'family'),
 (auth.uid(),'Beans','[{"name":"beans","qty":1,"unit":"can","package_size":"14 oz"}]',array['dinner'],'photo'),
 (auth.uid(),'Beans unknown','[{"name":"beans","qty":1,"unit":"can"}]',array['dinner'],'paste'),
 (auth.uid(),'Chai','[{"name":"milk","qty":8,"unit":"tablespoons"},{"name":"cinnamon","qty":1,"unit":"tsp","optional":true}]',array['breakfast'],'ai');
insert into saved_recipes(user_id,recipe_id) select auth.uid(),id from recipes where name='Cereal';
insert into pantry_items(user_id,name,qty,unit,package_size) values
 (auth.uid(),'milk',.5,'cup',null),(auth.uid(),'beans',1,'jar','14 oz'),(auth.uid(),'beans',1,'can','28 oz');
do $$
declare result jsonb;
begin
 result:=search_recipe_library(p_filters=>array['pantry-ready']);
 if (result->>'total')::int<>1 or result#>>'{items,0,name}'<>'Chai' then raise exception 'False positive stock or optional item %',result;end if;
 result:=search_recipe_library(p_filters=>array['pantry-any']);
 if (result->>'total')::int<>5 then raise exception 'Discovery should find even short ingredients %',result;end if;
 if search_recipe_library(p_sources=>array['seed'],p_tab=>'saved')->>'total'<>'1' then raise exception 'Starter source depends on ownership or bookmark';end if;
 if search_recipe_library(p_sources=>array['photo','paste','family'])->>'total'<>'3' then raise exception 'Lost import source';end if;
 insert into pantry_items(user_id,name,qty,unit,package_size) values(auth.uid(),'beans',1,'cans','14oz');
 if search_recipe_library(p_filters=>array['pantry-ready'])->>'total'<>'2' then raise exception 'Wrong pack comparison';end if;
 update recipes set ingredients_json='[{"name":"milk","qty":2,"unit":"g"}]' where name='Chai';
 if search_recipe_library(p_filters=>array['pantry-ready'])->>'total'<>'1' then raise exception 'Measurement changes not reflected';end if;
end $$;
rollback;
