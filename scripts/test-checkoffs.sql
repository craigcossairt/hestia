begin;
insert into auth.users(id,email) values
 ('13200000-0000-4000-8000-000000000001','checkoffs@example.test'),
 ('13200000-0000-4000-8000-000000000002','neighbor@example.test');
insert into grocery_overrides(user_id,item_key,checked,updated_at)
 values('13200000-0000-4000-8000-000000000002','milk',false,now()-interval '1 day');
set local role authenticated;
select set_config('request.jwt.claim.sub','13200000-0000-4000-8000-000000000001',true);
create function pg_temp.sync(k text, c boolean, ago interval) returns boolean language sql as $$
 select checked from sync_checkoffs(jsonb_build_array(jsonb_build_object('key',k,'checked',c,'made_at',now()-ago)))
$$;
do $$
begin
 if pg_temp.sync('milk',true,'1 minute') is not true then raise exception 'New checkoff not saved';end if;
 if pg_temp.sync('milk',false,'5 minutes') is not true then raise exception 'Late sync undid a newer checkoff';end if;
 if pg_temp.sync('milk',false,'10 seconds') is not false then raise exception 'Newer change ignored';end if;
 -- A clock set to next year must not lock the item.
 perform pg_temp.sync('eggs',true,'-1 year');
 if pg_temp.sync('eggs',false,'0') is not false then raise exception 'Future time locked an item';end if;
 if (select count(*) from grocery_overrides)<>2 then raise exception 'Wrong rows';end if;
end $$;
reset role;
do $$
begin
 if not exists(select 1 from grocery_overrides where user_id='13200000-0000-4000-8000-000000000002' and not checked)
 then raise exception 'Changed another account';end if;
 if has_function_privilege('anon','public.sync_checkoffs(jsonb)','execute') then raise exception 'Open to visitors';end if;
end $$;
rollback;
