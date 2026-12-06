-- One round trip: join/leave a single class and keep the student's interests in step with it.
-- Joining adds that kind as an interest; leaving the last class of a kind removes that interest.
create or replace function public.udayan_set_class(p_token text, p_class_id bigint, p_join boolean) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); k text;
begin
  select kind into k from udayan.classes where id = p_class_id and active;
  if k is null then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That class is no longer available.'); end if;
  if p_join then
    insert into udayan.enrollments (student_id, class_id) values (sid, p_class_id) on conflict do nothing;
    insert into udayan.interests (student_id, kind) values (sid, k) on conflict do nothing;
  else
    delete from udayan.enrollments where student_id = sid and class_id = p_class_id;
    if not exists (select 1 from udayan.enrollments e join udayan.classes c on c.id = e.class_id where e.student_id = sid and c.active and c.kind = k) then
      delete from udayan.interests where student_id = sid and kind = k;
    end if;
  end if;
  return jsonb_build_object('ok', true,
    'class_ids', (select coalesce(jsonb_agg(e.class_id order by e.class_id), '[]') from udayan.enrollments e join udayan.classes c on c.id = e.class_id where e.student_id = sid and c.active),
    'kinds', (select coalesce(jsonb_agg(kind order by kind), '[]') from udayan.interests where student_id = sid));
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'udayan_set_class' loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('grant execute on function %s to anon', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
