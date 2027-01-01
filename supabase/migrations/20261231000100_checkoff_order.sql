-- Save checkoffs made offline by when they were made, not when they arrived.
-- A phone that reconnects late must not undo a newer checkoff from another one.
-- The comparison is part of the upsert, so two syncs at once cannot both win.
-- Adds one function. No table or row changes. Safe to run again.
begin;
create or replace function public.sync_checkoffs(p_changes jsonb)
returns table(item_key text, checked boolean)
language plpgsql security invoker set search_path=public as $$
#variable_conflict use_column
declare uid uuid:=auth.uid();
begin
 insert into grocery_overrides as g (user_id,item_key,checked,updated_at)
 select uid,c.key,c.checked,least(c.made_at,now())
 from jsonb_to_recordset(p_changes) as c(key text,checked boolean,made_at timestamptz)
 order by c.key
 on conflict (user_id,item_key) do update
  set checked=excluded.checked, updated_at=excluded.updated_at
  where g.updated_at is null or excluded.updated_at>=g.updated_at;
 -- What is saved now, so the phone can show the newer choice where it lost.
 return query select g.item_key,g.checked from grocery_overrides g
  where g.user_id=uid and g.item_key in (select x->>'key' from jsonb_array_elements(p_changes) x);
end $$;
revoke all on function public.sync_checkoffs(jsonb) from public,anon;
grant execute on function public.sync_checkoffs(jsonb) to authenticated;
commit;
