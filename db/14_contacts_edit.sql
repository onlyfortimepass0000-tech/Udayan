-- 14: owner can add, edit and remove students and show-night contacts by hand.

create or replace function udayan.clean_name(p text) returns text language sql immutable as $$
  select btrim(regexp_replace(coalesce(p, ''), '[[:cntrl:]]', '', 'g')) $$;

-- the batches a student is enrolled in (for the edit form)
create or replace function public.udayan_o_student_classes(p_token text, p_student_id bigint) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true, 'class_ids',
    (select coalesce(jsonb_agg(e.class_id), '[]') from udayan.enrollments e where e.student_id = p_student_id));
end $$;

-- add (p_id null) or edit a student; classes are replaced by the ticked list
create or replace function public.udayan_o_student_save(p_token text, p_id bigint, p_name text, p_phone text, p_class_ids bigint[]) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare nm text := udayan.clean_name(p_name); ph text := udayan.norm_phone(p_phone); sid bigint := p_id;
begin
  perform udayan.owner_check(p_token);
  if length(nm) < 2 or length(nm) > 60 then return jsonb_build_object('ok', false, 'error', 'BAD_NAME', 'message', 'Enter the name (2–60 letters).'); end if;
  if ph is null then return jsonb_build_object('ok', false, 'error', 'BAD_PHONE', 'message', 'Enter a valid 10-digit mobile number.'); end if;
  if exists (select 1 from udayan.students where phone = ph and id is distinct from p_id) then
    return jsonb_build_object('ok', false, 'error', 'PHONE_TAKEN', 'message', 'Another student already has this number.');
  end if;
  if p_id is null then
    insert into udayan.students (phone, name, status, status_at) values (ph, nm, 'active', now()) returning id into sid;
  else
    update udayan.students set name = nm, phone = ph where id = p_id;
    if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That student no longer exists.'); end if;
  end if;
  delete from udayan.enrollments where student_id = sid and not (class_id = any (coalesce(p_class_ids, '{}')));
  insert into udayan.enrollments (student_id, class_id)
    select sid, c.id from udayan.classes c where c.active and c.id = any (coalesce(p_class_ids, '{}'))
      and not exists (select 1 from udayan.enrollments e where e.student_id = sid and e.class_id = c.id);
  insert into udayan.interests (student_id, kind)
    select sid, c.kind from udayan.classes c where c.id = any (coalesce(p_class_ids, '{}')) and c.kind in ('art', 'music', 'dance') on conflict do nothing;
  return jsonb_build_object('ok', true, 'id', sid);
end $$;

-- remove a student for good (their classes, coins and history go with them)
create or replace function public.udayan_o_student_delete(p_token text, p_student_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  delete from udayan.students where id = p_student_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That student no longer exists.'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- show-night contacts are keyed by phone: add (p_old_phone null) or edit
create or replace function public.udayan_o_lead_save(p_token text, p_old_phone text, p_name text, p_phone text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare nm text := udayan.clean_name(p_name); ph text := udayan.norm_phone(p_phone); old text := udayan.norm_phone(p_old_phone);
begin
  perform udayan.owner_check(p_token);
  if length(nm) < 2 or length(nm) > 60 then return jsonb_build_object('ok', false, 'error', 'BAD_NAME', 'message', 'Enter the name (2–60 letters).'); end if;
  if ph is null then return jsonb_build_object('ok', false, 'error', 'BAD_PHONE', 'message', 'Enter a valid 10-digit mobile number.'); end if;
  if exists (select 1 from udayan.leads where phone = ph and phone is distinct from old) then
    return jsonb_build_object('ok', false, 'error', 'PHONE_TAKEN', 'message', 'This number is already in the contacts.');
  end if;
  if old is null then
    insert into udayan.leads (phone, name) values (ph, nm);
  else
    update udayan.leads set name = nm, phone = ph where phone = old;
    if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That contact no longer exists.'); end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.udayan_o_lead_delete(p_token text, p_phone text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  delete from udayan.leads where phone = udayan.norm_phone(p_phone);
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That contact no longer exists.'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- the terms no longer promise attendance coins (only if the owner has not rewritten the terms)
update udayan.settings set value = to_jsonb(replace(value #>> '{}', 'The front desk confirms it, and coins are added after confirmation.', 'The front desk confirms it, and your streak updates after confirmation.'))
 where key = 'terms_text' and (value #>> '{}') like '%coins are added after confirmation%';

-- the message a student sees after marking attendance
do $$
declare def text; new text;
begin
  def := pg_get_functiondef('public.udayan_mark_attendance(text,bigint)'::regprocedure);
  new := replace(def, 'The front desk will confirm you and your coins are added right after.', 'The front desk will confirm you, then your streak updates.');
  if new = def then raise exception 'udayan_mark_attendance message not found'; end if;
  execute new;
end $$;

-- ───────────────────────── grants ─────────────────────────
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('udayan_o_student_classes', 'udayan_o_student_save', 'udayan_o_student_delete', 'udayan_o_lead_save', 'udayan_o_lead_delete') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('grant execute on function %s to anon', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
