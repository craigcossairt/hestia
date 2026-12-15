-- Disposable PostgreSQL regression. Identical dishes on different days,
-- re-opening an old revision and trying to save after a plan change.
begin;
insert into auth.users(id,email) values ('12100000-0000-4000-8000-000000000001','cook@example.test');
select set_config('request.jwt.claim.sub','12100000-0000-4000-8000-000000000001',true);
set local role authenticated;
update profiles set auto_decrement_pantry=true,timezone='UTC',family_json='[{"name":"Second","id":"two"}]';
do $$
declare rid uuid; day1 uuid; day2 uuid; lunch uuid; original uuid; req uuid:=gen_random_uuid(); saved jsonb; payload jsonb;
 failed boolean:=false; slot_record record; meal uuid; result jsonb;
begin
 insert into recipes(owner_id,name,servings,ingredients_json,steps_json,yield_confirmed)
 values(auth.uid(),'Stir-fry',1,'[{"name":"soy sauce","qty":2,"unit":"tbsp"},{"name":"sesame","unit":"tsp","qty":1,"optional":true}]',
 '[{"text":"Season"}]',true) returning id,revision into rid,original;
 insert into pantry_items(user_id,name,qty,unit) values(auth.uid(),'soy sauce',10,'tbsp'),(auth.uid(),'sesame',4,'tsp');
 insert into meal_plan_entries(user_id,recipe_id,date,slot) values(auth.uid(),rid,current_date,'dinner') returning id into day1;
 insert into meal_plan_entries(user_id,recipe_id,date,slot) values(auth.uid(),rid,current_date+3,'lunch') returning id into day2;
 if (select count(*) from recipe_cooking_slots(rid))<>2 then raise exception 'Matching slots lost'; end if;
 perform size_planned_batch(day1,rid,current_date,'dinner',2,1,'Robin');
 if not exists(select 1 from shopping_meals(current_date) where id=day1 and batch=2) then raise exception 'Lost resized dinner on trip';end if;
 payload:=jsonb_build_object('recipeId',rid,'recipeRevision',original,'planEntryId',day1,'plannedBatch',2,
   'slot','dinner','planDate',current_date,'requestId',req,'servings',2,'eaters','[]'::jsonb,'loggedAt',now(),
   'leftover',jsonb_build_object('date',current_date+1,'slot','lunch','portions',1),'note','Try less ginger','makeAgain',true);
 result:=move_plan_entry(day1,current_date,'breakfast');
 begin perform complete_household_cooking(payload); exception when others then failed:=true; end;
 if not failed or exists(select 1 from cooking_batches) then raise exception 'Saved to a moved slot'; end if;
 perform undo_plan_move((result->>'undo_token')::uuid);
 update recipes set ingredients_json=jsonb_set(ingredients_json,'{0,qty}','5') where id=rid;
 if not exists(select 1 from recipe_versions where recipe_id=rid and revision=original and snapshot#>>'{steps_json,0,id}' is not null) then raise exception 'Lost original recipe version'; end if;
 saved:=complete_household_cooking(payload);
 perform complete_household_cooking(payload);
 if (select count(*) from cooking_batches)<>1 or (select qty from pantry_items where name='soy sauce')<>6 or
   (select qty from pantry_items where name='sesame')<>4 then raise exception 'Wrong revision, optional item, or repeat deduction'; end if;
 if not exists(select 1 from cooking_batches where plan_entry_id=day1 and recipe_revision=original and make_again and cook_label='Robin') then raise exception 'Batch history lost'; end if;
 select * into slot_record from recipe_cooking_slots(rid,day1) where id=day1;
 if slot_record.remaining<>2 then raise exception 'Already cooked batch was offered again'; end if;
 select id into strict lunch from meal_plan_entries where is_leftover_of=day1;
 meal:=log_household_meal(jsonb_build_object('plan_entry_id',lunch,'logged_at',now()+interval '1 day','portions',0.5));
 if (select remaining_portions from cooking_batches where plan_entry_id=day1)<>1.5 or (select qty from pantry_items where name='soy sauce')<>6 then raise exception 'Bad leftover debit'; end if;
 if exists(select 1 from shopping_meals(current_date) where id in(day1,lunch))
  or not exists(select 1 from shopping_meals(current_date) where id=day2)
  then raise exception 'Cooked dinner, leftover or other scheduled meal miscounted in Shop';end if;
 perform remove_household_meal(meal);
 perform resize_upcoming_meals('added');
 perform resize_upcoming_meals('added');
 if (select batch_servings from meal_plan_entries where id=day2)<>2 or (select servings from recipes where id=rid)<>1 or
   (select batch_servings from meal_plan_entries where id=lunch) is not null then raise exception 'Repeat rescale mutated the wrong thing'; end if;
 update meal_plan_entries set status='skipped' where id=day2;
 failed:=false;
 begin perform complete_household_cooking(jsonb_build_object('recipeId',rid,'planEntryId',day2,'slot','lunch','loggedAt',now()+interval '3 days','requestId',gen_random_uuid(),'servings',2)); exception when others then failed:=true; end;
 if not failed then raise exception 'Cooked a skipped meal'; end if;
 -- A smaller-than-expected yield still used all ingredients set out.
 update recipes set kcal=300 where id=rid;
 insert into pantry_items(user_id,name,qty,unit) values(auth.uid(),'soy sauce',40,'tbsp');
 saved:=complete_household_cooking(jsonb_build_object('recipeId',rid,'servings',3,'ingredientPortions',4,
   'eaters',jsonb_build_array(jsonb_build_object('portions',1)),'requestId',gen_random_uuid()));
 if (select sum(qty) from pantry_items where name='soy sauce')<>26 then raise exception 'Yield changed ingredients used';end if;
 if (select kcal from meal_logs where batch_id=(saved->>'batchId')::uuid)<>400 then raise exception 'Yield ignored in nutrition';end if;
end $$;
do $$
declare rid uuid:=gen_random_uuid(); value jsonb:='{"name":"Family card","origin":"family","servings":2,"source_text":"Grandma’s original","ingredients":[{"name":"salt","amount_kind":"to taste","qty":0,"unit":"each"}],"steps":[{"text":"Season"}],"original_photo":"data:image/jpeg;base64,/9j/","nutrition_source":"unknown"}';
begin
 insert into recipe_drafts(id,title,user_id,payload) values(rid,'Family card',auth.uid(),value);
 perform save_recipe_capture(rid,value);
 perform save_recipe_capture(rid,value);
 if not exists (select 1 from recipes where id=rid and kcal is null and time_min is null and origin='family'
   and servings=2 and yield_confirmed and ingredients_json#>>'{0,id}' is not null and source_text='Grandma’s original' and photo_url is null)
  or exists (select 1 from recipe_drafts where id=rid) or not exists(select 1 from recipe_originals where recipe_id=rid)
  or (select count(*) from saved_recipes where recipe_id=rid)<>1 then raise exception 'Bad draft promotion'; end if;
 insert into recipe_drafts(title,user_id,payload) values('Remember to finish',auth.uid(),value);
 perform set_config('request.jwt.claim.sub','12100000-0000-4000-8000-000000000002',true);
 if exists(select 1 from recipe_originals) or exists(select 1 from recipe_drafts) then raise exception 'Cross-account draft or scan';end if;
end $$;

-- A fresh account restores a recipe, scan, photo and notes. Replaying this
-- file must not duplicate it or overwrite later changes.
reset role;
insert into auth.users(id,email) values('12100000-0000-4000-8000-000000000003','restore@example.test');
set local role authenticated;
select set_config('request.jwt.claim.sub','12100000-0000-4000-8000-000000000003',true);
do $$
declare src uuid:=gen_random_uuid(); archive uuid:=gen_random_uuid(); rid uuid; r jsonb; path text; version uuid;
begin
 r:=jsonb_build_object('source',src,'origin','family','name','Lemon dressing','servings',2,
  'yield_confirmed',true,'saved',true,'tags','[]'::jsonb,'source_text','In her own words',
  'ingredients','[{"id":"a","qty":1,"unit":"each","name":"Lemon"}]'::jsonb,'steps','[{"id":"s","text":"Juice lemon."}]'::jsonb,
  'step_photos','[{"step":"s","photo":"data:image/jpeg;base64,/9j/"}]'::jsonb,
  'original_photo','data:image/jpeg;base64,/9j/','dish','data:image/jpeg;base64,/9j/','notes','Try lime');
 rid:=restore_recipe_copy(archive,r);
 if src=rid or not exists(select 1 from recipe_archive_index() where id=rid and has_notes) or
   not exists(select 1 from recipe_originals where recipe_id=rid) or not exists(select 1 from saved_recipes where recipe_id=rid)
   or not exists(select 1 from recipes where id=rid and photo_url='/api/recipes/photos/'||rid and source_text='In her own words'
   and recipe_notes='Try lime' and owner_id=auth.uid() and ingredients_json#>>'{0,id}'='a') then raise exception 'Incomplete archive restore'; end if;
 if not exists(select 1 from recipe_dishes where recipe_id=rid and id=rid and dish=r->>'dish') then raise exception 'Missing dish';end if;
 select revision into version from recipes where id=rid;
 if not exists(select 1 from recipe_dishes where recipe_id=rid and step_id='s') then raise exception 'Missing step photo';end if;
 path:=set_step_photo(rid,version,'s','data:image/jpeg;base64,/9j/Aw==');
 if not exists(select 1 from recipe_dishes where recipe_id=rid and step_id='s' and '/api/recipes/photos/'||id=path)
  or (select count(*) from recipe_dishes where recipe_id=rid)<>2 then raise exception 'Step photo should coexist with cover';end if;
 begin
   perform set_step_photo(rid,gen_random_uuid(),'s',null);
   raise exception 'Stale step change';
 exception when raise_exception then if sqlerrm <> 'Reload the latest recipe and choose a saved step' then raise;end if;end;
 path:=attach_recipe_dish(rid,'data:image/jpeg;base64,/9j/AQ==');
 if not exists(select 1 from recipes where id=rid and revision=version and photo_url=path)
  or not exists(select 1 from recipe_dishes where recipe_id=rid and '/api/recipes/photos/'||id=path and dish like '%AQ==')
  or exists(select 1 from recipe_dishes where id=rid) then raise exception 'Private photo replacement';end if;
 update recipes set name='Lime dressing' where id=rid;
 if restore_recipe_copy(archive,r)<>rid or (select name from recipes where id=rid)<>'Lime dressing'
 or (select count(*) from recipe_restore_receipts)<>1 then raise exception 'Bad archive replay';end if;
 perform set_config('request.jwt.claim.sub','12100000-0000-4000-8000-000000000001',true);
 if exists(select 1 from recipe_restore_receipts where recipe_id=rid) or exists(select 1 from recipe_dishes where recipe_id=rid)
  then raise exception 'Cross-user archive access';end if;
 begin
  perform attach_recipe_dish(rid,'data:image/jpeg;base64,/9j/');
  raise exception 'Cross-user replacement';
 exception when raise_exception then if sqlerrm <> 'Choose one of your own recipes' then raise; end if; end;
 perform set_config('request.jwt.claim.sub','12100000-0000-4000-8000-000000000003',true);
 update recipes set photo_url=null where id=rid;
 if not exists(select 1 from recipe_dishes where recipe_id=rid and step_id='s') then raise exception 'Cover removal deleted step image';end if;
 update recipes set steps_json='[{"id":"new","text":"Use a juicer."}]'::jsonb where id=rid;
 if exists(select 1 from recipe_dishes where recipe_id=rid) or not exists(select 1 from recipe_originals where recipe_id=rid)
  then raise exception 'Dish removal changed source scan or failed';end if;
end $$;
rollback;
