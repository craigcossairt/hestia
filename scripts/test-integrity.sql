-- Disposable local Postgres only. This rolls back every fixture and assertion.
begin;
insert into auth.users(id,email) values
 ('10000000-0000-4000-8000-000000000001','integrity-one@example.test'),
 ('10000000-0000-4000-8000-000000000002','integrity-two@example.test');
update profiles set timezone='America/Denver',auto_decrement_pantry=true,family_json='[]'::jsonb where id='10000000-0000-4000-8000-000000000001';
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
insert into recipes(id,owner_id,name,ingredients_json,steps_json,servings,kcal,protein,carbs,fat,tags)
 values('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Integrity oats','[{"name":"milk","qty":2,"unit":"cup"}]','[{"text":"Heat"}]',4,300,20,30,10,'{}');
insert into pantry_items(user_id,name,qty,unit) values('10000000-0000-4000-8000-000000000001','milk',8,'cup');
insert into meal_plan_entries(id,user_id,date,slot,recipe_id,status) values
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','2026-11-05','dinner','20000000-0000-4000-8000-000000000001','planned'),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','2026-11-06','lunch','20000000-0000-4000-8000-000000000001','planned');
update meal_plan_entries set is_leftover_of='30000000-0000-4000-8000-000000000001' where id='30000000-0000-4000-8000-000000000002';

set local role authenticated;
do $$
declare result jsonb; again jsonb; meal uuid; failed boolean:=false; n int; remain numeric;
begin
 result:=complete_household_cooking('{"recipeId":"20000000-0000-4000-8000-000000000001","planEntryId":"30000000-0000-4000-8000-000000000001","servings":4,"requestId":"40000000-0000-4000-8000-000000000001","loggedAt":"2026-11-06T01:00:00Z","slot":"dinner","eaters":[{"familyMemberId":null,"portions":1}]}');
 again:=complete_household_cooking('{"recipeId":"20000000-0000-4000-8000-000000000001","planEntryId":"30000000-0000-4000-8000-000000000001","servings":4,"requestId":"40000000-0000-4000-8000-000000000001"}');
 if result->>'batchId'<>again->>'batchId' then raise exception 'Cooking retry created a second batch'; end if;
 if (select qty from pantry_items where name='milk' and user_id=auth.uid())<>6 then raise exception 'Cooking consumed inventory more than once'; end if;
 if (select count(*) from meal_logs where user_id=auth.uid())<>1 then raise exception 'Cooking retry duplicated logs'; end if;
 meal:=log_household_meal('{"plan_entry_id":"30000000-0000-4000-8000-000000000002","logged_at":"2026-11-06T19:00:00Z"}');
 perform log_household_meal('{"plan_entry_id":"30000000-0000-4000-8000-000000000002","logged_at":"2026-11-06T19:00:00Z"}');
 select remaining_portions into remain from cooking_batches where id=(result->>'batchId')::uuid;
 if remain<>2 then raise exception 'Leftovers or retry consumed incorrect portions: %',remain; end if;
 if (select qty from pantry_items where name='milk' and user_id=auth.uid())<>6 then raise exception 'Eating leftovers consumed raw ingredients'; end if;
 perform remove_household_meal(meal);
 if (select remaining_portions from cooking_batches where id=(result->>'batchId')::uuid)<>3 then raise exception 'Removing a log did not restore portions'; end if;
 if (select status from meal_plan_entries where id='30000000-0000-4000-8000-000000000002')<>'planned' then raise exception 'Removing log did not restore plan'; end if;
 -- A failure after creating the batch and consuming inventory must roll back.
 begin
  perform complete_household_cooking('{"recipeId":"20000000-0000-4000-8000-000000000001","servings":4,"requestId":"40000000-0000-4000-8000-000000000002","leftover":{"date":"2026-11-07","slot":"lunch","portions":1}}');
 exception when others then failed:=true; end;
 if not failed then raise exception 'Invalid leftover schedule unexpectedly succeeded'; end if;
 if (select qty from pantry_items where name='milk' and user_id=auth.uid())<>6 then raise exception 'Failed cooking transaction changed pantry'; end if;
 if (select count(*) from cooking_batches where user_id=auth.uid())<>1 then raise exception 'Failed cooking left a batch'; end if;
 -- Unknown nutrition remains NULL and retries are safe.
 perform log_household_meal('{"custom_name":"Unknown lunch","kcal":null,"protein":null,"carbs":null,"fat":null,"request_id":"40000000-0000-4000-8000-000000000003"}');
 perform log_household_meal('{"custom_name":"Unknown lunch","kcal":null,"protein":null,"carbs":null,"fat":null,"request_id":"40000000-0000-4000-8000-000000000003"}');
 if (select count(*) from meal_logs where request_id='40000000-0000-4000-8000-000000000003')<>1 then raise exception 'Custom meal retry duplicated log'; end if;
 if exists(select 1 from meal_logs where request_id='40000000-0000-4000-8000-000000000003' and kcal is not null) then raise exception 'Unknown macros became zero'; end if;
 -- Parameter spoofing never charges the other user.
 n:=increment_daily_ai_usage('10000000-0000-4000-8000-000000000002');
 if not exists(select 1 from daily_ai_usage where user_id=auth.uid() and count=1) then raise exception 'Quota did not charge authenticated caller'; end if;
 if exists(select 1 from daily_ai_usage where user_id='10000000-0000-4000-8000-000000000002') then raise exception 'Quota accepted another user identity'; end if;
end $$;

do $$
declare result jsonb; replay jsonb; failed boolean:=false; before_count int; payload jsonb;
begin
 payload:='{"request_id":"50000000-0000-4000-8000-000000000001","week_start":"2026-11-02","meals":[{"date":"2026-11-07","slot":"dinner","recipe":{"name":"Transactional soup","ingredients":[{"name":"water","qty":1,"unit":"cup"}],"steps":[{"text":"Cook"}],"servings":2,"kcal":200,"protein":10,"carbs":20,"fat":8,"time_min":10,"tags":["dinner"]}}]}';
 result:=save_household_plan(payload); replay:=save_household_plan(payload);
 if result<>replay then raise exception 'Plan save replay result changed'; end if;
 if (select count(*) from meal_plan_entries where user_id=auth.uid() and date='2026-11-07' and slot='dinner')<>1 then raise exception 'Plan retry duplicated entry'; end if;
 select count(*) into before_count from meal_plan_entries where user_id=auth.uid();
 begin
  perform save_household_plan(jsonb_build_object('remove_ids',jsonb_build_array('30000000-0000-4000-8000-000000000002'),'meals','[{"date":"2026-11-07","slot":"INVALID","recipe":{"name":"Invalid","ingredients":[],"steps":[],"servings":1,"kcal":100,"protein":1,"carbs":1,"fat":1,"time_min":1,"tags":[]}}]'::jsonb));
 exception when others then failed:=true; end;
 if not failed then raise exception 'Invalid plan unexpectedly succeeded'; end if;
 if (select count(*) from meal_plan_entries where user_id=auth.uid())<>before_count then raise exception 'Failed plan save partially deleted old meals'; end if;
 if not exists(select 1 from meal_plan_entries where id='30000000-0000-4000-8000-000000000002') then raise exception 'Failed save lost previous entry'; end if;
end $$;

-- Plan moves and undo preserve row IDs and reject unsafe subsequent edits.
insert into meal_plan_entries(id,user_id,date,slot,recipe_id) values
 ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','2026-11-10','dinner','20000000-0000-4000-8000-000000000001'),
 ('30000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','2026-11-11','dinner','20000000-0000-4000-8000-000000000001');
do $$
declare result jsonb;
begin
 result:=move_plan_entry('30000000-0000-4000-8000-000000000003','2026-11-11','dinner');
 if (select date from meal_plan_entries where id='30000000-0000-4000-8000-000000000003')<>date '2026-11-11' then raise exception 'Move failed'; end if;
 if (select date from meal_plan_entries where id='30000000-0000-4000-8000-000000000004')<>date '2026-11-10' then raise exception 'Swap failed'; end if;
 perform undo_plan_move((result->>'undo_token')::uuid);
 if (select date from meal_plan_entries where id='30000000-0000-4000-8000-000000000003')<>date '2026-11-10' then raise exception 'Undo move failed'; end if;
 result:=remove_plan_entry('30000000-0000-4000-8000-000000000003');
 perform restore_plan_entry((result->>'undo_token')::uuid);
 if not exists(select 1 from meal_plan_entries where id='30000000-0000-4000-8000-000000000003') then raise exception 'Undo remove lost original identity'; end if;
end $$;

-- Completing cooking for family members must leave the owner's meal available
-- to log, and must honor the existing inventory-decrement opt-out.
update profiles set auto_decrement_pantry=false,family_json='[{"id":"member-one","name":"Family member"}]' where id=auth.uid();
do $$
declare result jsonb; stock_before numeric; meal uuid;
begin
 select qty into stock_before from pantry_items where user_id=auth.uid() and name='milk';
 result:=complete_household_cooking('{"recipeId":"20000000-0000-4000-8000-000000000001","planEntryId":"30000000-0000-4000-8000-000000000003","servings":4,"requestId":"40000000-0000-4000-8000-000000000007","loggedAt":"2026-11-10T19:00:00Z","slot":"dinner","eaters":[{"familyMemberId":"member-one","portions":1}]}');
 if (select status from meal_plan_entries where id='30000000-0000-4000-8000-000000000003')<>'planned' then raise exception 'Family-only meal marked owner as eaten'; end if;
 if exists(select 1 from meal_logs where batch_id=(result->>'batchId')::uuid and family_member_id is null) then raise exception 'Family-only completion inserted an owner log'; end if;
 if (select qty from pantry_items where user_id=auth.uid() and name='milk')<>stock_before then raise exception 'Cooking ignored inventory opt-out'; end if;
 if (result->>'inventoryUpdated')::boolean then raise exception 'Opted-out completion reported inventory update'; end if;
 if (result->>'remainingPortions')::numeric<>3 then raise exception 'Family portions were not recorded'; end if;
 meal:=log_household_meal('{"plan_entry_id":"30000000-0000-4000-8000-000000000003","logged_at":"2026-11-10T19:00:00Z"}');
 if (select status from meal_plan_entries where id='30000000-0000-4000-8000-000000000003')<>'logged' then raise exception 'Owner could not log family-only cooked meal'; end if;
 if (select remaining_portions from cooking_batches where id=(result->>'batchId')::uuid)<>2 then raise exception 'Owner serving was not consumed'; end if;
 if (select qty from pantry_items where user_id=auth.uid() and name='milk')<>stock_before then raise exception 'Mark eaten consumed raw stock'; end if;
end $$;
update profiles set auto_decrement_pantry=true where id=auth.uid();

-- Linked leftover rows survive rejected mutations, including failure rollback.
insert into meal_plan_entries(id,user_id,date,slot,recipe_id) values
 ('30000000-0000-4000-8000-000000000010',auth.uid(),'2026-11-20','dinner','20000000-0000-4000-8000-000000000001'),
 ('30000000-0000-4000-8000-000000000011',auth.uid(),'2026-11-21','lunch','20000000-0000-4000-8000-000000000001');
update meal_plan_entries set is_leftover_of='30000000-0000-4000-8000-000000000010' where id='30000000-0000-4000-8000-000000000011';
do $$
declare command text; failed boolean;
begin
 for command in select unnest(array[
  $call$select remove_plan_entry('30000000-0000-4000-8000-000000000010')$call$,
  $call$select set_plan_slot('2026-11-20','dinner','20000000-0000-4000-8000-000000000001')$call$,
  $call$select move_plan_entry('30000000-0000-4000-8000-000000000010','2026-11-22','dinner')$call$,
  $call$select save_household_plan('{"remove_ids":["30000000-0000-4000-8000-000000000010"],"meals":[]}')$call$,
  $call$select save_household_plan('{"regenerate":true,"meals":[{"date":"2026-11-20","slot":"dinner","recipe":{"name":"Replacement","ingredients":[],"steps":[],"servings":1,"kcal":100,"protein":1,"carbs":1,"fat":1,"time_min":1,"tags":[]}}]}')$call$
 ]) loop
  failed:=false; begin execute command; exception when others then failed:=true; end;
  if not failed then raise exception 'Linked-leftover mutation unexpectedly succeeded: %',command; end if;
  if not exists(select 1 from meal_plan_entries where id='30000000-0000-4000-8000-000000000011' and is_leftover_of='30000000-0000-4000-8000-000000000010') then raise exception 'Mutation erased a linked leftover'; end if;
  if not exists(select 1 from meal_plan_entries where id='30000000-0000-4000-8000-000000000010' and date='2026-11-20') then raise exception 'Rejected mutation changed the source meal'; end if;
 end loop;
end $$;

-- Shared TS canonicalization supplies a conversion factor; SQL validates the
-- raw name/unit snapshot and applies it to the locked current stock quantity.
insert into recipes(id,owner_id,name,ingredients_json,steps_json,servings,kcal,protein,carbs,fat)
values('20000000-0000-4000-8000-000000000002',auth.uid(),'Oil test','[{"name":"oil","qty":2,"unit":"tbsp"}]','[]',1,100,0,0,10);
insert into pantry_items(id,user_id,name,qty,unit) values('60000000-0000-4000-8000-000000000001',auth.uid(),'oil',1,'cup');
do $$
declare result jsonb;
begin
 result:=complete_household_cooking('{"recipeId":"20000000-0000-4000-8000-000000000002","servings":1,"requestId":"40000000-0000-4000-8000-000000000009","inventoryMatches":[{"ingredientIndex":0,"pantryId":"60000000-0000-4000-8000-000000000001","pantryName":"oil","pantryUnit":"cup","recipeName":"oil","recipeUnit":"tbsp","factor":0.0625}]}');
 if (select qty from pantry_items where id='60000000-0000-4000-8000-000000000001')<>0.875 then raise exception 'Tablespoon to cup decrement failed'; end if;
 if jsonb_array_length(result->'inventoryUnmatched')<>0 then raise exception 'Converted ingredient reported unmatched'; end if;
end $$;

-- Direct SECURITY DEFINER calls under authenticated role must still enforce
-- household ownership, even though their database owner can bypass RLS.
do $$
declare remove_token uuid; move_token uuid; owner_log uuid; command text; failed boolean; original_count int;
begin
 select count(*) into original_count from meal_plan_entries where user_id=auth.uid();
 select id into owner_log from meal_logs where plan_entry_id='30000000-0000-4000-8000-000000000001';
 remove_token:=(remove_plan_entry('30000000-0000-4000-8000-000000000004')->>'undo_token')::uuid;
 move_token:=(move_plan_entry('30000000-0000-4000-8000-000000000010','2026-11-19','dinner')->>'undo_token')::uuid;
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from cooking_batches) or exists(select 1 from meal_plan_entries) or exists(select 1 from meal_logs) then raise exception 'RLS exposed another household'; end if;
 for command in select unnest(array[
  $call$select log_household_meal('{"plan_entry_id":"30000000-0000-4000-8000-000000000002","logged_at":"2026-11-06T19:00:00Z"}')$call$,
  $call$select complete_household_cooking('{"recipeId":"20000000-0000-4000-8000-000000000001","servings":1,"requestId":"40000000-0000-4000-8000-000000000099"}')$call$,
  $call$select remove_plan_entry('30000000-0000-4000-8000-000000000010')$call$,
  $call$select move_plan_entry('30000000-0000-4000-8000-000000000010','2026-11-15','lunch')$call$,
  $call$select set_plan_slot('2026-11-15','lunch','20000000-0000-4000-8000-000000000001')$call$,
  $call$select save_household_plan('{"remove_ids":["30000000-0000-4000-8000-000000000010"],"meals":[]}')$call$,
  $call$select save_household_plan('{"meals":[{"date":"2026-11-21","slot":"lunch","is_leftover_of_existing_entry_id":"30000000-0000-4000-8000-000000000010"}]}')$call$,
  format('select restore_plan_entry(%L)',remove_token),format('select undo_plan_move(%L)',move_token)
 ]) loop
  failed:=false; begin execute command; exception when others then failed:=true; end;
  if not failed then raise exception 'Cross-household mutation unexpectedly succeeded: %',command; end if;
 end loop;
 perform remove_household_meal(owner_log); -- An absent/inaccessible log is an idempotent no-op.
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
 if not exists(select 1 from meal_logs where id=owner_log) then raise exception 'Cross-household remove deleted owner log'; end if;
 perform restore_plan_entry(remove_token); perform undo_plan_move(move_token);
 if (select count(*) from meal_plan_entries where user_id=auth.uid())<>original_count then raise exception 'Cross-household mutation changed owner plan'; end if;
 if has_function_privilege('anon','public.complete_household_cooking(jsonb)','EXECUTE') or has_function_privilege('anon','public.save_household_plan(jsonb)','EXECUTE') then raise exception 'Anonymous caller can invoke mutation RPC'; end if;
end $$;
rollback;
