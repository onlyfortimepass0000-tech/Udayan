-- Udayan 09 — membership approval & blocking, x5 coins, 6-month / 1-year loyalty rewards, fixed batches,
-- desk "excused", one game play per number. Idempotent; run after 08_welcome_feedback_event_attendance.sql.

-- ───────────────────────── schema ─────────────────────────
alter table udayan.students add column if not exists status      text not null default 'active';
alter table udayan.students add column if not exists status_note text;
alter table udayan.students add column if not exists status_at   timestamptz;
alter table udayan.students add column if not exists welcomed_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'students_status_check') then
    alter table udayan.students add constraint students_status_check check (status in ('pending', 'active', 'blocked'));
  end if;
end $$;
-- everyone who exists today is already approved and has already been welcomed
update udayan.students set welcomed_at = coalesce(welcomed_at, joined_at) where status = 'active' and welcomed_at is null;

-- the 6-month / 1-year windows start from the day a student joined a class (existing enrolments start today)
alter table udayan.enrollments add column if not exists since date not null default ((now() at time zone 'Asia/Kolkata')::date);

create table if not exists udayan.attendance_excused (
  student_id bigint not null references udayan.students(id) on delete cascade,
  class_id   bigint not null references udayan.classes(id)  on delete cascade,
  day        date   not null,
  at         timestamptz not null default now(),
  primary key (student_id, class_id, day)
);

create table if not exists udayan.loyalty_rewards (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('art', 'music', 'dance')),
  months      smallint not null check (months in (6, 12)),
  title       text not null,
  description text,
  active      boolean not null default true,
  unique (kind, months)
);
create table if not exists udayan.loyalty_claims (
  id         bigint generated always as identity primary key,
  student_id bigint not null references udayan.students(id) on delete cascade,
  kind       text not null,
  months     smallint not null,
  title      text not null,
  code       text not null unique,
  status     text not null default 'pending' check (status in ('pending', 'given')),
  created_at timestamptz not null default now(),
  given_at   timestamptz,
  unique (student_id, kind, months)
);
alter table udayan.attendance_excused enable row level security;
alter table udayan.loyalty_rewards    enable row level security;
alter table udayan.loyalty_claims     enable row level security;

insert into udayan.loyalty_rewards (kind, months, title, description) values
  ('art',   6,  '₹1,000 off + Art Starter Kit',                      'Six months, every class attended. ₹1,000 off your next fees and a studio art starter kit.'),
  ('art',   12, '₹3,000 off + Free Workshop + Studio Trophy',        'A full year, every class attended. ₹3,000 off, a free workshop seat and the Udayan studio trophy.'),
  ('music', 6,  '₹1,000 off + Music Gift Hamper',                    'Six months, every class attended. ₹1,000 off your next fees and a music gift hamper.'),
  ('music', 12, '₹3,000 off + Free Workshop + Studio Trophy',        'A full year, every class attended. ₹3,000 off, a free workshop seat and the Udayan studio trophy.'),
  ('dance', 6,  '₹1,000 off + Dance Gift Hamper',                    'Six months, every class attended. ₹1,000 off your next fees and a dance gift hamper.'),
  ('dance', 12, '₹3,000 off + Free Workshop + Studio Trophy',        'A full year, every class attended. ₹3,000 off, a free workshop seat and the Udayan studio trophy.')
on conflict (kind, months) do nothing;

insert into udayan.settings (key, value) values ('approval_required', 'true') on conflict (key) do nothing;

-- ───────────────────────── 5 coins = ₹1: every coin number x5 (once) ─────────────────────────
do $$ begin
  if not exists (select 1 from udayan.settings where key = 'coin_scale') then
    update udayan.ledger      set delta = delta * 5;
    update udayan.attendance  set coins = coins * 5;
    update udayan.game_plays  set coins = coins * 5;
    update udayan.tasks       set coins = coins * 5;
    update udayan.rewards     set cost  = cost  * 5;
    update udayan.redemptions set cost  = cost  * 5;
    update udayan.settings    set value = to_jsonb((value #>> '{}')::int * 5) where key in ('attendance_coins', 'welcome_coins', 'game_coins');
    insert into udayan.settings (key, value) values ('coin_scale', '5');
  end if;
  if exists (select 1 from pg_constraint where conname = 'tasks_coins_check') then
    alter table udayan.tasks drop constraint tasks_coins_check;
  end if;
  alter table udayan.tasks add constraint tasks_coins_check check (coins between 1 and 5000);
exception when duplicate_object then null; end $$;

create or replace function udayan.levels() returns jsonb language sql immutable as $$
  select '[{"at":0,"name":"Spark","bonus":0},{"at":5,"name":"Flow","bonus":125},{"at":12,"name":"Muse","bonus":200},
           {"at":25,"name":"Maestro","bonus":375},{"at":50,"name":"Virtuoso","bonus":750},{"at":100,"name":"Legend","bonus":1500}]'::jsonb $$;

-- the Instagram follow task is gone
update udayan.tasks set deleted_at = now() where deleted_at is null and proof = 'code' and title ilike 'Follow us%';

-- ───────────────────────── the studio's real batches ─────────────────────────
update udayan.classes set name = 'Art 1',    sort = 1 where name = 'Drawing & Painting · Kids';
update udayan.classes set name = 'Art 2',    sort = 2 where name = 'Drawing & Painting · Adults';
update udayan.classes set name = 'Guitar',   sort = 3 where name = 'Guitar';
update udayan.classes set name = 'Keyboard', sort = 4 where name = 'Keyboard & Piano';
update udayan.classes set name = 'Singing',  sort = 5 where name = 'Classical Vocal';
update udayan.classes set name = 'Dance 1',  sort = 6 where name = 'Dance';
update udayan.classes set active = false where name in ('Sunday Sketch Club', 'Tabla');
insert into udayan.classes (name, kind, days, start_time, end_time, sort)
select 'Dance 2', 'dance', '{6}'::smallint[], '17:00'::time, '18:00'::time, 7
 where not exists (select 1 from udayan.classes where name = 'Dance 2');
-- the times are still to be set by the owner
update udayan.settings set value = jsonb_set(value, '{timetable}', 'true') where key = 'placeholders';

-- ───────────────────────── helpers ─────────────────────────
-- only an approved, active student's token works (a blocked student is signed out everywhere)
create or replace function udayan.student_id(p_token text) returns bigint
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare v bigint;
begin
  select x.student_id into v from udayan.sessions x join udayan.students s on s.id = x.student_id
   where x.token = p_token and x.role = 'student' and x.expires_at > now() and s.status = 'active';
  if v is null then raise exception 'UNAUTHORIZED'; end if;
  return v;
end $$;

create or replace function udayan.award_attendance(p_sid bigint, p_class bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare
  coins int := udayan.setting_int('attendance_coins', 50); total int; lv jsonb; bonuses jsonb := '[]'::jsonb;
  wk date := date_trunc('week', udayan.ist_today())::date; streak int; cname text;
begin
  select name into cname from udayan.classes where id = p_class;
  insert into udayan.ledger (student_id, delta, reason, label) values (p_sid, coins, 'attendance', cname);
  select count(*) into total from udayan.attendance where student_id = p_sid;
  for lv in select value from jsonb_array_elements(udayan.levels()) loop
    if (lv->>'at')::int = total and (lv->>'bonus')::int > 0 then
      insert into udayan.ledger (student_id, delta, reason, label) values (p_sid, (lv->>'bonus')::int, 'level', 'Level up: ' || (lv->>'name'));
      bonuses := bonuses || jsonb_build_object('kind', 'level', 'label', 'Level up: ' || (lv->>'name'), 'coins', (lv->>'bonus')::int);
    end if;
  end loop;
  if (select count(*) from udayan.attendance where student_id = p_sid and day >= wk) = 1 then
    streak := udayan.week_streak(p_sid);
    if streak >= 4 and streak % 4 = 0 then
      insert into udayan.ledger (student_id, delta, reason, label) values (p_sid, 100, 'streak', streak || '-week streak');
      bonuses := bonuses || jsonb_build_object('kind', 'streak', 'label', streak || '-week streak', 'coins', 100);
    end if;
  end if;
  return jsonb_build_object('coins', coins, 'bonuses', bonuses);
end $$;

-- ───────────────────────── login: new numbers wait for the owner ─────────────────────────
drop function if exists public.udayan_student_login(text, text, bigint[]);
create or replace function public.udayan_student_login(p_phone text, p_name text default null, p_class_ids bigint[] default null, p_kinds text[] default null)
returns jsonb language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare ph text := udayan.norm_phone(p_phone); s udayan.students%rowtype; nm text; tok text; is_new boolean := false; need boolean := udayan.setting_text('approval_required', 'true') <> 'false';
begin
  if ph is null then return jsonb_build_object('ok', false, 'error', 'BAD_PHONE', 'message', 'Please enter a valid 10-digit mobile number.'); end if;
  select * into s from udayan.students where phone = ph;
  if not found then
    nm := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
    if nm = '' then return jsonb_build_object('ok', false, 'error', 'NEW_STUDENT', 'message', 'Welcome! Tell us your name to get started.'); end if;
    if length(nm) < 2 or length(nm) > 60 then return jsonb_build_object('ok', false, 'error', 'BAD_NAME', 'message', 'Please enter your name (2–60 letters).'); end if;
    insert into udayan.students (phone, name, status, status_at) values (ph, nm, case when need then 'pending' else 'active' end, now()) returning * into s;
    insert into udayan.enrollments (student_id, class_id)
      select s.id, c.id from udayan.classes c where c.active and c.id = any (coalesce(p_class_ids, '{}'));
    insert into udayan.interests (student_id, kind)
      select s.id, k from (select distinct x as k from unnest(coalesce(p_kinds, '{}')) x
                           union select c.kind from udayan.classes c where c.active and c.id = any (coalesce(p_class_ids, '{}'))) q
       where k in ('art', 'music', 'dance') on conflict do nothing;
    if need then
      return jsonb_build_object('ok', false, 'error', 'PENDING', 'new', true, 'name', s.name,
        'message', 'Thanks! Your request has been sent to the studio. You can come in as soon as it is approved.');
    end if;
    if udayan.setting_int('welcome_coins', 100) > 0 then
      insert into udayan.ledger (student_id, delta, reason, label) values (s.id, udayan.setting_int('welcome_coins', 100), 'welcome', 'Welcome to Udayan');
    end if;
  end if;
  if s.status = 'blocked' then
    return jsonb_build_object('ok', false, 'error', 'BLOCKED', 'name', s.name,
      'message', case when s.status_note = 'rejected' then 'Your request was not approved. Please contact the studio.'
                      else 'Your membership has ended, so this account is paused. Please contact the studio if this is a mistake.' end);
  end if;
  if s.status = 'pending' then
    return jsonb_build_object('ok', false, 'error', 'PENDING', 'new', false, 'name', s.name,
      'message', 'Your request is with the studio. You can come in as soon as it is approved.');
  end if;
  is_new := s.welcomed_at is null;
  if is_new then update udayan.students set welcomed_at = now() where id = s.id; end if;
  delete from udayan.sessions where expires_at < now();
  tok := udayan.new_token();
  insert into udayan.sessions (token, role, student_id, expires_at) values (tok, 'student', s.id, now() + interval '120 days');
  update udayan.students set last_seen = now() where id = s.id;
  return jsonb_build_object('ok', true, 'token', tok, 'is_new', is_new, 'name', s.name);
end $$;

-- ───────────────────────── owner: approvals, cancelling a membership ─────────────────────────
create or replace function public.udayan_o_approvals(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true, 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone, 'demo', s.demo, 'at', s.joined_at,
      'classes', (select string_agg(c.name, ', ' order by c.sort) from udayan.enrollments e join udayan.classes c on c.id = e.class_id where e.student_id = s.id and c.active),
      'wants', (select string_agg(k.kind, ', ' order by k.kind) from udayan.interests k where k.student_id = s.id)) order by s.joined_at), '[]')
    from udayan.students s where s.status = 'pending'));
end $$;

create or replace function public.udayan_o_student_decide(p_token text, p_student_id bigint, p_approve boolean) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare s udayan.students%rowtype;
begin
  perform udayan.owner_check(p_token);
  select * into s from udayan.students where id = p_student_id for update;
  if not found or s.status <> 'pending' then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That request was already handled.'); end if;
  if p_approve then
    update udayan.students set status = 'active', status_note = null, status_at = now() where id = s.id;
    update udayan.enrollments set since = udayan.ist_today() where student_id = s.id;
    if udayan.setting_int('welcome_coins', 100) > 0 and not exists (select 1 from udayan.ledger where student_id = s.id and reason = 'welcome') then
      insert into udayan.ledger (student_id, delta, reason, label) values (s.id, udayan.setting_int('welcome_coins', 100), 'welcome', 'Welcome to Udayan');
    end if;
    return jsonb_build_object('ok', true, 'status', 'active', 'name', s.name, 'phone', s.phone);
  end if;
  update udayan.students set status = 'blocked', status_note = 'rejected', status_at = now() where id = s.id;
  return jsonb_build_object('ok', true, 'status', 'blocked', 'name', s.name, 'phone', s.phone);
end $$;

-- cancel a membership (block — nothing is deleted) or bring the person back
create or replace function public.udayan_o_student_block(p_token text, p_student_id bigint, p_block boolean) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare s udayan.students%rowtype;
begin
  perform udayan.owner_check(p_token);
  select * into s from udayan.students where id = p_student_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That student no longer exists.'); end if;
  if p_block then
    update udayan.students set status = 'blocked', status_note = 'cancelled', status_at = now() where id = s.id;
    delete from udayan.sessions where student_id = s.id;
    return jsonb_build_object('ok', true, 'status', 'blocked');
  end if;
  update udayan.students set status = 'active', status_note = null, status_at = now(), welcomed_at = coalesce(welcomed_at, now()) where id = s.id;
  return jsonb_build_object('ok', true, 'status', 'active');
end $$;

create or replace function public.udayan_o_students(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare today date := udayan.ist_today(); wk date := date_trunc('week', udayan.ist_now())::date;
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'kpi', jsonb_build_object(
      'students', (select count(*) from udayan.students where status = 'active'),
      'pending', (select count(*) from udayan.students where status = 'pending'),
      'blocked', (select count(*) from udayan.students where status = 'blocked'),
      'active', (select count(distinct a.student_id) from udayan.attendance a join udayan.students s on s.id = a.student_id and s.status = 'active' where a.day > today - 14),
      'slipping', (select count(*) from udayan.students s where s.status = 'active' and s.joined_at < now() - interval '14 days'
                     and not exists (select 1 from udayan.attendance a where a.student_id = s.id and a.day > today - 14)),
      'new30', (select count(*) from udayan.students where status = 'active' and joined_at > now() - interval '30 days'),
      'classes_week', (select count(*) from udayan.attendance where day >= wk),
      'classes_month', (select count(*) from udayan.attendance where day > today - 30),
      'coins_issued', (select coalesce(sum(delta), 0) from udayan.ledger where delta > 0),
      'coins_redeemed', (select coalesce(-sum(delta), 0) from udayan.ledger where reason = 'redeem'),
      'vouchers_pending', (select count(*) from udayan.redemptions where status = 'pending') + (select count(*) from udayan.loyalty_claims where status = 'pending')),
    'weekly', (select coalesce(jsonb_agg(jsonb_build_object('week', to_char(w, 'DD Mon'), 'count',
                 (select count(*) from udayan.attendance where day >= w and day < w + 7)) order by w), '[]')
                 from (select (wk - 7 * g)::date as w from generate_series(0, 7) g) t),
    'by_class', (select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'kind', c.kind, 'count',
                  (select count(*) from udayan.attendance a where a.class_id = c.id and a.day > today - 30)) order by c.sort), '[]')
                  from udayan.classes c where c.active),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'phone', x.phone, 'demo', x.demo,
        'joined', x.joined_at, 'total', x.total, 'last30', x.last30, 'last_day', x.last_day, 'balance', x.bal, 'classes', x.classes, 'acct', x.status,
        'status', case when x.last_day is null and x.joined_at > now() - interval '14 days' then 'new'
                       when x.last_day >= today - 14 then 'active' else 'slipping' end)
        order by (x.status = 'blocked'), x.last_day desc nulls last, x.joined_at desc), '[]')
      from (select s.id, s.name, s.phone, s.demo, s.joined_at, s.status,
              (select count(*) from udayan.attendance a where a.student_id = s.id) as total,
              (select count(*) from udayan.attendance a where a.student_id = s.id and a.day > today - 30) as last30,
              (select max(day) from udayan.attendance a where a.student_id = s.id) as last_day,
              udayan.balance(s.id) as bal,
              (select string_agg(c.name, ', ' order by c.sort) from udayan.enrollments e join udayan.classes c on c.id = e.class_id where e.student_id = s.id and c.active) as classes
            from udayan.students s where s.status <> 'pending') x));
end $$;

-- the owner's badges
create or replace function public.udayan_o_attendance(p_token text, p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare d date := coalesce(p_day, udayan.ist_today()); today date := udayan.ist_today();
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true, 'day', d, 'is_today', d = today, 'now', to_char(udayan.ist_now(), 'HH24:MI'),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'kind', c.kind, 'starts', to_char(c.start_time, 'HH24:MI'), 'ends', to_char(c.end_time, 'HH24:MI'),
        'enrolled', (select count(*) from udayan.enrollments e join udayan.students s on s.id = e.student_id and s.status = 'active' where e.class_id = c.id),
        'status', case when d = today then udayan.class_status(c.id) end,
        'attendees', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'time', to_char(a.marked_at at time zone 'Asia/Kolkata', 'HH24:MI')) order by a.marked_at), '[]')
                        from udayan.attendance a join udayan.students s on s.id = a.student_id where a.class_id = c.id and a.day = d)
      ) order by c.sort, c.id), '[]')
      from udayan.classes c
     where (c.active and extract(dow from d)::int = any (c.days))
        or exists (select 1 from udayan.attendance a where a.class_id = c.id and a.day = d)),
    'pending_claims', (select count(*) from udayan.task_claims where status = 'pending'),
    'pending_vouchers', (select count(*) from udayan.redemptions where status = 'pending') + (select count(*) from udayan.loyalty_claims where status = 'pending'),
    'pending_students', (select count(*) from udayan.students where status = 'pending'));
end $$;

-- ───────────────────────── tasks: bigger coin range ─────────────────────────
create or replace function public.udayan_o_task_add(p_token text, p_title text, p_description text, p_coins int,
                                                    p_url text default null, p_verify text default 'owner', p_icon text default 'spark') returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare id bigint; ti text := btrim(coalesce(p_title, '')); u text := nullif(btrim(coalesce(p_url, '')), '');
begin
  perform udayan.owner_check(p_token);
  if length(ti) < 3 or length(ti) > 80 then return jsonb_build_object('ok', false, 'message', 'Give the task a short title (3–80 characters).'); end if;
  if p_coins is null or p_coins < 1 or p_coins > 5000 then return jsonb_build_object('ok', false, 'message', 'Coins must be between 1 and 5000.'); end if;
  if u is not null and u !~* '^https?://' then u := 'https://' || u; end if;
  insert into udayan.tasks (title, description, coins, url, verify, proof, icon, sort)
  values (ti, left(nullif(btrim(coalesce(p_description, '')), ''), 200), p_coins, left(u, 300),
          'owner', 'none', coalesce(nullif(p_icon, ''), 'spark'),
          coalesce((select max(sort) from udayan.tasks), 0) + 1) returning tasks.id into id;
  return jsonb_build_object('ok', true, 'id', id);
end $$;

-- ───────────────────────── games: one play per game per number, ever ─────────────────────────
create or replace function public.udayan_game_play(p_token text, p_quiz text, p_result text, p_answers jsonb default null) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); keys text[]; gc int := udayan.setting_int('game_coins', 25); prev text;
begin
  keys := case p_quiz when 'music' then array['soul','groove','raga','spark'] when 'art' then array['dreamer','pattern','bold','observer']
                      when 'dance' then array['flow','beat','grace','fire'] end;
  if keys is null or not (p_result = any (keys)) then
    return jsonb_build_object('ok', false, 'error', 'BAD_GAME', 'message', 'That game isn''t available.');
  end if;
  perform pg_advisory_xact_lock(sid);
  select result_key into prev from udayan.game_plays where student_id = sid and quiz = p_quiz order by played_at, id limit 1;
  if prev is not null then
    return jsonb_build_object('ok', true, 'already', true, 'result', prev, 'coins', 0, 'first', false, 'balance', udayan.balance(sid));
  end if;
  insert into udayan.game_plays (student_id, quiz, result_key, answers, coins) values (sid, p_quiz, p_result, p_answers, gc);
  insert into udayan.ledger (student_id, delta, reason, label)
  values (sid, gc, 'game', case p_quiz when 'music' then 'Played: Find your musical side' when 'dance' then 'Played: Find your dance style' else 'Played: Find your artist type' end);
  return jsonb_build_object('ok', true, 'already', false, 'result', p_result, 'coins', gc, 'first', true, 'balance', udayan.balance(sid));
end $$;

-- event guests: one play per number, ever. Check-in tells the page if this number already has a result.
create or replace function public.udayan_capture(p_code text, p_name text, p_phone text,
                                                 p_answers jsonb default null, p_result text default null, p_consent boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare
  ph text := udayan.norm_phone(p_phone);
  nm text := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
  a udayan.artists%rowtype; sh udayan.shows%rowtype; l_id bigint; existed boolean; ins bigint; prev text; shown text;
begin
  if length(nm) < 2 or length(nm) > 60 then
    return jsonb_build_object('ok', false, 'error', 'BAD_NAME', 'message', 'Please enter your name.');
  end if;
  if ph is null then
    return jsonb_build_object('ok', false, 'error', 'BAD_PHONE', 'message', 'Please enter a valid 10-digit mobile number.');
  end if;
  select * into a from udayan.artists where code = upper(btrim(coalesce(p_code, '')));
  if found then select * into sh from udayan.shows where id = a.show_id and deleted_at is null; end if;
  insert into udayan.leads (phone, name, first_artist_id, consent_at)
  values (ph, nm, case when sh.id is not null then a.id end, case when p_consent then now() end)
  on conflict (phone) do nothing returning id into l_id;
  existed := l_id is null;
  if existed then
    select id into l_id from udayan.leads where phone = ph;
    update udayan.leads set consent_at = coalesce(consent_at, case when p_consent then now() end) where id = l_id;
  end if;
  perform pg_advisory_xact_lock(l_id);
  -- has this number played before (at any event, or as a student)?
  select e.result_key into prev from udayan.lead_entries e where e.lead_id = l_id and e.result_key is not null order by e.created_at, e.id limit 1;
  if prev is null then
    select g.result_key into prev from udayan.game_plays g join udayan.students s on s.id = g.student_id
     where s.phone = ph and g.quiz = case when sh.kind = 'art' then 'art' else 'music' end order by g.played_at, g.id limit 1;
  end if;
  insert into udayan.lead_entries (lead_id, show_id, artist_id, result_key, answers)
  values (l_id, sh.id, case when sh.id is not null then a.id end, case when prev is null then left(p_result, 40) end,
          case when prev is null then p_answers end)
  on conflict do nothing returning id into ins;
  if ins is null and prev is null and p_result is not null then
    update udayan.lead_entries set result_key = left(p_result, 40), answers = p_answers
     where lead_id = l_id and coalesce(show_id, -1) = coalesce(sh.id, -1) and result_key is null;
  end if;
  shown := coalesce(prev, case when p_result is not null then left(p_result, 40) end);
  return jsonb_build_object('ok', true, 'already', ins is null, 'new_contact', not existed,
    'is_student', exists (select 1 from udayan.students where phone = ph),
    'artist', case when sh.id is not null then a.name end, 'show', sh.title,
    'result', shown, 'played_before', prev is not null);
end $$;

-- ───────────────────────── attendance: "excused" and the student-side view ─────────────────────────
create or replace function public.udayan_att_today(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); today date := udayan.ist_today();
begin
  return jsonb_build_object('ok', true,
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('class_id', a.class_id, 'verified', a.verified)), '[]') from udayan.attendance a where a.student_id = sid and a.day = today),
    'rejected', (select coalesce(jsonb_agg(r.class_id), '[]') from udayan.attendance_rejects r where r.student_id = sid and r.day = today),
    'excused', (select coalesce(jsonb_agg(x.class_id), '[]') from udayan.attendance_excused x where x.student_id = sid and x.day = today));
end $$;

-- the front desk picks a batch; everyone enrolled in it appears for today's attendance
create or replace function public.udayan_a_classes(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare d date := udayan.ist_today();
begin
  perform udayan.admin_check(p_token);
  return jsonb_build_object('ok', true, 'day', d, 'classes', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'kind', c.kind, 'days', c.days, 'starts', to_char(c.start_time, 'HH24:MI'), 'ends', to_char(c.end_time, 'HH24:MI'),
      'live', udayan.class_status(c.id)->>'state' = 'live', 'today', extract(dow from d)::int = any (c.days),
      'enrolled', (select count(*) from udayan.enrollments e join udayan.students s on s.id = e.student_id and s.status = 'active' where e.class_id = c.id),
      'waiting', (select count(*) from udayan.attendance a where a.class_id = c.id and a.day = d and a.verified is null)) order by c.sort, c.id), '[]')
    from udayan.classes c where c.active));
end $$;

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
                      when exists (select 1 from udayan.attendance_rejects r where r.student_id = s.id and r.class_id = c.id and r.day = d) then 'absent'
                      else (select case when a.verified then 'present' else 'pending' end from udayan.attendance a where a.student_id = s.id and a.class_id = c.id and a.day = d) end
      ) order by s.name), '[]')
      from udayan.students s
     where s.status = 'active' and (exists (select 1 from udayan.enrollments e where e.student_id = s.id and e.class_id = c.id)
        or exists (select 1 from udayan.attendance a where a.student_id = s.id and a.class_id = c.id and a.day = d))));
end $$;

create or replace function public.udayan_a_mark(p_token text, p_class_id bigint, p_student_id bigint, p_present boolean) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare d date := udayan.ist_today(); a udayan.attendance%rowtype; paid jsonb;
begin
  perform udayan.admin_check(p_token);
  if not exists (select 1 from udayan.classes where id = p_class_id and active) or not exists (select 1 from udayan.students where id = p_student_id and status = 'active') then
    return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That class or student no longer exists.');
  end if;
  select * into a from udayan.attendance where student_id = p_student_id and class_id = p_class_id and day = d;
  delete from udayan.attendance_excused where student_id = p_student_id and class_id = p_class_id and day = d;
  if p_present then
    delete from udayan.attendance_rejects where student_id = p_student_id and class_id = p_class_id and day = d;
    if a.id is null then
      insert into udayan.attendance (student_id, class_id, day, coins, verified, verified_at) values (p_student_id, p_class_id, d, 0, true, now());
    elsif a.verified is not true then
      update udayan.attendance set verified = true, verified_at = now() where id = a.id;
    else
      return jsonb_build_object('ok', true, 'state', 'present');
    end if;
    paid := udayan.award_attendance(p_student_id, p_class_id);
    update udayan.attendance set coins = (paid->>'coins')::int where student_id = p_student_id and class_id = p_class_id and day = d;
    return jsonb_build_object('ok', true, 'state', 'present', 'coins', (paid->>'coins')::int);
  end if;
  if a.id is not null and a.verified is true then
    return jsonb_build_object('ok', false, 'error', 'CONFIRMED', 'message', 'Already confirmed present — coins were paid. Ask the owner to correct it.');
  end if;
  delete from udayan.attendance where id = a.id;
  insert into udayan.attendance_rejects (student_id, class_id, day) values (p_student_id, p_class_id, d) on conflict do nothing;
  return jsonb_build_object('ok', true, 'state', 'absent');
end $$;

-- excused (holiday, studio cancelled, approved leave): no coins, but it does not break a 100% month
create or replace function public.udayan_a_excuse(p_token text, p_class_id bigint, p_student_id bigint, p_excused boolean default true) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare d date := udayan.ist_today(); a udayan.attendance%rowtype;
begin
  perform udayan.admin_check(p_token);
  if not exists (select 1 from udayan.classes where id = p_class_id and active) or not exists (select 1 from udayan.students where id = p_student_id and status = 'active') then
    return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That class or student no longer exists.');
  end if;
  if not coalesce(p_excused, true) then
    delete from udayan.attendance_excused where student_id = p_student_id and class_id = p_class_id and day = d;
    return jsonb_build_object('ok', true, 'state', null);
  end if;
  select * into a from udayan.attendance where student_id = p_student_id and class_id = p_class_id and day = d;
  if a.id is not null and a.verified is true then
    return jsonb_build_object('ok', false, 'error', 'CONFIRMED', 'message', 'Already confirmed present — coins were paid.');
  end if;
  delete from udayan.attendance where id = a.id;
  delete from udayan.attendance_rejects where student_id = p_student_id and class_id = p_class_id and day = d;
  insert into udayan.attendance_excused (student_id, class_id, day) values (p_student_id, p_class_id, d) on conflict do nothing;
  return jsonb_build_object('ok', true, 'state', 'excused');
end $$;

create or replace function public.udayan_a_excuse_all(p_token text, p_class_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare d date := udayan.ist_today(); n int := 0; sid bigint;
begin
  perform udayan.admin_check(p_token);
  if not exists (select 1 from udayan.classes where id = p_class_id and active) then
    return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That batch no longer exists.');
  end if;
  for sid in select e.student_id from udayan.enrollments e join udayan.students s on s.id = e.student_id and s.status = 'active'
              where e.class_id = p_class_id
                and not exists (select 1 from udayan.attendance a where a.student_id = e.student_id and a.class_id = p_class_id and a.day = d and a.verified is true) loop
    delete from udayan.attendance where student_id = sid and class_id = p_class_id and day = d;
    delete from udayan.attendance_rejects where student_id = sid and class_id = p_class_id and day = d;
    insert into udayan.attendance_excused (student_id, class_id, day) values (sid, p_class_id, d) on conflict do nothing;
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'count', n);
end $$;

-- ───────────────────────── 6-month / 1-year loyalty ─────────────────────────
-- Months run from the day the student joined a class of that kind. A month is "perfect" when every scheduled class in it was
-- attended (desk-confirmed) or excused. A missed class restarts the count from the next month.
create or replace function udayan.loyalty_progress(p_sid bigint) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare
  k text; out jsonb := '[]'::jsonb; a date; today date := udayan.ist_today(); n timestamp := udayan.ist_now();
  streak int; ws date; we date; sched int; missed int; guard int; att int; claimed jsonb;
begin
  for k in select distinct c.kind from udayan.enrollments e join udayan.classes c on c.id = e.class_id where e.student_id = p_sid and c.active order by 1 loop
    select min(e.since) into a from udayan.enrollments e join udayan.classes c on c.id = e.class_id where e.student_id = p_sid and c.active and c.kind = k;
    streak := 0; guard := 0; ws := a;
    loop
      guard := guard + 1; exit when guard > 40;
      we := (ws + interval '1 month')::date;
      exit when we > today;
      select count(*), count(*) filter (where not (exists (select 1 from udayan.attendance t where t.student_id = p_sid and t.class_id = c.id and t.day = g.d::date and t.verified is true)
                                              or exists (select 1 from udayan.attendance_excused x where x.student_id = p_sid and x.class_id = c.id and x.day = g.d::date)))
        into sched, missed
        from udayan.enrollments e join udayan.classes c on c.id = e.class_id
        cross join lateral generate_series(ws::timestamp, (we - 1)::timestamp, interval '1 day') g(d)
       where e.student_id = p_sid and c.active and c.kind = k and extract(dow from g.d)::int = any (c.days) and g.d::date >= e.since;
      if missed = 0 then streak := streak + 1; else streak := 0; end if;
      ws := we;
    end loop;
    -- the month in progress
    we := (ws + interval '1 month')::date;
    select count(*), count(*) filter (where (g.d::date < today or (g.d::date = today and n::time >= c.end_time))
                                        and not (exists (select 1 from udayan.attendance t where t.student_id = p_sid and t.class_id = c.id and t.day = g.d::date and t.verified is true)
                                              or exists (select 1 from udayan.attendance_excused x where x.student_id = p_sid and x.class_id = c.id and x.day = g.d::date))),
           count(*) filter (where (g.d::date < today or (g.d::date = today and n::time >= c.end_time))
                              and (exists (select 1 from udayan.attendance t where t.student_id = p_sid and t.class_id = c.id and t.day = g.d::date and t.verified is true)
                                or exists (select 1 from udayan.attendance_excused x where x.student_id = p_sid and x.class_id = c.id and x.day = g.d::date)))
      into sched, missed, att
      from udayan.enrollments e join udayan.classes c on c.id = e.class_id
      cross join lateral generate_series(ws::timestamp, (we - 1)::timestamp, interval '1 day') g(d)
     where e.student_id = p_sid and c.active and c.kind = k and extract(dow from g.d)::int = any (c.days) and g.d::date >= e.since;
    select coalesce(jsonb_agg(months order by months), '[]') into claimed from udayan.loyalty_claims where student_id = p_sid and kind = k;
    out := out || jsonb_build_object('kind', k, 'streak', streak, 'month_start', ws, 'month_end', we - 1, 'scheduled', sched,
             'done', att, 'missed', missed, 'claimed', claimed,
             'ready', (select coalesce(jsonb_agg(m order by m), '[]') from unnest(array[6, 12]) m
                        where streak >= m and not exists (select 1 from udayan.loyalty_claims q where q.student_id = p_sid and q.kind = k and q.months = m)),
             'since', a);
  end loop;
  return out;
end $$;

create or replace function public.udayan_loyalty(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  return jsonb_build_object('ok', true, 'kinds', udayan.loyalty_progress(sid),
    'rewards', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'months', months, 'title', title, 'description', description) order by kind, months), '[]') from udayan.loyalty_rewards where active),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'months', months, 'title', title, 'code', code, 'status', status, 'at', created_at) order by created_at desc), '[]')
                 from udayan.loyalty_claims where student_id = sid));
end $$;

create or replace function public.udayan_loyalty_claim(p_token text, p_kind text, p_months int) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); pr jsonb; t text; v_code text; tries int := 0; ok boolean;
begin
  perform pg_advisory_xact_lock(sid);
  select p into pr from jsonb_array_elements(udayan.loyalty_progress(sid)) p where p->>'kind' = p_kind;
  ok := pr is not null and (pr->>'streak')::int >= p_months and p_months in (6, 12);
  if not ok then return jsonb_build_object('ok', false, 'error', 'NOT_YET', 'message', 'Keep attending every class — this reward is not unlocked yet.'); end if;
  if exists (select 1 from udayan.loyalty_claims where student_id = sid and kind = p_kind and months = p_months) then
    return jsonb_build_object('ok', false, 'error', 'ALREADY', 'message', 'You have already claimed this reward.');
  end if;
  select title into t from udayan.loyalty_rewards where kind = p_kind and months = p_months and active;
  if t is null then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'This reward is not available right now.'); end if;
  loop
    v_code := 'LY-' || udayan.rand_code(5);
    exit when not exists (select 1 from udayan.loyalty_claims q where q.code = v_code) and not exists (select 1 from udayan.redemptions r where r.code = v_code);
    tries := tries + 1; exit when tries > 20;
  end loop;
  insert into udayan.loyalty_claims (student_id, kind, months, title, code) values (sid, p_kind, p_months, t, v_code);
  return jsonb_build_object('ok', true, 'code', v_code, 'title', t);
end $$;

-- owner: edit the rewards, hand them over
create or replace function public.udayan_o_loyalty(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'rewards', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'months', months, 'title', title, 'description', description) order by kind, months), '[]') from udayan.loyalty_rewards),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'months', q.months, 'title', q.title, 'code', q.code, 'status', q.status,
                 'student', s.name, 'phone', s.phone, 'demo', s.demo, 'at', q.created_at) order by (q.status = 'given'), q.created_at desc), '[]')
                 from udayan.loyalty_claims q join udayan.students s on s.id = q.student_id));
end $$;

create or replace function public.udayan_o_loyalty_reward_save(p_token text, p_id bigint, p_title text, p_description text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare ti text := btrim(coalesce(p_title, ''));
begin
  perform udayan.owner_check(p_token);
  if length(ti) < 3 or length(ti) > 100 then return jsonb_build_object('ok', false, 'message', 'Give the reward a title (3–100 characters).'); end if;
  update udayan.loyalty_rewards set title = ti, description = left(nullif(btrim(coalesce(p_description, '')), ''), 240) where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.udayan_o_loyalty_give(p_token text, p_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  update udayan.loyalty_claims set status = 'given', given_at = now() where id = p_id and status = 'pending';
  return jsonb_build_object('ok', true);
end $$;

-- ───────────────────────── event attendance: Google review link for the WhatsApp message ─────────────────────────
create or replace function public.udayan_o_show_attendance(p_token text, p_show_id bigint) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sh udayan.shows%rowtype;
begin
  perform udayan.owner_check(p_token);
  select * into sh from udayan.shows where id = p_show_id and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That event no longer exists.'); end if;
  return jsonb_build_object('ok', true, 'google_review', udayan.setting_text('google_review', ''),
    'show', jsonb_build_object('id', sh.id, 'title', sh.title, 'date', sh.show_date, 'kind', sh.kind),
    'total', (select count(*) from udayan.lead_entries e where e.show_id = sh.id),
    'students', (select count(*) from udayan.lead_entries e join udayan.leads l on l.id = e.lead_id where e.show_id = sh.id and exists (select 1 from udayan.students s where s.phone = l.phone)),
    'played', (select count(*) from udayan.lead_entries e where e.show_id = sh.id and e.result_key is not null),
    'by_artist', (select coalesce(jsonb_agg(jsonb_build_object('name', a.name, 'count', (select count(*) from udayan.lead_entries e where e.artist_id = a.id)) order by a.id), '[]') from udayan.artists a where a.show_id = sh.id),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'phone', l.phone, 'demo', l.demo, 'at', e.created_at, 'artist', a.name, 'result', e.result_key,
        'student', exists (select 1 from udayan.students s where s.phone = l.phone)) order by e.created_at), '[]')
      from udayan.lead_entries e join udayan.leads l on l.id = e.lead_id left join udayan.artists a on a.id = e.artist_id where e.show_id = sh.id));
end $$;

-- ───────────────────────── grants ─────────────────────────
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'udayan\_%' loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('grant execute on function %s to anon', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
