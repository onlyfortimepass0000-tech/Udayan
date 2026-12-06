-- Udayan — front-desk admin (verifies attendance), one-time terms, class feedback, event feedback links, dance game.
-- Idempotent; run after 04_interests_people.sql.

-- ───────────────────────── schema ─────────────────────────
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'sessions_role_check') then
    alter table udayan.sessions drop constraint sessions_role_check;
  end if;
  alter table udayan.sessions add constraint sessions_role_check check (role in ('student','owner','admin'));
exception when duplicate_object then null; end $$;

alter table udayan.attendance add column if not exists verified    boolean;      -- null = waiting for the front desk
alter table udayan.attendance add column if not exists verified_at timestamptz;
update udayan.attendance set verified = true, verified_at = marked_at where verified is null;  -- everything before this change counts

alter table udayan.students add column if not exists terms_at timestamptz;

-- front desk said "not present" for a self-mark: remembered so the student can't just tap again
create table if not exists udayan.attendance_rejects (
  student_id bigint not null references udayan.students(id) on delete cascade,
  class_id   bigint not null references udayan.classes(id)  on delete cascade,
  day        date   not null,
  at         timestamptz not null default now(),
  primary key (student_id, class_id, day)
);
alter table udayan.attendance_rejects enable row level security;

create table if not exists udayan.feedback (
  id            bigint generated always as identity primary key,
  student_id    bigint references udayan.students(id) on delete cascade,
  class_id      bigint references udayan.classes(id)  on delete set null,
  day           date,
  lead_entry_id bigint references udayan.lead_entries(id) on delete cascade,
  stars         smallint not null check (stars between 1 and 5),
  comment       text,
  created_at    timestamptz not null default now()
);
create unique index if not exists feedback_class_once on udayan.feedback (student_id, class_id, day) where student_id is not null;
create unique index if not exists feedback_entry_once on udayan.feedback (lead_entry_id) where lead_entry_id is not null;
alter table udayan.feedback enable row level security;

alter table udayan.lead_entries add column if not exists fb_code text;
update udayan.lead_entries set fb_code = udayan.rand_code(10) where fb_code is null;
alter table udayan.lead_entries alter column fb_code set default udayan.rand_code(10);
create unique index if not exists lead_entries_fb_code on udayan.lead_entries (fb_code);

do $$ begin
  if exists (select 1 from pg_constraint where conname = 'game_plays_quiz_check') then
    alter table udayan.game_plays drop constraint game_plays_quiz_check;
  end if;
  alter table udayan.game_plays add constraint game_plays_quiz_check check (quiz in ('music','art','dance'));
exception when duplicate_object then null; end $$;

insert into udayan.settings (key, value) values ('terms_text', to_jsonb('Welcome to Udayan Art & Music Avenue. To join our classes, please agree to the following:

1. Attendance: mark your attendance only for classes you actually attend. The front desk confirms it, and coins are added after confirmation.
2. Fees & batches: class fees are paid in advance. Fees are non-refundable once a month has started, and batch timings may change with notice.
3. Conduct: please be on time, respect teachers, fellow students and the studio and its instruments and materials.
4. Photos & videos: we may take photos and short videos during classes and shows for the studio''s social media. Tell us if you prefer not to appear.
5. Messages: we may contact you on WhatsApp or SMS about classes, shows and feedback. Reply STOP any time.
6. Your details: we keep your name and number only to run your classes and never share them.'::text))
on conflict (key) do nothing;

-- ───────────────────────── helpers ─────────────────────────
create or replace function udayan.admin_check(p_token text) returns void
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  if not exists (select 1 from udayan.sessions where token = p_token and role = 'admin' and expires_at > now()) then
    raise exception 'UNAUTHORIZED';
  end if;
end $$;

-- pay coins (+ level / streak bonuses) for one confirmed class; returns what was paid
create or replace function udayan.award_attendance(p_sid bigint, p_class bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare
  coins int := udayan.setting_int('attendance_coins', 10); total int; lv jsonb; bonuses jsonb := '[]'::jsonb;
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
      insert into udayan.ledger (student_id, delta, reason, label) values (p_sid, 20, 'streak', streak || '-week streak');
      bonuses := bonuses || jsonb_build_object('kind', 'streak', 'label', streak || '-week streak', 'coins', 20);
    end if;
  end if;
  return jsonb_build_object('coins', coins, 'bonuses', bonuses);
end $$;

-- ───────────────────────── student: attendance now waits for the front desk ─────────────────────────
create or replace function public.udayan_mark_attendance(p_token text, p_class_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); st jsonb; c udayan.classes%rowtype; ins bigint; today date := udayan.ist_today();
begin
  select c2.* into c from udayan.classes c2
    join udayan.enrollments e on e.class_id = c2.id and e.student_id = sid where c2.id = p_class_id and c2.active;
  if not found then return jsonb_build_object('ok', false, 'error', 'NOT_ENROLLED', 'message', 'You are not enrolled in this class.'); end if;
  st := udayan.class_status(c.id);
  if st->>'state' <> 'live' then
    return jsonb_build_object('ok', false, 'error', 'NOT_LIVE',
      'message', case when st->>'state' = 'upcoming' then 'Attendance opens 10 minutes before class starts.'
                      when st->>'state' = 'ended'    then 'This class has ended for today.'
                      else 'This class is not running today.' end, 'status', st);
  end if;
  if exists (select 1 from udayan.attendance_rejects where student_id = sid and class_id = c.id and day = today) then
    return jsonb_build_object('ok', false, 'error', 'REJECTED', 'message', 'The front desk has you down as absent today. Please check with them.');
  end if;
  insert into udayan.attendance (student_id, class_id, day, coins, verified) values (sid, c.id, today, 0, null)
    on conflict do nothing returning id into ins;
  if ins is null then return jsonb_build_object('ok', false, 'error', 'ALREADY', 'message', 'Already marked for today — see you next class!'); end if;
  return jsonb_build_object('ok', true, 'pending', true, 'coins', 0, 'class', c.name,
    'message', 'Marked! The front desk will confirm you and your coins are added right after.');
end $$;

-- today's verification state for my classes: class_id -> true (confirmed) / false (absent) / null (waiting)
create or replace function public.udayan_att_today(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); today date := udayan.ist_today();
begin
  return jsonb_build_object('ok', true,
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('class_id', a.class_id, 'verified', a.verified)), '[]') from udayan.attendance a where a.student_id = sid and a.day = today),
    'rejected', (select coalesce(jsonb_agg(r.class_id), '[]') from udayan.attendance_rejects r where r.student_id = sid and r.day = today));
end $$;

-- ───────────────────────── student: terms (daily students only, once) ─────────────────────────
create or replace function public.udayan_terms_status(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  return jsonb_build_object('ok', true, 'accepted', (select terms_at is not null from udayan.students where id = sid),
    'text', udayan.setting_text('terms_text', ''));
end $$;

create or replace function public.udayan_accept_terms(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  update udayan.students set terms_at = coalesce(terms_at, now()) where id = sid;
  return jsonb_build_object('ok', true);
end $$;

-- ───────────────────────── student: feedback 15 minutes after class ends ─────────────────────────
create or replace function public.udayan_pending_feedback(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); n timestamp := udayan.ist_now(); d date := n::date;
begin
  return jsonb_build_object('ok', true, 'rows', (select coalesce(jsonb_agg(jsonb_build_object(
      'class_id', c.id, 'name', c.name, 'kind', c.kind, 'ends', to_char(c.end_time, 'HH24:MI')) order by c.end_time), '[]')
    from udayan.classes c join udayan.enrollments e on e.class_id = c.id and e.student_id = sid
   where c.active and extract(dow from d)::int = any (c.days)
     and n >= d + c.end_time + interval '15 minutes'
     and not exists (select 1 from udayan.attendance_rejects r where r.student_id = sid and r.class_id = c.id and r.day = d)
     and not exists (select 1 from udayan.feedback f where f.student_id = sid and f.class_id = c.id and f.day = d)));
end $$;

create or replace function public.udayan_feedback_submit(p_token text, p_class_id bigint, p_stars int, p_comment text default null) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); d date := udayan.ist_today();
begin
  if p_stars is null or p_stars < 1 or p_stars > 5 then return jsonb_build_object('ok', false, 'error', 'BAD_STARS', 'message', 'Tap 1 to 5 stars.'); end if;
  if not exists (select 1 from udayan.enrollments where student_id = sid and class_id = p_class_id) then
    return jsonb_build_object('ok', false, 'error', 'NOT_ENROLLED', 'message', 'You are not in this class.');
  end if;
  insert into udayan.feedback (student_id, class_id, day, stars, comment)
  values (sid, p_class_id, d, p_stars, nullif(left(btrim(regexp_replace(coalesce(p_comment, ''), '[[:cntrl:]]', ' ', 'g')), 500), ''))
  on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- ───────────────────────── public: event feedback (link sent on WhatsApp) ─────────────────────────
create or replace function public.udayan_feedback_info(p_code text) returns jsonb
language sql stable security definer set search_path = udayan, pg_temp as $$
  select coalesce((select jsonb_build_object('ok', true, 'found', true, 'name', l.name, 'show', coalesce(s.title, 'Udayan'),
           'artist', a.name, 'done', exists (select 1 from udayan.feedback f where f.lead_entry_id = e.id))
      from udayan.lead_entries e join udayan.leads l on l.id = e.lead_id
      left join udayan.shows s on s.id = e.show_id left join udayan.artists a on a.id = e.artist_id
     where e.fb_code = upper(btrim(coalesce(p_code, '')))), jsonb_build_object('ok', true, 'found', false));
$$;

create or replace function public.udayan_feedback_public(p_code text, p_stars int, p_comment text default null) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare eid bigint;
begin
  if p_stars is null or p_stars < 1 or p_stars > 5 then return jsonb_build_object('ok', false, 'error', 'BAD_STARS', 'message', 'Tap 1 to 5 stars.'); end if;
  select id into eid from udayan.lead_entries where fb_code = upper(btrim(coalesce(p_code, '')));
  if eid is null then return jsonb_build_object('ok', false, 'error', 'NOT_FOUND', 'message', 'This feedback link is not valid.'); end if;
  insert into udayan.feedback (lead_entry_id, stars, comment)
  values (eid, p_stars, nullif(left(btrim(regexp_replace(coalesce(p_comment, ''), '[[:cntrl:]]', ' ', 'g')), 500), '')) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- ───────────────────────── admin (front desk) ─────────────────────────
create or replace function public.udayan_admin_login(p_pin text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare fails int; tok text; h text := udayan.setting_text('admin_pin_hash', '');
begin
  if h = '' then return jsonb_build_object('ok', false, 'error', 'NOT_SET', 'message', 'The front-desk PIN has not been set yet. Ask the owner to set it in Settings.'); end if;
  select count(*) into fails from udayan.owner_attempts where ok = false and at > now() - interval '10 minutes';
  if fails >= 5 then return jsonb_build_object('ok', false, 'error', 'LOCKED', 'message', 'Too many wrong attempts. Try again in 10 minutes.'); end if;
  if coalesce(p_pin, '') <> '' and udayan.hash_pin(p_pin) = h then
    insert into udayan.owner_attempts (ok) values (true);
    delete from udayan.sessions where expires_at < now();
    tok := udayan.new_token();
    insert into udayan.sessions (token, role, expires_at) values (tok, 'admin', now() + interval '16 hours');
    return jsonb_build_object('ok', true, 'token', tok);
  end if;
  insert into udayan.owner_attempts (ok) values (false);
  return jsonb_build_object('ok', false, 'error', 'WRONG_PIN', 'message', 'That PIN is not right.', 'left', greatest(0, 4 - fails));
end $$;

-- today's classes with the roster: enrolled students plus anyone who marked, with their phone self-mark and the desk's decision
create or replace function public.udayan_a_attendance(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare d date := udayan.ist_today();
begin
  perform udayan.admin_check(p_token);
  return jsonb_build_object('ok', true, 'day', d, 'now', to_char(udayan.ist_now(), 'HH24:MI'),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'kind', c.kind, 'starts', to_char(c.start_time, 'HH24:MI'), 'ends', to_char(c.end_time, 'HH24:MI'),
        'status', udayan.class_status(c.id),
        'students', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', s.id, 'name', s.name,
            'self', (select to_char(a.marked_at at time zone 'Asia/Kolkata', 'HH24:MI') from udayan.attendance a where a.student_id = s.id and a.class_id = c.id and a.day = d),
            'state', case when exists (select 1 from udayan.attendance_rejects r where r.student_id = s.id and r.class_id = c.id and r.day = d) then 'absent'
                          else (select case when a.verified then 'present' else 'pending' end from udayan.attendance a where a.student_id = s.id and a.class_id = c.id and a.day = d) end
          ) order by s.name), '[]')
          from udayan.students s
         where exists (select 1 from udayan.enrollments e where e.student_id = s.id and e.class_id = c.id)
            or exists (select 1 from udayan.attendance a where a.student_id = s.id and a.class_id = c.id and a.day = d))
      ) order by c.start_time, c.id), '[]')
      from udayan.classes c where c.active and extract(dow from d)::int = any (c.days)));
end $$;

create or replace function public.udayan_a_mark(p_token text, p_class_id bigint, p_student_id bigint, p_present boolean) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare d date := udayan.ist_today(); a udayan.attendance%rowtype; paid jsonb;
begin
  perform udayan.admin_check(p_token);
  if not exists (select 1 from udayan.classes where id = p_class_id and active) or not exists (select 1 from udayan.students where id = p_student_id) then
    return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That class or student no longer exists.');
  end if;
  select * into a from udayan.attendance where student_id = p_student_id and class_id = p_class_id and day = d;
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

-- ───────────────────────── owner: front-desk PIN, terms text, feedback ─────────────────────────
create or replace function public.udayan_o_admin_pin(p_token text, p_pin text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  if coalesce(p_pin, '') = '' then
    delete from udayan.settings where key = 'admin_pin_hash';
    delete from udayan.sessions where role = 'admin';
    return jsonb_build_object('ok', true, 'set', false);
  end if;
  if p_pin !~ '^[0-9]{4,8}$' then return jsonb_build_object('ok', false, 'error', 'BAD_PIN', 'message', 'PIN must be 4 to 8 digits.'); end if;
  if udayan.hash_pin(p_pin) = udayan.setting_text('owner_pin_hash', '') then
    return jsonb_build_object('ok', false, 'error', 'SAME_PIN', 'message', 'Use a different PIN from the owner PIN.');
  end if;
  insert into udayan.settings (key, value) values ('admin_pin_hash', to_jsonb(udayan.hash_pin(p_pin)))
  on conflict (key) do update set value = excluded.value;
  delete from udayan.sessions where role = 'admin';
  return jsonb_build_object('ok', true, 'set', true);
end $$;

create or replace function public.udayan_o_admin_status(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true, 'set', udayan.setting_text('admin_pin_hash', '') <> '', 'terms', udayan.setting_text('terms_text', ''));
end $$;

create or replace function public.udayan_o_terms_save(p_token text, p_text text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  if length(btrim(coalesce(p_text, ''))) < 20 then return jsonb_build_object('ok', false, 'error', 'SHORT', 'message', 'Terms look too short.'); end if;
  insert into udayan.settings (key, value) values ('terms_text', to_jsonb(left(p_text, 6000)))
  on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('ok', true);
end $$;

-- feedback per account (daily students) + class averages
create or replace function public.udayan_o_feedback(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'count', (select count(*) from udayan.feedback where student_id is not null),
    'avg', (select round(avg(stars)::numeric, 2) from udayan.feedback where student_id is not null),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'n', x.n, 'avg', x.a) order by x.n desc), '[]')
        from (select class_id, count(*) n, round(avg(stars)::numeric, 2) a from udayan.feedback where student_id is not null group by class_id) x
        join udayan.classes c on c.id = x.class_id),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone, 'demo', s.demo, 'n', x.n, 'avg', x.a, 'last_at', x.last_at,
          'rows', (select coalesce(jsonb_agg(jsonb_build_object('class', c.name, 'day', f.day, 'stars', f.stars, 'comment', f.comment) order by f.created_at desc), '[]')
                     from (select * from udayan.feedback f2 where f2.student_id = s.id order by f2.created_at desc limit 5) f left join udayan.classes c on c.id = f.class_id)) order by x.last_at desc), '[]')
        from (select student_id, count(*) n, round(avg(stars)::numeric, 2) a, max(created_at) last_at from udayan.feedback where student_id is not null group by student_id) x
        join udayan.students s on s.id = x.student_id));
end $$;

-- event people for a given day (0 = today, 1 = yesterday, 2 = two days ago) with their feedback link code and status
create or replace function public.udayan_o_event_feedback(p_token text, p_days_ago int default 0) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare d date := udayan.ist_today() - greatest(0, least(coalesce(p_days_ago, 0), 30));
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true, 'day', d, 'rows', (select coalesce(jsonb_agg(jsonb_build_object(
      'name', l.name, 'phone', l.phone, 'demo', l.demo, 'code', e.fb_code, 'show', coalesce(s.title, 'Udayan'), 'artist', a.name,
      'done', exists (select 1 from udayan.feedback f where f.lead_entry_id = e.id),
      'stars', (select f.stars from udayan.feedback f where f.lead_entry_id = e.id)) order by e.created_at desc), '[]')
    from udayan.lead_entries e join udayan.leads l on l.id = e.lead_id
    left join udayan.shows s on s.id = e.show_id left join udayan.artists a on a.id = e.artist_id
   where (e.created_at at time zone 'Asia/Kolkata')::date = d));
end $$;

-- ───────────────────────── dance game ─────────────────────────
create or replace function public.udayan_game_play(p_token text, p_quiz text, p_result text, p_answers jsonb default null) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); keys text[]; gc int := udayan.setting_int('game_coins', 5);
        first_play boolean; got int := 0;
begin
  keys := case p_quiz when 'music' then array['soul','groove','raga','spark'] when 'art' then array['dreamer','pattern','bold','observer']
                      when 'dance' then array['flow','beat','grace','fire'] end;
  if keys is null or not (p_result = any (keys)) then
    return jsonb_build_object('ok', false, 'error', 'BAD_GAME', 'message', 'That game isn''t available.');
  end if;
  first_play := not exists (select 1 from udayan.game_plays where student_id = sid and quiz = p_quiz);
  if first_play then got := gc; end if;
  insert into udayan.game_plays (student_id, quiz, result_key, answers, coins) values (sid, p_quiz, p_result, p_answers, got);
  if got > 0 then
    insert into udayan.ledger (student_id, delta, reason, label)
    values (sid, got, 'game', case p_quiz when 'music' then 'Played: Find your musical side' when 'dance' then 'Played: Find your dance style' else 'Played: Find your artist type' end);
  end if;
  return jsonb_build_object('ok', true, 'coins', got, 'first', first_play, 'balance', udayan.balance(sid));
end $$;

create or replace function public.udayan_games(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  return jsonb_build_object('ok', true, 'game_coins', udayan.setting_int('game_coins', 5),
    'quizzes', (select coalesce(jsonb_agg(jsonb_build_object(
        'quiz', q.quiz, 'plays', (select count(*) from udayan.game_plays g where g.student_id = sid and g.quiz = q.quiz),
        'latest', (select g.result_key from udayan.game_plays g where g.student_id = sid and g.quiz = q.quiz order by g.played_at desc, g.id desc limit 1),
        'last_at', (select max(g.played_at) from udayan.game_plays g where g.student_id = sid and g.quiz = q.quiz),
        'coins', (select coalesce(sum(g.coins), 0) from udayan.game_plays g where g.student_id = sid and g.quiz = q.quiz)
      ) order by q.ord), '[]') from (values ('music', 1), ('art', 2), ('dance', 3)) q(quiz, ord)),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('quiz', quiz, 'result', result_key, 'coins', coins, 'at', played_at) order by played_at desc, id desc), '[]')
                  from (select * from udayan.game_plays where student_id = sid order by played_at desc, id desc limit 30) h));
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
