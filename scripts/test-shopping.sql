begin;
insert into auth.users(id,email) values ('13100000-0000-4000-8000-000000000001','shop@example.test');
set local role authenticated;
select set_config('request.jwt.claim.sub','13100000-0000-4000-8000-000000000001',true);
update profiles set timezone='UTC' where id=auth.uid();
do $$
declare week date:=date_trunc('week',current_date::timestamp)::date; rid uuid; dinner uuid:=gen_random_uuid();
 item_id uuid; before_trip uuid; new_trip uuid; ok boolean; payload jsonb; reply jsonb;
begin
 insert into recipes(owner_id,name,servings,ingredients_json,steps_json,yield_confirmed)
 values(auth.uid(),'Curry',2,'[{"name":"lentils","qty":1,"unit":"cup"}]','[{"text":"Simmer."}]',true) returning id into rid;
 perform change_flexible_dinner('choose',dinner,week,rid,4,null,false);
 if exists(select 1 from shopping_meals(week)) then raise exception 'Opt-out ignored';end if;
 perform change_flexible_dinner('settings',dinner,week,null,4,null,true);
 if not exists(select 1 from shopping_meals(week) where id=dinner and flexible and batch=4) then raise exception 'Lost sized commitment';end if;
 perform change_flexible_dinner('carry',dinner,week);
 if exists(select 1 from shopping_meals(week)) or not exists(select 1 from shopping_meals(week+7) where id=dinner) then raise exception 'Lost dinner on carry';end if;
 week:=week+7;
 perform change_flexible_dinner('schedule',dinner,week,null,null,week+2);
 perform change_flexible_dinner('schedule',dinner,week,null,null,week+2);
 if not exists(select 1 from shopping_meals(week) where id=dinner and not flexible and meal_date=week+2) then raise exception 'Lost commitment on scheduling';end if;
 for i in 1..4 loop perform change_flexible_dinner('choose',gen_random_uuid(),week,rid,1,null,false);end loop;
 ok:=false;
 begin perform change_flexible_dinner('choose',gen_random_uuid(),week,rid); exception when others then ok:=true; end;
 if not ok then raise exception 'Dinner cap failed';end if;
 ok:=false;
 begin perform change_flexible_dinner('schedule',(select id from flexible_dinners limit 1),week,null,null,week+2);
 exception when others then ok:=true;end;
 if not ok or (select count(*) from flexible_dinners)<>4 then raise exception 'Overwrote dinner'; end if;
 payload:=jsonb_build_object('planEntryId',dinner,'planDate',week+2,'slot','dinner','recipeId',rid,'requestId',gen_random_uuid(),
  'servings',4,'loggedAt',(week+2)::timestamp+interval '12 hours','leftover',jsonb_build_object('slot','lunch','date',week+3,'portions',1));
 reply:=complete_household_cooking(payload);
 perform complete_household_cooking(payload);
 if exists(select 1 from shopping_meals(week)) or (select count(*) from cooking_batches)<>1 then raise exception 'Shop includes cooked or leftover food'; end if;
 select shopping_trip into before_trip from profiles where id=auth.uid();
 insert into shopping_extras(user_id,trip,name,qty,unit,aisle) values(auth.uid(),before_trip,'Soap',1,'bottle','household') returning id into item_id;
 insert into shopping_extras(user_id,trip,name,qty,unit,aisle) values(auth.uid(),before_trip,'Coffee',1,'bag','pantry');
 insert into grocery_overrides(user_id,item_key,checked) values(auth.uid(),before_trip::text||':extra:'||item_id,true);
 new_trip:=start_shopping_trip(before_trip);
 if before_trip=new_trip or (select count(*) from shopping_extras)<>1 or not exists(select 1 from shopping_extras where trip=new_trip and name='Coffee')
 or exists(select 1 from grocery_overrides) then raise exception 'New trip retained checked items or lost outstanding extras';end if;
end $$;
rollback;
