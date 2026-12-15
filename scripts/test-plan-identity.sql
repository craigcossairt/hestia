begin;
insert into auth.users(id,email) values ('15100000-0000-4000-8000-000000000001','dinner@example.test');
select set_config('request.jwt.claim.sub','15100000-0000-4000-8000-000000000001',true);
set local role authenticated;
do $$
declare original uuid; second_recipe uuid; data jsonb; m jsonb; outcome jsonb; b uuid; failed boolean:=false;
begin
 data:='{"name":"Curry","ingredients":[{"name":"rice","qty":1,"unit":"cup"}],"steps":[{"text":"Cook rice"}],"servings":4,"kcal":200,"protein":10,"carbs":23,"fat":6,"time_min":20,"tags":["dinner"]}';
 m:=jsonb_build_object('date',current_date,'slot','dinner','recipe',data);
 perform save_household_plan(jsonb_build_object('meals',jsonb_build_array(m)));
 select recipe_id into strict original from meal_plan_entries;
 if not exists(select 1 from dinner_candidates(array['rice']) where id=original and cooks=0) then raise exception 'Missing candidate'; end if;
 outcome:=save_household_plan(jsonb_build_object('meals',jsonb_build_array(m,
   jsonb_build_object('date',current_date+1,'slot','lunch','is_leftover_of_index',0))));
 if outcome->>'skipped'<>'2' or (select count(*) from meal_plan_entries)<>1 then raise exception 'Skipped slot captured later lunch'; end if;
 update recipes set ingredients_json='[{"name":"peanuts","qty":1,"unit":"cup"}]' where id=original;
 m:=m||jsonb_build_object('date',current_date+2);
 perform save_household_plan(jsonb_build_object('meals',jsonb_build_array(m)));
 select recipe_id into strict second_recipe from meal_plan_entries where date=current_date+2;
 if second_recipe=original or not exists(select 1 from recipes where id=second_recipe and origin='ai'
    and ingredients_json #>> '{0,name}'='rice' and yield_confirmed and nutrition_source='estimated') then
    raise exception 'Old recipe substituted for the reviewed ingredients';end if;
 m:=m||jsonb_build_object('date',current_date+3);
 perform save_household_plan(jsonb_build_object('meals',jsonb_build_array(m,
   jsonb_build_object('date',current_date+4,'slot','lunch','is_leftover_of_index',0))));
 if (select count(*) from recipes where owner_id=auth.uid())<>2 or
  not exists(select 1 from meal_plan_entries a join meal_plan_entries l on a.id=l.is_leftover_of where
    a.recipe_id=second_recipe and l.recipe_id=a.recipe_id and a.date=current_date+3 and l.date=current_date+4) then
  raise exception 'Exact duplicate was not reused or lunch lost its source';end if;
 begin
  perform save_household_plan(jsonb_build_object('meals',jsonb_build_array(m),'remove_ids',
    jsonb_build_array((select id from meal_plan_entries where date=current_date))));
 exception when others then failed:=true;end;
 if not failed or not exists(select 1 from meal_plan_entries where recipe_id=original) then raise exception 'Partial refinement'; end if;
 b:=(complete_household_cooking(jsonb_build_object('recipeId',original,'requestId',gen_random_uuid(),
  'servings',4,'makeAgain',false))->>'batchId')::uuid;
 if b is null or exists(select 1 from dinner_candidates() where id=original) then raise exception 'Make again ignored';end if;
end $$;
rollback;
