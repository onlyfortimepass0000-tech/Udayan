-- Udayan — verified social tasks + student games. Idempotent; run after 02_functions.sql.

-- ───────────────────────── schema ─────────────────────────
alter table udayan.tasks       add column if not exists proof  text not null default 'none';
alter table udayan.task_claims add column if not exists handle text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tasks_proof_check') then
    alter table udayan.tasks add constraint tasks_proof_check check (proof in ('none','code','name'));
  end if;
end $$;

-- a student opening a task's link is recorded server-side (visit proof + too-fast guard + code-try lockout)
create table if not exists udayan.task_opens (
  task_id     bigint not null references udayan.tasks(id) on delete cascade,
  student_id  bigint not null references udayan.students(id) on delete cascade,
  opened_at   timestamptz not null default now(),
  tries       int not null default 0,
  last_try_at timestamptz,
  primary key (task_id, student_id)
);

create table if not exists udayan.game_plays (
  id         bigint generated always as identity primary key,
  student_id bigint not null references udayan.students(id) on delete cascade,
  quiz       text not null check (quiz in ('music','art')),
  result_key text not null,
  answers    jsonb,
  coins      int not null default 0,
  played_at  timestamptz not null default now()
);
create index if not exists game_plays_student_idx on udayan.game_plays (student_id, played_at desc);

alter table udayan.task_opens enable row level security;
alter table udayan.game_plays enable row level security;

-- ───────────────────────── settings & backfill ─────────────────────────
insert into udayan.settings (key, value) values ('follow_code', '"CANVAS"'), ('game_coins', '5')
on conflict (key) do nothing;

update udayan.settings set value = value || '{"follow_code": true}'::jsonb
 where key = 'placeholders' and not (value ? 'follow_code');

update udayan.tasks set proof = 'code', verify = 'auto' where url = 'ig' and title ilike 'Follow us%' and proof = 'none';
update udayan.tasks set proof = 'name' where url = 'review' and proof = 'none';

-- ───────────────────────── student: tasks ─────────────────────────
create or replace function public.udayan_tasks(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  return jsonb_build_object('ok', true, 'instagram', udayan.setting_text('instagram', ''), 'tasks', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'title', t.title, 'description', t.description, 'coins', t.coins, 'icon', t.icon, 'verify', t.verify,
      'proof', t.proof,
      'url', case t.url when 'ig' then udayan.ig_url() when 'review' then udayan.setting_text('google_review', '') else t.url end,
      'opened', o.opened_at is not null,
      'wait_s', case when o.opened_at is null then 15 else greatest(0, ceil(extract(epoch from (o.opened_at + interval '15 seconds' - now()))))::int end,
      'status', coalesce(tc.status, 'todo')) order by (tc.status is not null), t.sort, t.id), '[]')
    from udayan.tasks t
    left join udayan.task_claims tc on tc.task_id = t.id and tc.student_id = sid
    left join udayan.task_opens o on o.task_id = t.id and o.student_id = sid
   where t.deleted_at is null));
end $$;

create or replace function public.udayan_task_open(p_token text, p_task_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); oa timestamptz;
begin
  if not exists (select 1 from udayan.tasks where id = p_task_id and deleted_at is null) then
    return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'This task is no longer available.');
  end if;
  insert into udayan.task_opens (task_id, student_id) values (p_task_id, sid) on conflict do nothing;
  select opened_at into oa from udayan.task_opens where task_id = p_task_id and student_id = sid;
  return jsonb_build_object('ok', true, 'wait_s', greatest(0, ceil(extract(epoch from (oa + interval '15 seconds' - now()))))::int);
end $$;

create or replace function public.udayan_task_claim(p_token text, p_task_id bigint, p_code text default null, p_handle text default null) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); t udayan.tasks%rowtype; o udayan.task_opens%rowtype;
        h text := regexp_replace(btrim(coalesce(p_handle, '')), '^@', '');
        c text := upper(btrim(coalesce(p_code, '')));
        want text; ins bigint; auto boolean; wait int;
begin
  select * into t from udayan.tasks where id = p_task_id and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'This task is no longer available.'); end if;
  if exists (select 1 from udayan.task_claims where task_id = t.id and student_id = sid) then
    return jsonb_build_object('ok', false, 'error', 'ALREADY', 'message', 'You have already sent this one.');
  end if;

  -- must have opened the link, and not just now
  if t.url is not null then
    select * into o from udayan.task_opens where task_id = t.id and student_id = sid;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'NOT_OPENED', 'message', 'Open the link first, do the task, then come back.');
    end if;
    wait := ceil(extract(epoch from (o.opened_at + interval '15 seconds' - now())))::int;
    if wait > 0 then
      return jsonb_build_object('ok', false, 'error', 'TOO_FAST', 'wait_s', wait, 'message', 'Take a moment to do it first — try again in ' || wait || 's.');
    end if;
  end if;

  if t.proof = 'code' then
    if h !~ '^[A-Za-z0-9._]{1,30}$' then
      return jsonb_build_object('ok', false, 'error', 'BAD_HANDLE', 'message', 'Type your Instagram username (letters, numbers, dots, underscores).');
    end if;
    insert into udayan.task_opens (task_id, student_id) values (t.id, sid) on conflict do nothing;
    select * into o from udayan.task_opens where task_id = t.id and student_id = sid;
    if o.last_try_at is not null and o.last_try_at < now() - interval '10 minutes' then o.tries := 0; end if;
    if o.tries >= 5 then
      return jsonb_build_object('ok', false, 'error', 'LOCKED', 'message', 'Too many tries. Please wait a few minutes.');
    end if;
    want := upper(udayan.setting_text('follow_code', ''));
    if c = '' or c <> want then
      update udayan.task_opens set tries = o.tries + 1, last_try_at = now() where task_id = t.id and student_id = sid;
      return jsonb_build_object('ok', false, 'error', 'WRONG_CODE', 'message', 'That code word isn''t right. It''s in our Instagram bio — follow us and look for “code”.');
    end if;
    if exists (select 1 from udayan.task_claims where task_id = t.id and lower(handle) = lower(h) and student_id <> sid) then
      return jsonb_build_object('ok', false, 'error', 'HANDLE_USED', 'message', 'That Instagram account has already claimed this.');
    end if;
  elsif t.proof = 'name' then
    if length(h) < 2 or length(h) > 60 then
      return jsonb_build_object('ok', false, 'error', 'BAD_NAME', 'message', 'Type the name your review is under so we can find it.');
    end if;
  end if;

  auto := t.verify = 'auto' and t.proof = 'code';
  insert into udayan.task_claims (task_id, student_id, status, decided_at, handle)
  values (t.id, sid, case when auto then 'approved' else 'pending' end, case when auto then now() end, nullif(h, ''))
  on conflict do nothing returning id into ins;
  if ins is null then return jsonb_build_object('ok', false, 'error', 'ALREADY', 'message', 'You have already sent this one.'); end if;
  if auto then
    insert into udayan.ledger (student_id, delta, reason, label) values (sid, t.coins, 'task', t.title);
  end if;
  return jsonb_build_object('ok', true, 'status', case when auto then 'approved' else 'pending' end,
    'coins', t.coins, 'balance', udayan.balance(sid));
end $$;

-- the old entry point keeps working (no proof supplied → only proof-free tasks go through)
create or replace function public.udayan_claim_task(p_token text, p_task_id bigint) returns jsonb
language sql volatile security definer set search_path = udayan, pg_temp as
$$ select public.udayan_task_claim(p_token, p_task_id, null, null) $$;

-- ───────────────────────── student: games ─────────────────────────
create or replace function public.udayan_game_play(p_token text, p_quiz text, p_result text, p_answers jsonb default null) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); keys text[]; gc int := udayan.setting_int('game_coins', 5);
        first_play boolean; got int := 0;
begin
  keys := case p_quiz when 'music' then array['soul','groove','raga','spark'] when 'art' then array['dreamer','pattern','bold','observer'] end;
  if keys is null or not (p_result = any (keys)) then
    return jsonb_build_object('ok', false, 'error', 'BAD_GAME', 'message', 'That game isn''t available.');
  end if;
  first_play := not exists (select 1 from udayan.game_plays where student_id = sid and quiz = p_quiz);
  if first_play then got := gc; end if;
  insert into udayan.game_plays (student_id, quiz, result_key, answers, coins) values (sid, p_quiz, p_result, p_answers, got);
  if got > 0 then
    insert into udayan.ledger (student_id, delta, reason, label)
    values (sid, got, 'game', case p_quiz when 'music' then 'Played: Find your musical side' else 'Played: Find your artist type' end);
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
      ) order by q.ord), '[]') from (values ('music', 1), ('art', 2)) q(quiz, ord)),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('quiz', quiz, 'result', result_key, 'coins', coins, 'at', played_at) order by played_at desc, id desc), '[]')
                  from (select * from udayan.game_plays where student_id = sid order by played_at desc, id desc limit 30) h));
end $$;

-- ───────────────────────── owner ─────────────────────────
create or replace function public.udayan_o_tasks(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true, 'instagram', udayan.setting_text('instagram', ''),
    'follow_code', udayan.setting_text('follow_code', ''),
    'follow_code_placeholder', coalesce((select (value ->> 'follow_code')::boolean from udayan.settings where key = 'placeholders'), false),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'description', t.description, 'coins', t.coins,
                'icon', t.icon, 'verify', t.verify, 'proof', t.proof, 'url', t.url,
                'done', (select count(*) from udayan.task_claims c where c.task_id = t.id and c.status = 'approved'),
                'pending', (select count(*) from udayan.task_claims c where c.task_id = t.id and c.status = 'pending')) order by t.sort, t.id), '[]')
               from udayan.tasks t where t.deleted_at is null),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'task', t.title, 'coins', t.coins, 'student', s.name, 'phone', s.phone,
                'handle', c.handle, 'proof', t.proof, 'at', c.created_at, 'demo', s.demo) order by c.created_at), '[]')
                 from udayan.task_claims c join udayan.tasks t on t.id = c.task_id join udayan.students s on s.id = c.student_id where c.status = 'pending'));
end $$;

-- custom tasks are always approved by the owner; only the built-in Instagram-follow task is code-verified
create or replace function public.udayan_o_task_add(p_token text, p_title text, p_description text, p_coins int,
                                                    p_url text default null, p_verify text default 'owner', p_icon text default 'spark') returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare id bigint; ti text := btrim(coalesce(p_title, '')); u text := nullif(btrim(coalesce(p_url, '')), '');
begin
  perform udayan.owner_check(p_token);
  if length(ti) < 3 or length(ti) > 80 then return jsonb_build_object('ok', false, 'message', 'Give the task a short title (3–80 characters).'); end if;
  if p_coins is null or p_coins < 1 or p_coins > 500 then return jsonb_build_object('ok', false, 'message', 'Coins must be between 1 and 500.'); end if;
  if u is not null and u !~* '^https?://' then u := 'https://' || u; end if;
  insert into udayan.tasks (title, description, coins, url, verify, proof, icon, sort)
  values (ti, left(nullif(btrim(coalesce(p_description, '')), ''), 200), p_coins, left(u, 300),
          'owner', 'none', coalesce(nullif(p_icon, ''), 'spark'),
          coalesce((select max(sort) from udayan.tasks), 0) + 1) returning tasks.id into id;
  return jsonb_build_object('ok', true, 'id', id);
end $$;

create or replace function public.udayan_o_follow_code_save(p_token text, p_code text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare c text := upper(btrim(coalesce(p_code, '')));
begin
  perform udayan.owner_check(p_token);
  if c !~ '^[A-Z0-9]{4,20}$' then
    return jsonb_build_object('ok', false, 'message', 'Use 4–20 letters or numbers, no spaces.');
  end if;
  update udayan.settings set value = to_jsonb(c) where key = 'follow_code';
  update udayan.settings set value = jsonb_set(value, '{follow_code}', 'false') where key = 'placeholders';
  return jsonb_build_object('ok', true, 'code', c);
end $$;

create or replace function public.udayan_o_settings(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'instagram', udayan.setting_text('instagram', ''), 'google_review', udayan.setting_text('google_review', ''),
    'whatsapp', udayan.setting_text('whatsapp', ''), 'placeholders', (select value from udayan.settings where key = 'placeholders'),
    'follow_code', udayan.setting_text('follow_code', ''),
    'attendance_coins', udayan.setting_int('attendance_coins', 10), 'welcome_coins', udayan.setting_int('welcome_coins', 20),
    'has_demo', exists (select 1 from udayan.students where demo) or exists (select 1 from udayan.leads where demo),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind, 'days', days,
        'starts', to_char(start_time, 'HH24:MI'), 'ends', to_char(end_time, 'HH24:MI')) order by sort, id), '[]') from udayan.classes where active));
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
