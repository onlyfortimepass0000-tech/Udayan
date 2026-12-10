-- 13: front desk "tick" can be undone; "Confirm final" locks it and only then does the student's streak / class count move.
--     Attendance no longer pays coins (levels keep their bonus). Ticks live in their own table, so every existing
--     count (verified = true) keeps meaning "confirmed".

create table if not exists udayan.attendance_ticks (
  student_id bigint not null references udayan.students(id) on delete cascade,
  class_id   bigint not null references udayan.classes(id)  on delete cascade,
  day        date   not null,
  ticked_at  timestamptz not null default now(),
  primary key (student_id, class_id, day)
);
alter table udayan.attendance_ticks enable row level security;
create index if not exists attendance_ticks_class_idx on udayan.attendance_ticks (class_id, day);

-- excusing someone clears a pending tick
create or replace function udayan.tick_clear() returns trigger language plpgsql as $$
begin delete from udayan.attendance_ticks where student_id = new.student_id and class_id = new.class_id and day = new.day; return new; end $$;
drop trigger if exists tick_clear_on_excuse on udayan.attendance_excused;
create trigger tick_clear_on_excuse after insert on udayan.attendance_excused for each row execute function udayan.tick_clear();

-- streak = consecutive weeks with at least one CONFIRMED class
create or replace function udayan.week_streak(p_student bigint) returns int language plpgsql stable as $$
declare cur date := date_trunc('week', udayan.ist_today())::date; streak int := 0; has boolean;
begin
  if not exists (select 1 from udayan.attendance where student_id = p_student and verified is true and day >= cur) then cur := cur - 7; end if;
  loop
    select exists (select 1 from udayan.attendance where student_id = p_student and verified is true and day >= cur and day < cur + 7) into has;
    exit when not has;
    streak := streak + 1; cur := cur - 7;
  end loop;
  return streak;
end $$;

-- confirming attendance: no per-class coins and no streak coins any more; level-up bonuses stay
create or replace function udayan.award_attendance(p_sid bigint, p_class bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare total int; lv jsonb; bonuses jsonb := '[]'::jsonb;
begin
  select count(*) into total from udayan.attendance where student_id = p_sid and verified is true;
  for lv in select value from jsonb_array_elements(udayan.levels()) loop
    if (lv->>'at')::int = total and (lv->>'bonus')::int > 0 then
      insert into udayan.ledger (student_id, delta, reason, label) values (p_sid, (lv->>'bonus')::int, 'level', 'Level up: ' || (lv->>'name'));
      bonuses := bonuses || jsonb_build_object('kind', 'level', 'label', 'Level up: ' || (lv->>'name'), 'coins', (lv->>'bonus')::int);
    end if;
  end loop;
  return jsonb_build_object('coins', 0, 'bonuses', bonuses);
end $$;

-- the student's own screen: only confirmed classes count (rewrites the existing function in place)
do $$
declare def text; new text;
begin
  def := pg_get_functiondef('public.udayan_me(text)'::regprocedure);
  new := replace(def, 'select count(*) into total from udayan.attendance where student_id = sid;', 'select count(*) into total from udayan.attendance where student_id = sid and verified is true;');
  new := replace(new, '(select count(*) from udayan.attendance where student_id = sid and day >= wk)', '(select count(*) from udayan.attendance where student_id = sid and verified is true and day >= wk)');
  if new = def or position('verified is true and day >= wk' in new) = 0 or position('student_id = sid and verified is true;' in new) = 0 then raise exception 'udayan_me rewrite did not apply'; end if;
  execute new;
end $$;

-- a student the desk has ticked (but not confirmed) shows as "waiting" on the student's phone, like a self-mark
create or replace function public.udayan_att_today(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); today date := udayan.ist_today();
begin
  return jsonb_build_object('ok', true,
    'rows', (select coalesce(jsonb_agg(q.r), '[]') from (
        select jsonb_build_object('class_id', a.class_id, 'verified', a.verified) as r from udayan.attendance a where a.student_id = sid and a.day = today
        union all
        select jsonb_build_object('class_id', t.class_id, 'verified', null) from udayan.attendance_ticks t
         where t.student_id = sid and t.day = today
           and not exists (select 1 from udayan.attendance a where a.student_id = sid and a.class_id = t.class_id and a.day = today)) q),
    'rejected', (select coalesce(jsonb_agg(r.class_id), '[]') from udayan.attendance_rejects r where r.student_id = sid and r.day = today),
    'excused', (select coalesce(jsonb_agg(x.class_id), '[]') from udayan.attendance_excused x where x.student_id = sid and x.day = today));
end $$;

-- front desk: roster states are  present (confirmed) | ticked (not confirmed yet) | pending (student marked) | absent | excused
create or replace function public.udayan_a_roster(p_token text, p_class_id bigint) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare d date := udayan.ist_today(); c udayan.classes%rowtype;
begin
  perform udayan.admin_check(p_token);
  select * into c from udayan.classes where id = p_class_id and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That batch no longer exists.'); end if;
  return jsonb_build_object('ok', true, 'day', d,
    'class', jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'days', c.days, 'starts', to_char(c.start_time, 'HH24:MI'), 'ends', to_char(c.end_time, 'HH24:MI'),
                                'today', extract(dow from d)::int = any (c.days), 'status', udayan.class_status(c.id)),
    'students', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name,
        'self', (select to_char(a.marked_at at time zone 'Asia/Kolkata', 'HH24:MI') from udayan.attendance a where a.student_id = s.id and a.class_id = c.id and a.day = d),
        'state', case when exists (select 1 from udayan.attendance_excused x where x.student_id = s.id and x.class_id = c.id and x.day = d) then 'excused'
                      when exists (select 1 from udayan.attendance a where a.student_id = s.id and a.class_id = c.id and a.day = d and a.verified is true) then 'present'
                      when exists (select 1 from udayan.attendance_ticks t where t.student_id = s.id and t.class_id = c.id and t.day = d) then 'ticked'
                      when exists (select 1 from udayan.attendance_rejects r where r.student_id = s.id and r.class_id = c.id and r.day = d) then 'absent'
                      when exists (select 1 from udayan.attendance a where a.student_id = s.id and a.class_id = c.id and a.day = d) then 'pending'
                      end
      ) order by s.name), '[]')
      from udayan.students s
     where s.status = 'active' and (exists (select 1 from udayan.enrollments e where e.student_id = s.id and e.class_id = c.id)
        or exists (select 1 from udayan.attendance a where a.student_id = s.id and a.class_id = c.id and a.day = d))),
    -- ticks from earlier days that were never confirmed: they still count for nothing until someone confirms them
    'backlog', (select coalesce(jsonb_agg(jsonb_build_object('student_id', t.student_id, 'name', s.name, 'day', t.day) order by t.day desc, s.name), '[]')
                  from udayan.attendance_ticks t join udayan.students s on s.id = t.student_id
                 where t.class_id = c.id and t.day < d and t.day >= d - 60));
end $$;

-- tick = "present, not final yet" (can be undone); un-tick = absent. A confirmed class cannot be changed here.
create or replace function public.udayan_a_mark(p_token text, p_class_id bigint, p_student_id bigint, p_present boolean) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare d date := udayan.ist_today(); a udayan.attendance%rowtype;
begin
  perform udayan.admin_check(p_token);
  if not exists (select 1 from udayan.classes where id = p_class_id and active) or not exists (select 1 from udayan.students where id = p_student_id and status = 'active') then
    return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That class or student no longer exists.');
  end if;
  select * into a from udayan.attendance where student_id = p_student_id and class_id = p_class_id and day = d;
  if a.id is not null and a.verified is true then
    return jsonb_build_object('ok', false, 'error', 'CONFIRMED', 'message', 'Already confirmed final. Ask the owner to correct it.');
  end if;
  delete from udayan.attendance_excused where student_id = p_student_id and class_id = p_class_id and day = d;
  if p_present then
    delete from udayan.attendance_rejects where student_id = p_student_id and class_id = p_class_id and day = d;
    insert into udayan.attendance_ticks (student_id, class_id, day) values (p_student_id, p_class_id, d) on conflict do nothing;
    return jsonb_build_object('ok', true, 'state', 'ticked');
  end if;
  delete from udayan.attendance_ticks where student_id = p_student_id and class_id = p_class_id and day = d;
  if a.id is not null then delete from udayan.attendance where id = a.id; end if;
  insert into udayan.attendance_rejects (student_id, class_id, day) values (p_student_id, p_class_id, d) on conflict do nothing;
  return jsonb_build_object('ok', true, 'state', 'absent');
end $$;

-- put a ticked or pending row back to "not marked"
create or replace function public.udayan_a_unmark(p_token text, p_class_id bigint, p_student_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare d date := udayan.ist_today();
begin
  perform udayan.admin_check(p_token);
  if exists (select 1 from udayan.attendance where student_id = p_student_id and class_id = p_class_id and day = d and verified is true) then
    return jsonb_build_object('ok', false, 'error', 'CONFIRMED', 'message', 'Already confirmed final. Ask the owner to correct it.');
  end if;
  delete from udayan.attendance_ticks    where student_id = p_student_id and class_id = p_class_id and day = d;
  delete from udayan.attendance_rejects  where student_id = p_student_id and class_id = p_class_id and day = d;
  delete from udayan.attendance_excused  where student_id = p_student_id and class_id = p_class_id and day = d;
  delete from udayan.attendance          where student_id = p_student_id and class_id = p_class_id and day = d and verified is not true;
  return jsonb_build_object('ok', true, 'state', null);
end $$;

-- Confirm final: locks the class as attended and updates the student's streak
create or replace function public.udayan_a_finalize(p_token text, p_class_id bigint, p_student_id bigint, p_day date default null) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare d date := coalesce(p_day, udayan.ist_today()); a udayan.attendance%rowtype; paid jsonb;
begin
  perform udayan.admin_check(p_token);
  if d > udayan.ist_today() then return jsonb_build_object('ok', false, 'error', 'FUTURE', 'message', 'That day has not happened yet.'); end if;
  select * into a from udayan.attendance where student_id = p_student_id and class_id = p_class_id and day = d;
  if a.id is not null and a.verified is true then
    delete from udayan.attendance_ticks where student_id = p_student_id and class_id = p_class_id and day = d;
    return jsonb_build_object('ok', true, 'state', 'present');
  end if;
  if a.id is null and not exists (select 1 from udayan.attendance_ticks where student_id = p_student_id and class_id = p_class_id and day = d) then
    return jsonb_build_object('ok', false, 'error', 'NOT_TICKED', 'message', 'Tick the student present first.');
  end if;
  if exists (select 1 from udayan.attendance_excused where student_id = p_student_id and class_id = p_class_id and day = d) then
    return jsonb_build_object('ok', false, 'error', 'EXCUSED', 'message', 'This student is marked excused for that day.');
  end if;
  if a.id is null then
    insert into udayan.attendance (student_id, class_id, day, coins, verified, verified_at) values (p_student_id, p_class_id, d, 0, true, now());
  else
    update udayan.attendance set verified = true, verified_at = now() where id = a.id;
  end if;
  delete from udayan.attendance_ticks  where student_id = p_student_id and class_id = p_class_id and day = d;
  delete from udayan.attendance_rejects where student_id = p_student_id and class_id = p_class_id and day = d;
  paid := udayan.award_attendance(p_student_id, p_class_id);
  return jsonb_build_object('ok', true, 'state', 'present', 'bonuses', paid->'bonuses');
end $$;

-- Confirm final for every ticked student of a batch today
create or replace function public.udayan_a_finalize_all(p_token text, p_class_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare d date := udayan.ist_today(); r record; n int := 0;
begin
  perform udayan.admin_check(p_token);
  for r in select student_id from udayan.attendance_ticks where class_id = p_class_id and day = d order by student_id loop
    if (public.udayan_a_finalize(p_token, p_class_id, r.student_id, d)->>'ok')::boolean then n := n + 1; end if;
  end loop;
  return jsonb_build_object('ok', true, 'confirmed', n);
end $$;


-- ───────────────────────── grants ─────────────────────────
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('udayan_a_unmark', 'udayan_a_finalize', 'udayan_a_finalize_all') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('grant execute on function %s to anon', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
