begin;
insert into auth.users(id,email) values ('14100000-0000-4000-8000-000000000001','portions@example.test');
select set_config('request.jwt.claim.sub','14100000-0000-4000-8000-000000000001',true);
set local role authenticated;
update profiles set timezone='UTC';
do $$
declare r uuid; dinner uuid; lunch uuid; b uuid; meal uuid; p jsonb; failed boolean:=false; a record;
begin
 insert into recipes(owner_id,name,kcal,protein,servings,ingredients_json,steps_json)
 values(auth.uid(),'Family soup',300,15,4,'[{"name":"stock","qty":4,"unit":"cup"}]','[{"text":"Heat."}]') returning id into r;
 insert into meal_plan_entries(user_id,recipe_id,date,slot)values(auth.uid(),r,current_date,'dinner') returning id into dinner;
 b:=(complete_household_cooking(jsonb_build_object('recipeId',r,'planEntryId',dinner,'requestId',gen_random_uuid(),'servings',3,
    'ingredientPortions',4,'frozen',1,'loggedAt',now(),'thawOn',current_date+3,
    'leftover',jsonb_build_object('date',current_date+1,'slot','lunch','portions',1)))->>'batchId')::uuid;
 update recipes set name='Edited soup',kcal=750,protein=56 where id=r;
 select id into strict lunch from meal_plan_entries where is_leftover_of=dinner;
 select * into strict a from available_batches();
 if not exists(select 1 from scheduled_meal_cards where id=lunch and prepared and servings_used=1 and recipes->>'name'='Family soup'
    and (recipes->>'kcal')::int=400 and (recipes->>'protein')::int=20) then raise exception 'Wrong food or yield on calendar';end if;
 if not exists(select 1 from recipe_cooking_slots(r,dinner) where id=dinner and reserved_elsewhere=1) or
    not exists(select 1 from recipe_cooking_slots(r,lunch) where id=lunch and reserved_elsewhere=0) then raise exception 'Reservation counted against the wrong meal';end if;
 if a.name<>'Family soup' or a.reserved<>1 or a.frozen_portions<>1 then raise exception 'Batch is missing history or reserved portions';end if;
 begin perform set_frozen_portions(b,3,current_date+1,1,current_date+3);exception when others then failed:=true;end;
 if not failed then raise exception 'Froze someone else’s lunch';end if;
 perform set_frozen_portions(b,2,current_date+5,1,current_date+3);
 perform set_meal_skipped(lunch,r,current_date+1,'lunch',true);
 perform set_frozen_portions(b,3,current_date+5,2,current_date+5);
 failed:=false;
 begin
   perform set_meal_skipped(lunch,r,current_date+1,'lunch',false);
 exception when raise_exception then failed:=position('Not enough portions' in sqlerrm)>0;end;
 if not failed then raise exception 'Restoring lunch ignored newly frozen food';end if;
 perform set_frozen_portions(b,2,current_date+5,3,current_date+5);
 perform set_meal_skipped(lunch,r,current_date+1,'lunch',false);
 failed:=false;
 begin
   perform log_household_meal(jsonb_build_object('plan_entry_id',lunch,'expected_recipe',gen_random_uuid(),'logged_at',now()+interval '1 day'));
 exception when raise_exception then failed:=position('meal changed' in sqlerrm)>0;end;
 if not failed then raise exception 'Marked the wrong meal eaten after a swap';end if;
 p:=jsonb_build_object('batch_id',b,'slot','dinner','request_id',gen_random_uuid(),'portions',0.5);
 failed:=false;
 begin perform log_household_meal(p);exception when others then failed:=true;end;
 if not failed then raise exception 'Ate a reserved portion';end if;
 meal:=log_household_meal(jsonb_build_object('plan_entry_id',lunch,'logged_at',now()+interval '1 day','portions',1));
 if not exists(select 1 from meal_logs where id=meal and kcal=400 and protein=20) then raise exception 'Lunch did not use the cooked revision and actual yield';end if;
 perform set_frozen_portions(b,0,null,2,current_date+5);
 meal:=log_household_meal(p);perform log_household_meal(p);
 if not exists(select 1 from meal_logs where id=meal and batch_id=b and plan_entry_id is null and kcal=200) or
    not exists(select 1 from available_batches() where remaining_portions=1.5 and thaw_on is null and reserved=0)
    then raise exception 'Error in half portion, request replay or thaw';end if;
 perform remove_household_meal(meal);
 if not exists(select 1 from available_batches() where remaining_portions=2) then raise exception 'Lost portions on undo';end if;
 perform log_household_meal(jsonb_build_object('custom_name','Dinner out','slot','dinner','logged_at',now()));
 if not exists(select 1 from meal_plan_entries where id=dinner and status='planned') then raise exception 'Custom meal claimed an unrelated plan';end if;
end $$;
rollback;
