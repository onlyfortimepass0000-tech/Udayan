-- Udayan RPC layer. Public wrappers are udayan_* (callable via /rest/v1/rpc/udayan_*), helpers live in schema udayan.
-- All wrappers are SECURITY DEFINER; the only things a caller can reach are what these functions return.

-- ════════════════════════ helpers ════════════════════════
create or replace function udayan.ist_now() returns timestamp language sql stable as
$$ select (now() at time zone 'Asia/Kolkata') $$;

create or replace function udayan.ist_today() returns date language sql stable as
$$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function udayan.setting_int(k text, d int) returns int language sql stable as
$$ select coalesce((select (value #>> '{}')::int from udayan.settings where key = k), d) $$;

create or replace function udayan.setting_text(k text, d text) returns text language sql stable as
$$ select coalesce((select value #>> '{}' from udayan.settings where key = k), d) $$;

-- Indian mobile: 10 digits starting 6-9, no obvious fakes. Returns null when invalid.
create or replace function udayan.norm_phone(p text) returns text language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if length(d) = 12 and left(d, 2) = '91' then d := right(d, 10);
  elsif length(d) = 11 and left(d, 1) = '0' then d := right(d, 10);
  end if;
  if d !~ '^[6-9][0-9]{9}$' then return null; end if;
  if d ~ '^(.)\1{9}$' then return null; end if;                 -- 9999999999
  if d ~ '^[6-9]0{9}$' then return null; end if;                -- 9000000000
  if d in ('9876543210', '9123456789', '9812345678', '9898989898') then return null; end if;
  return d;
end $$;

create or replace function udayan.student_id(p_token text) returns bigint
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare v bigint;
begin
  select student_id into v from udayan.sessions
   where token = p_token and role = 'student' and expires_at > now();
  if v is null then raise exception 'UNAUTHORIZED'; end if;
  return v;
end $$;

create or replace function udayan.owner_check(p_token text) returns void
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  if not exists (select 1 from udayan.sessions where token = p_token and role = 'owner' and expires_at > now()) then
    raise exception 'UNAUTHORIZED';
  end if;
end $$;

create or replace function udayan.new_token() returns text language sql volatile as
$$ select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') $$;

create or replace function udayan.rand_code(n int) returns text language plpgsql volatile as $$
declare alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; out text := ''; i int;
begin
  for i in 1..n loop out := out || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
  return out;
end $$;

create or replace function udayan.hash_pin(p_pin text) returns text language sql stable as
$$ select encode(sha256(convert_to(udayan.setting_text('owner_salt', '') || p_pin, 'utf8')), 'hex') $$;

create or replace function udayan.balance(p_student bigint) returns int language sql stable as
$$ select coalesce(sum(delta), 0)::int from udayan.ledger where student_id = p_student $$;

-- level ladder: reaching `at` lifetime classes unlocks the level and pays `bonus` coins
create or replace function udayan.levels() returns jsonb language sql immutable as $$
  select '[{"at":0,"name":"Spark","bonus":0},{"at":5,"name":"Flow","bonus":25},{"at":12,"name":"Muse","bonus":40},
           {"at":25,"name":"Maestro","bonus":75},{"at":50,"name":"Virtuoso","bonus":150},{"at":100,"name":"Legend","bonus":300}]'::jsonb $$;

create or replace function udayan.level_info(n int) returns jsonb language plpgsql immutable as $$
declare cur jsonb; nxt jsonb; lv jsonb; idx int := 0; i int := 0;
begin
  for lv in select value from jsonb_array_elements(udayan.levels()) loop
    if n >= (lv->>'at')::int then cur := lv; idx := i; end if;
    i := i + 1;
  end loop;
  select value into nxt from jsonb_array_elements(udayan.levels()) with ordinality t(value, ord) where ord = idx + 2;
  return jsonb_build_object(
    'idx', idx, 'name', cur->>'name', 'at', (cur->>'at')::int,
    'next_name', nxt->>'name', 'next_at', (nxt->>'at')::int, 'next_bonus', (nxt->>'bonus')::int,
    'progress', case when nxt is null then 1
                     else round(((n - (cur->>'at')::int)::numeric / ((nxt->>'at')::int - (cur->>'at')::int)), 3) end);
end $$;

-- consecutive weeks (Mon-start) with at least one class; the current week may still be empty
create or replace function udayan.week_streak(p_student bigint) returns int language plpgsql stable as $$
declare cur date := date_trunc('week', udayan.ist_today())::date; streak int := 0; has boolean;
begin
  if not exists (select 1 from udayan.attendance where student_id = p_student and day >= cur) then cur := cur - 7; end if;
  loop
    select exists (select 1 from udayan.attendance where student_id = p_student and day >= cur and day < cur + 7) into has;
    exit when not has;
    streak := streak + 1; cur := cur - 7;
  end loop;
  return streak;
end $$;

-- is this class open for attendance right now? (schedule + early window, or a manual owner override)
create or replace function udayan.class_status(p_class_id bigint) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare
  c udayan.classes%rowtype;
  n timestamp := udayan.ist_now();
  d date := n::date;
  early int := udayan.setting_int('early_window_min', 10);
  sched boolean; s_ts timestamp; e_ts timestamp; o_ts timestamp;
  ov_open boolean; ov_closed boolean; st text; until_ts timestamp;
begin
  select * into c from udayan.classes where id = p_class_id;
  if not found then return jsonb_build_object('state', 'none'); end if;
  sched := extract(dow from d)::int = any (c.days);
  s_ts := d + c.start_time; e_ts := d + c.end_time; o_ts := s_ts - make_interval(mins => early);
  select exists (select 1 from udayan.session_overrides where class_id = c.id and mode = 'open'   and now() between opens_at and closes_at),
         exists (select 1 from udayan.session_overrides where class_id = c.id and mode = 'closed' and now() between opens_at and closes_at)
    into ov_open, ov_closed;
  if ov_closed then st := case when sched then 'ended' else 'none' end;
  elsif ov_open then
    st := 'live';
    select max(closes_at) at time zone 'Asia/Kolkata' into until_ts from udayan.session_overrides
     where class_id = c.id and mode = 'open' and now() between opens_at and closes_at;
  elsif sched and n between o_ts and e_ts then st := 'live'; until_ts := e_ts;
  elsif sched and n < o_ts then st := 'upcoming';
  elsif sched then st := 'ended';
  else st := 'none';
  end if;
  return jsonb_build_object('state', st, 'scheduled', sched, 'override', ov_open,
    'starts', to_char(c.start_time, 'HH24:MI'), 'ends', to_char(c.end_time, 'HH24:MI'),
    'until', case when until_ts is not null then to_char(until_ts, 'HH24:MI') end);
end $$;

create or replace function udayan.ig_url() returns text language sql stable as
$$ select 'https://instagram.com/' || udayan.setting_text('instagram', '') $$;

-- ════════════════════════ public (no login) ════════════════════════
create or replace function public.udayan_ping() returns jsonb
language sql stable security definer set search_path = udayan, pg_temp as
$$ select jsonb_build_object('ok', true, 'time', now(), 'classes', (select count(*) from udayan.classes where active)) $$;

create or replace function public.udayan_public_info() returns jsonb
language sql stable security definer set search_path = udayan, pg_temp as $$
  select jsonb_build_object(
    'ok', true,
    'studio', udayan.setting_text('studio_name', 'Udayan'),
    'instagram', udayan.setting_text('instagram', ''),
    'whatsapp', udayan.setting_text('whatsapp', ''),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind, 'days', days,
                  'starts', to_char(start_time, 'HH24:MI'), 'ends', to_char(end_time, 'HH24:MI')) order by sort, id), '[]')
                  from udayan.classes where active));
$$;

create or replace function public.udayan_student_login(p_phone text, p_name text default null, p_class_ids bigint[] default null)
returns jsonb language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare ph text := udayan.norm_phone(p_phone); s udayan.students%rowtype; nm text; tok text; is_new boolean := false;
begin
  if ph is null then return jsonb_build_object('ok', false, 'error', 'BAD_PHONE', 'message', 'Please enter a valid 10-digit mobile number.'); end if;
  select * into s from udayan.students where phone = ph;
  if not found then
    nm := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
    if nm = '' then return jsonb_build_object('ok', false, 'error', 'NEW_STUDENT', 'message', 'Welcome! Tell us your name to get started.'); end if;
    if length(nm) < 2 or length(nm) > 60 then return jsonb_build_object('ok', false, 'error', 'BAD_NAME', 'message', 'Please enter your name (2–60 letters).'); end if;
    insert into udayan.students (phone, name) values (ph, nm) returning * into s;
    is_new := true;
    insert into udayan.enrollments (student_id, class_id)
      select s.id, c.id from udayan.classes c where c.active and c.id = any (coalesce(p_class_ids, '{}'));
    if udayan.setting_int('welcome_coins', 20) > 0 then
      insert into udayan.ledger (student_id, delta, reason, label)
      values (s.id, udayan.setting_int('welcome_coins', 20), 'welcome', 'Welcome to Udayan');
    end if;
  end if;
  delete from udayan.sessions where expires_at < now();
  tok := udayan.new_token();
  insert into udayan.sessions (token, role, student_id, expires_at) values (tok, 'student', s.id, now() + interval '120 days');
  update udayan.students set last_seen = now() where id = s.id;
  return jsonb_build_object('ok', true, 'token', tok, 'is_new', is_new, 'name', s.name);
end $$;

create or replace function public.udayan_show_info(p_code text) returns jsonb
language sql stable security definer set search_path = udayan, pg_temp as $$
  select coalesce(
    (select jsonb_build_object('ok', true, 'found', true, 'artist', a.name, 'style', a.style, 'show', s.title,
              'kind', s.kind, 'date', s.show_date, 'instagram', udayan.setting_text('instagram', ''),
              'whatsapp', udayan.setting_text('whatsapp', ''))
       from udayan.artists a join udayan.shows s on s.id = a.show_id
      where a.code = upper(btrim(coalesce(p_code, ''))) and s.deleted_at is null),
    jsonb_build_object('ok', true, 'found', false, 'kind', 'music', 'instagram', udayan.setting_text('instagram', ''),
                       'whatsapp', udayan.setting_text('whatsapp', '')));
$$;

-- the show-night capture: name + phone, attributed to the musician whose link/QR was scanned
create or replace function public.udayan_capture(p_code text, p_name text, p_phone text,
                                                 p_answers jsonb default null, p_result text default null, p_consent boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare
  ph text := udayan.norm_phone(p_phone);
  nm text := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
  a udayan.artists%rowtype; sh udayan.shows%rowtype; l_id bigint; existed boolean; ins bigint;
begin
  if length(nm) < 2 or length(nm) > 60 then
    return jsonb_build_object('ok', false, 'error', 'BAD_NAME', 'message', 'Please enter your name.');
  end if;
  if ph is null then
    return jsonb_build_object('ok', false, 'error', 'BAD_PHONE', 'message', 'Please enter a valid 10-digit mobile number.');
  end if;
  select * into a from udayan.artists where code = upper(btrim(coalesce(p_code, '')));
  if found then select * into sh from udayan.shows where id = a.show_id and deleted_at is null; end if;
  select id into l_id from udayan.leads where phone = ph;
  existed := l_id is not null;
  if not existed then
    insert into udayan.leads (phone, name, first_artist_id, consent_at)
    values (ph, nm, case when sh.id is not null then a.id end, case when p_consent then now() end) returning id into l_id;
  else
    update udayan.leads set consent_at = coalesce(consent_at, case when p_consent then now() end) where id = l_id;
  end if;
  insert into udayan.lead_entries (lead_id, show_id, artist_id, result_key, answers)
  values (l_id, sh.id, case when sh.id is not null then a.id end, left(p_result, 40), p_answers)
  on conflict do nothing returning id into ins;
  return jsonb_build_object('ok', true, 'already', ins is null, 'new_contact', not existed,
    'is_student', exists (select 1 from udayan.students where phone = ph),
    'artist', case when sh.id is not null then a.name end, 'show', sh.title);
end $$;

-- ════════════════════════ student ════════════════════════
create or replace function public.udayan_me(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare
  sid bigint := udayan.student_id(p_token);
  s udayan.students%rowtype; n timestamp := udayan.ist_now(); today date := n::date;
  total int; bal int; classes jsonb; nxt jsonb; ren jsonb; wk date := date_trunc('week', n)::date;
  r record; off int; cand timestamp; best timestamp;
begin
  update udayan.students set last_seen = now() where id = sid;
  select * into s from udayan.students where id = sid;
  select count(*) into total from udayan.attendance where student_id = sid;
  bal := udayan.balance(sid);

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'kind', c.kind, 'days', c.days,
      'status', udayan.class_status(c.id),
      'marked', exists (select 1 from udayan.attendance a where a.student_id = sid and a.class_id = c.id and a.day = today)
    ) order by c.sort, c.id), '[]')
    into classes
    from udayan.classes c join udayan.enrollments e on e.class_id = c.id and e.student_id = sid where c.active;

  -- next scheduled session across my classes
  for r in select c.* from udayan.classes c join udayan.enrollments e on e.class_id = c.id and e.student_id = sid where c.active loop
    for off in 0..7 loop
      if extract(dow from today + off)::int = any (r.days) and ((today + off) + r.start_time) > n then
        cand := (today + off) + r.start_time;
        if best is null or cand < best then
          best := cand;
          nxt := jsonb_build_object('class_id', r.id, 'name', r.name, 'kind', r.kind, 'offset', off,
                   'starts', to_char(r.start_time, 'HH24:MI'), 'ends', to_char(r.end_time, 'HH24:MI'), 'date', (today + off));
        end if;
        exit;
      end if;
    end loop;
  end loop;

  select jsonb_build_object('id', id, 'title', title, 'cost', cost) into ren
    from udayan.rewards where kind = 'renewal' and active order by cost limit 1;

  return jsonb_build_object(
    'ok', true,
    'student', jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone, 'joined_at', s.joined_at),
    'balance', bal, 'count', total, 'level', udayan.level_info(total), 'streak', udayan.week_streak(sid),
    'week_count', (select count(*) from udayan.attendance where student_id = sid and day >= wk),
    'classes', classes, 'next', nxt,
    'renewal', ren,
    'journey_days', greatest(0, (today - (s.joined_at at time zone 'Asia/Kolkata')::date)),
    'pending_claims', (select count(*) from udayan.task_claims where student_id = sid and status = 'pending'),
    'now', to_char(n, 'YYYY-MM-DD"T"HH24:MI:SS'),
    'recent', (select coalesce(jsonb_agg(q.x order by q.at desc), '[]') from (
                select jsonb_build_object('delta', delta, 'reason', reason, 'label', label, 'at', created_at) as x, created_at as at
                  from udayan.ledger where student_id = sid order by created_at desc, id desc limit 12) q)
  );
end $$;

create or replace function public.udayan_mark_attendance(p_token text, p_class_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare
  sid bigint := udayan.student_id(p_token); st jsonb; c udayan.classes%rowtype;
  coins int := udayan.setting_int('attendance_coins', 10); ins bigint; total int; bonuses jsonb := '[]'::jsonb;
  lv jsonb; wk date := date_trunc('week', udayan.ist_today())::date; streak int; prev jsonb;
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
  prev := udayan.level_info((select count(*) from udayan.attendance where student_id = sid)::int);
  insert into udayan.attendance (student_id, class_id, day, coins) values (sid, c.id, udayan.ist_today(), coins)
    on conflict do nothing returning id into ins;
  if ins is null then return jsonb_build_object('ok', false, 'error', 'ALREADY', 'message', 'Already marked for today — see you next class!'); end if;
  insert into udayan.ledger (student_id, delta, reason, label) values (sid, coins, 'attendance', c.name);
  select count(*) into total from udayan.attendance where student_id = sid;

  for lv in select value from jsonb_array_elements(udayan.levels()) loop
    if (lv->>'at')::int = total and (lv->>'bonus')::int > 0 then
      insert into udayan.ledger (student_id, delta, reason, label) values (sid, (lv->>'bonus')::int, 'level', 'Level up: ' || (lv->>'name'));
      bonuses := bonuses || jsonb_build_object('kind', 'level', 'label', 'Level up: ' || (lv->>'name'), 'coins', (lv->>'bonus')::int);
    end if;
  end loop;
  if (select count(*) from udayan.attendance where student_id = sid and day >= wk) = 1 then
    streak := udayan.week_streak(sid);
    if streak >= 4 and streak % 4 = 0 then
      insert into udayan.ledger (student_id, delta, reason, label) values (sid, 20, 'streak', streak || '-week streak');
      bonuses := bonuses || jsonb_build_object('kind', 'streak', 'label', streak || '-week streak', 'coins', 20);
    end if;
  end if;
  return jsonb_build_object('ok', true, 'coins', coins, 'bonuses', bonuses, 'balance', udayan.balance(sid), 'count', total,
    'level', udayan.level_info(total), 'leveled_up', (udayan.level_info(total)->>'idx') <> (prev->>'idx'), 'class', c.name);
end $$;

create or replace function public.udayan_update_classes(p_token text, p_class_ids bigint[]) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  delete from udayan.enrollments where student_id = sid;
  insert into udayan.enrollments (student_id, class_id)
    select sid, c.id from udayan.classes c where c.active and c.id = any (coalesce(p_class_ids, '{}'));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.udayan_tasks(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  return jsonb_build_object('ok', true, 'instagram', udayan.setting_text('instagram', ''), 'tasks', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'title', t.title, 'description', t.description, 'coins', t.coins, 'icon', t.icon, 'verify', t.verify,
      'url', case t.url when 'ig' then udayan.ig_url() when 'review' then udayan.setting_text('google_review', '') else t.url end,
      'status', coalesce(tc.status, 'todo')) order by (tc.status is not null), t.sort, t.id), '[]')
    from udayan.tasks t left join udayan.task_claims tc on tc.task_id = t.id and tc.student_id = sid
   where t.deleted_at is null));
end $$;

create or replace function public.udayan_claim_task(p_token text, p_task_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); t udayan.tasks%rowtype; ins bigint;
begin
  select * into t from udayan.tasks where id = p_task_id and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'This task is no longer available.'); end if;
  insert into udayan.task_claims (task_id, student_id, status, decided_at)
  values (t.id, sid, case when t.verify = 'auto' then 'approved' else 'pending' end, case when t.verify = 'auto' then now() end)
  on conflict do nothing returning id into ins;
  if ins is null then return jsonb_build_object('ok', false, 'error', 'ALREADY', 'message', 'You have already sent this one.'); end if;
  if t.verify = 'auto' then
    insert into udayan.ledger (student_id, delta, reason, label) values (sid, t.coins, 'task', t.title);
  end if;
  return jsonb_build_object('ok', true, 'status', case when t.verify = 'auto' then 'approved' else 'pending' end,
    'coins', t.coins, 'balance', udayan.balance(sid));
end $$;

create or replace function public.udayan_rewards(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); bal int;
begin
  bal := udayan.balance(sid);
  return jsonb_build_object('ok', true, 'balance', bal,
    'rewards', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'description', description,
                  'cost', cost, 'kind', kind, 'icon', icon) order by sort, id), '[]') from udayan.rewards where active),
    'vouchers', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'code', r.code, 'title', w.title, 'cost', r.cost,
                  'status', r.status, 'at', r.created_at) order by r.created_at desc), '[]')
                  from udayan.redemptions r join udayan.rewards w on w.id = r.reward_id where r.student_id = sid));
end $$;

create or replace function public.udayan_redeem(p_token text, p_reward_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token); w udayan.rewards%rowtype; bal int; v_code text; tries int := 0;
begin
  perform pg_advisory_xact_lock(sid);
  select * into w from udayan.rewards where id = p_reward_id and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'This reward is no longer available.'); end if;
  bal := udayan.balance(sid);
  if bal < w.cost then
    return jsonb_build_object('ok', false, 'error', 'NOT_ENOUGH', 'message', 'You need ' || (w.cost - bal) || ' more coins for this one.');
  end if;
  loop
    v_code := 'UD-' || udayan.rand_code(5);
    exit when not exists (select 1 from udayan.redemptions r where r.code = v_code);
    tries := tries + 1; exit when tries > 20;
  end loop;
  insert into udayan.redemptions (student_id, reward_id, code, cost) values (sid, w.id, v_code, w.cost);
  insert into udayan.ledger (student_id, delta, reason, label) values (sid, -w.cost, 'redeem', w.title);
  return jsonb_build_object('ok', true, 'code', v_code, 'title', w.title, 'balance', udayan.balance(sid));
end $$;

create or replace function public.udayan_history(p_token text, p_limit int default 60) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  return jsonb_build_object('ok', true, 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('delta', delta, 'reason', reason, 'label', label, 'at', created_at) order by created_at desc, id desc), '[]')
      from (select * from udayan.ledger where student_id = sid order by created_at desc, id desc limit least(coalesce(p_limit, 60), 200)) l));
end $$;

-- ════════════════════════ owner ════════════════════════
create or replace function public.udayan_owner_login(p_pin text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare fails int; tok text;
begin
  select count(*) into fails from udayan.owner_attempts where ok = false and at > now() - interval '10 minutes';
  if fails >= 5 then
    return jsonb_build_object('ok', false, 'error', 'LOCKED', 'message', 'Too many wrong attempts. Try again in 10 minutes.');
  end if;
  if coalesce(p_pin, '') <> '' and udayan.hash_pin(p_pin) = udayan.setting_text('owner_pin_hash', '') then
    insert into udayan.owner_attempts (ok) values (true);
    delete from udayan.owner_attempts where ok = false;
    delete from udayan.sessions where expires_at < now();
    tok := udayan.new_token();
    insert into udayan.sessions (token, role, expires_at) values (tok, 'owner', now() + interval '24 hours');
    return jsonb_build_object('ok', true, 'token', tok, 'default_pin', udayan.hash_pin('1234') = udayan.setting_text('owner_pin_hash', ''));
  end if;
  insert into udayan.owner_attempts (ok) values (false);
  return jsonb_build_object('ok', false, 'error', 'WRONG_PIN', 'message', 'That PIN is not right.', 'left', greatest(0, 4 - fails));
end $$;

create or replace function public.udayan_o_pin_change(p_token text, p_old text, p_new text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  if udayan.hash_pin(coalesce(p_old, '')) <> udayan.setting_text('owner_pin_hash', '') then
    return jsonb_build_object('ok', false, 'error', 'WRONG_PIN', 'message', 'Current PIN is not right.');
  end if;
  if coalesce(p_new, '') !~ '^[0-9]{4,8}$' then
    return jsonb_build_object('ok', false, 'error', 'BAD_PIN', 'message', 'New PIN must be 4 to 8 digits.');
  end if;
  update udayan.settings set value = to_jsonb(udayan.hash_pin(p_new)) where key = 'owner_pin_hash';
  return jsonb_build_object('ok', true);
end $$;

-- attendance for a day (default today): every class that day, with who marked and when
create or replace function public.udayan_o_attendance(p_token text, p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare d date := coalesce(p_day, udayan.ist_today()); today date := udayan.ist_today();
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true, 'day', d, 'is_today', d = today, 'now', to_char(udayan.ist_now(), 'HH24:MI'),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'kind', c.kind, 'starts', to_char(c.start_time, 'HH24:MI'), 'ends', to_char(c.end_time, 'HH24:MI'),
        'enrolled', (select count(*) from udayan.enrollments e where e.class_id = c.id),
        'status', case when d = today then udayan.class_status(c.id) end,
        'attendees', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'time', to_char(a.marked_at at time zone 'Asia/Kolkata', 'HH24:MI')) order by a.marked_at), '[]')
                        from udayan.attendance a join udayan.students s on s.id = a.student_id where a.class_id = c.id and a.day = d)
      ) order by c.start_time, c.id), '[]')
      from udayan.classes c
     where (c.active and extract(dow from d)::int = any (c.days))
        or exists (select 1 from udayan.attendance a where a.class_id = c.id and a.day = d)),
    'pending_claims', (select count(*) from udayan.task_claims where status = 'pending'),
    'pending_vouchers', (select count(*) from udayan.redemptions where status = 'pending'));
end $$;

create or replace function public.udayan_o_session(p_token text, p_class_id bigint, p_action text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare c udayan.classes%rowtype; dur interval;
begin
  perform udayan.owner_check(p_token);
  select * into c from udayan.classes where id = p_class_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE'); end if;
  dur := greatest(c.end_time - c.start_time, interval '60 minutes');
  update udayan.session_overrides set closes_at = now() - interval '1 second' where class_id = c.id and now() between opens_at and closes_at;
  if p_action = 'open' then
    insert into udayan.session_overrides (class_id, opens_at, closes_at, mode) values (c.id, now(), now() + dur, 'open');
  elsif p_action = 'close' then
    insert into udayan.session_overrides (class_id, opens_at, closes_at, mode)
    values (c.id, now(), (((udayan.ist_today() + 1)::timestamp) at time zone 'Asia/Kolkata'), 'closed');
  end if;
  return jsonb_build_object('ok', true, 'status', udayan.class_status(c.id));
end $$;

create or replace function public.udayan_o_tasks(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true, 'instagram', udayan.setting_text('instagram', ''),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'description', t.description, 'coins', t.coins,
                'icon', t.icon, 'verify', t.verify, 'url', t.url,
                'done', (select count(*) from udayan.task_claims c where c.task_id = t.id and c.status = 'approved'),
                'pending', (select count(*) from udayan.task_claims c where c.task_id = t.id and c.status = 'pending')) order by t.sort, t.id), '[]')
               from udayan.tasks t where t.deleted_at is null),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'task', t.title, 'coins', t.coins, 'student', s.name, 'phone', s.phone, 'at', c.created_at, 'demo', s.demo) order by c.created_at), '[]')
                 from udayan.task_claims c join udayan.tasks t on t.id = c.task_id join udayan.students s on s.id = c.student_id where c.status = 'pending'));
end $$;

create or replace function public.udayan_o_task_add(p_token text, p_title text, p_description text, p_coins int,
                                                    p_url text default null, p_verify text default 'owner', p_icon text default 'spark') returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare id bigint; ti text := btrim(coalesce(p_title, '')); u text := nullif(btrim(coalesce(p_url, '')), '');
begin
  perform udayan.owner_check(p_token);
  if length(ti) < 3 or length(ti) > 80 then return jsonb_build_object('ok', false, 'message', 'Give the task a short title (3–80 characters).'); end if;
  if p_coins is null or p_coins < 1 or p_coins > 500 then return jsonb_build_object('ok', false, 'message', 'Coins must be between 1 and 500.'); end if;
  if u is not null and u !~* '^https?://' then u := 'https://' || u; end if;
  insert into udayan.tasks (title, description, coins, url, verify, icon, sort)
  values (ti, left(nullif(btrim(coalesce(p_description, '')), ''), 200), p_coins, left(u, 300),
          case when p_verify = 'auto' then 'auto' else 'owner' end, coalesce(nullif(p_icon, ''), 'spark'),
          coalesce((select max(sort) from udayan.tasks), 0) + 1) returning tasks.id into id;
  return jsonb_build_object('ok', true, 'id', id);
end $$;

create or replace function public.udayan_o_task_delete(p_token text, p_task_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  update udayan.tasks set deleted_at = now() where id = p_task_id and deleted_at is null;
  delete from udayan.task_claims where task_id = p_task_id and status = 'pending';
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.udayan_o_claim_decide(p_token text, p_claim_id bigint, p_approve boolean) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare c udayan.task_claims%rowtype; t udayan.tasks%rowtype;
begin
  perform udayan.owner_check(p_token);
  select * into c from udayan.task_claims where id = p_claim_id and status = 'pending' for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Already handled.'); end if;
  select * into t from udayan.tasks where id = c.task_id;
  update udayan.task_claims set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now() where id = c.id;
  if p_approve then
    insert into udayan.ledger (student_id, delta, reason, label) values (c.student_id, t.coins, 'task', t.title);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.udayan_o_vouchers(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true, 'vouchers', (
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'code', r.code, 'reward', w.title, 'kind', w.kind, 'cost', r.cost, 'status', r.status,
             'student', s.name, 'phone', s.phone, 'demo', s.demo, 'at', r.created_at, 'given_at', r.given_at) order by (r.status = 'pending') desc, r.created_at desc), '[]')
      from udayan.redemptions r join udayan.rewards w on w.id = r.reward_id join udayan.students s on s.id = r.student_id));
end $$;

create or replace function public.udayan_o_voucher_give(p_token text, p_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  update udayan.redemptions set status = 'given', given_at = now() where id = p_id and status = 'pending';
  return jsonb_build_object('ok', true);
end $$;

-- student data: who is thriving, who is slipping away (the year-2 problem)
create or replace function public.udayan_o_students(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare today date := udayan.ist_today(); wk date := date_trunc('week', udayan.ist_now())::date;
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'kpi', jsonb_build_object(
      'students', (select count(*) from udayan.students),
      'active', (select count(distinct student_id) from udayan.attendance where day > today - 14),
      'slipping', (select count(*) from udayan.students s where s.joined_at < now() - interval '14 days'
                     and not exists (select 1 from udayan.attendance a where a.student_id = s.id and a.day > today - 14)),
      'new30', (select count(*) from udayan.students where joined_at > now() - interval '30 days'),
      'classes_week', (select count(*) from udayan.attendance where day >= wk),
      'classes_month', (select count(*) from udayan.attendance where day > today - 30),
      'coins_issued', (select coalesce(sum(delta), 0) from udayan.ledger where delta > 0),
      'coins_redeemed', (select coalesce(-sum(delta), 0) from udayan.ledger where reason = 'redeem'),
      'vouchers_pending', (select count(*) from udayan.redemptions where status = 'pending')),
    'weekly', (select coalesce(jsonb_agg(jsonb_build_object('week', to_char(w, 'DD Mon'), 'count',
                 (select count(*) from udayan.attendance where day >= w and day < w + 7)) order by w), '[]')
                 from (select (wk - 7 * g)::date as w from generate_series(0, 7) g) t),
    'by_class', (select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'kind', c.kind, 'count',
                  (select count(*) from udayan.attendance a where a.class_id = c.id and a.day > today - 30)) order by c.sort), '[]')
                  from udayan.classes c where c.active),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'phone', x.phone, 'demo', x.demo,
        'joined', x.joined_at, 'total', x.total, 'last30', x.last30, 'last_day', x.last_day, 'balance', x.bal, 'classes', x.classes,
        'status', case when x.last_day is null and x.joined_at > now() - interval '14 days' then 'new'
                       when x.last_day >= today - 14 then 'active' else 'slipping' end)
        order by x.last_day desc nulls last, x.joined_at desc), '[]')
      from (select s.id, s.name, s.phone, s.demo, s.joined_at,
              (select count(*) from udayan.attendance a where a.student_id = s.id) as total,
              (select count(*) from udayan.attendance a where a.student_id = s.id and a.day > today - 30) as last30,
              (select max(day) from udayan.attendance a where a.student_id = s.id) as last_day,
              udayan.balance(s.id) as bal,
              (select string_agg(c.name, ', ' order by c.sort) from udayan.enrollments e join udayan.classes c on c.id = e.class_id where e.student_id = s.id) as classes
            from udayan.students s) x));
end $$;

-- crowd data: which musician brought how many contacts
create or replace function public.udayan_o_crowd(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'totals', jsonb_build_object(
      'contacts', (select count(*) from udayan.leads),
      'entries', (select count(*) from udayan.lead_entries),
      'students_matched', (select count(*) from udayan.leads l where exists (select 1 from udayan.students s where s.phone = l.phone)),
      'consented', (select count(*) from udayan.leads where consent_at is not null)),
    'shows', (select coalesce(jsonb_agg(jsonb_build_object('id', sh.id, 'title', sh.title, 'date', sh.show_date, 'kind', sh.kind, 'demo', sh.demo,
        'total', (select count(*) from udayan.lead_entries e where e.show_id = sh.id),
        'artists', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'style', a.style, 'code', a.code,
            'count', (select count(*) from udayan.lead_entries e where e.artist_id = a.id),
            'new_count', (select count(*) from udayan.leads l where l.first_artist_id = a.id),
            'students', (select count(*) from udayan.lead_entries e join udayan.leads l on l.id = e.lead_id
                           where e.artist_id = a.id and exists (select 1 from udayan.students s where s.phone = l.phone))
          ) order by (select count(*) from udayan.lead_entries e where e.artist_id = a.id) desc, a.id), '[]')
          from udayan.artists a where a.show_id = sh.id)) order by sh.created_at desc), '[]')
        from udayan.shows sh where sh.deleted_at is null));
end $$;

create or replace function public.udayan_o_leads(p_token text, p_q text default null, p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'total', (select count(*) from udayan.leads l where q is null or l.name ilike '%' || q || '%' or l.phone like '%' || q || '%'),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'phone', x.phone, 'demo', x.demo, 'artist', x.artist, 'show', x.show,
                'result', x.result_key, 'at', x.at, 'student', x.is_student) order by x.at desc), '[]')
              from (select l.name, l.phone, l.demo, l.first_seen_at as at,
                           (select a.name from udayan.artists a where a.id = l.first_artist_id) as artist,
                           (select s.title from udayan.lead_entries e join udayan.shows s on s.id = e.show_id where e.lead_id = l.id order by e.created_at limit 1) as show,
                           (select e.result_key from udayan.lead_entries e where e.lead_id = l.id order by e.created_at desc limit 1) as result_key,
                           exists (select 1 from udayan.students s where s.phone = l.phone) as is_student
                      from udayan.leads l where q is null or l.name ilike '%' || q || '%' or l.phone like '%' || q || '%'
                     order by l.first_seen_at desc limit least(coalesce(p_limit, 50), 200) offset greatest(coalesce(p_offset, 0), 0)) x));
end $$;

create or replace function public.udayan_o_show_create(p_token text, p_title text, p_date date, p_kind text, p_artists text[]) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint; nm text; v_code text; tries int;
begin
  perform udayan.owner_check(p_token);
  if length(btrim(coalesce(p_title, ''))) < 3 then return jsonb_build_object('ok', false, 'message', 'Give the show a name.'); end if;
  insert into udayan.shows (title, show_date, kind) values (left(btrim(p_title), 80), p_date, case when p_kind = 'art' then 'art' else 'music' end) returning id into sid;
  foreach nm in array coalesce(p_artists, '{}') loop
    nm := btrim(coalesce(nm, ''));
    continue when nm = '';
    tries := 0;
    loop
      v_code := udayan.rand_code(6);
      exit when not exists (select 1 from udayan.artists a where a.code = v_code) or tries > 20;
      tries := tries + 1;
    end loop;
    insert into udayan.artists (show_id, name, code) values (sid, left(nm, 60), v_code);
  end loop;
  return jsonb_build_object('ok', true, 'id', sid);
end $$;

create or replace function public.udayan_o_artist_add(p_token text, p_show_id bigint, p_name text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare v_code text; tries int := 0; nm text := btrim(coalesce(p_name, ''));
begin
  perform udayan.owner_check(p_token);
  if nm = '' then return jsonb_build_object('ok', false, 'message', 'Enter the musician''s name.'); end if;
  if not exists (select 1 from udayan.shows where id = p_show_id and deleted_at is null) then return jsonb_build_object('ok', false, 'message', 'Show not found.'); end if;
  loop
    v_code := udayan.rand_code(6);
    exit when not exists (select 1 from udayan.artists a where a.code = v_code) or tries > 20;
    tries := tries + 1;
  end loop;
  insert into udayan.artists (show_id, name, code) values (p_show_id, left(nm, 60), v_code);
  return jsonb_build_object('ok', true, 'code', v_code);
end $$;

create or replace function public.udayan_o_show_delete(p_token text, p_show_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  update udayan.shows set deleted_at = now() where id = p_show_id;
  return jsonb_build_object('ok', true);
end $$;

-- settings: timetable + social links
create or replace function public.udayan_o_settings(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'instagram', udayan.setting_text('instagram', ''), 'google_review', udayan.setting_text('google_review', ''),
    'whatsapp', udayan.setting_text('whatsapp', ''), 'placeholders', (select value from udayan.settings where key = 'placeholders'),
    'attendance_coins', udayan.setting_int('attendance_coins', 10), 'welcome_coins', udayan.setting_int('welcome_coins', 20),
    'has_demo', exists (select 1 from udayan.students where demo) or exists (select 1 from udayan.leads where demo),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'kind', kind, 'days', days,
        'starts', to_char(start_time, 'HH24:MI'), 'ends', to_char(end_time, 'HH24:MI')) order by sort, id), '[]') from udayan.classes where active));
end $$;

create or replace function public.udayan_o_social_save(p_token text, p_instagram text, p_google_review text, p_whatsapp text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare ig text := regexp_replace(btrim(coalesce(p_instagram, '')), '^(https?://)?(www\.)?instagram\.com/|^@|/$', '', 'gi');
        ph text := regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'); ph_old jsonb;
begin
  perform udayan.owner_check(p_token);
  if ig <> '' and ig !~ '^[A-Za-z0-9._]{1,30}$' then return jsonb_build_object('ok', false, 'message', 'That Instagram handle looks off — letters, numbers, dots and underscores only.'); end if;
  if length(ph) = 10 then ph := '91' || ph; end if;
  if ph <> '' and ph !~ '^[0-9]{11,13}$' then return jsonb_build_object('ok', false, 'message', 'WhatsApp number should be 10 digits.'); end if;
  if ig <> '' then
    update udayan.settings set value = to_jsonb(ig) where key = 'instagram';
    update udayan.settings set value = jsonb_set(value, '{instagram}', 'false') where key = 'placeholders';
  end if;
  if btrim(coalesce(p_google_review, '')) ~* '^https?://' then
    update udayan.settings set value = to_jsonb(btrim(p_google_review)) where key = 'google_review';
    update udayan.settings set value = jsonb_set(value, '{google_review}', 'false') where key = 'placeholders';
  end if;
  if ph <> '' then update udayan.settings set value = to_jsonb(ph) where key = 'whatsapp'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.udayan_o_class_save(p_token text, p_id bigint, p_name text, p_kind text, p_days smallint[], p_start time, p_end time) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare nm text := btrim(coalesce(p_name, ''));
begin
  perform udayan.owner_check(p_token);
  if length(nm) < 2 then return jsonb_build_object('ok', false, 'message', 'Give the class a name.'); end if;
  if p_days is null or cardinality(p_days) = 0 then return jsonb_build_object('ok', false, 'message', 'Pick at least one day.'); end if;
  if p_start is null or p_end is null or p_end <= p_start then return jsonb_build_object('ok', false, 'message', 'End time must be after start time.'); end if;
  if p_id is null then
    insert into udayan.classes (name, kind, days, start_time, end_time, sort)
    values (left(nm, 60), case when p_kind in ('art', 'music', 'dance') then p_kind else 'art' end, p_days, p_start, p_end,
            coalesce((select max(sort) from udayan.classes), 0) + 1);
  else
    update udayan.classes set name = left(nm, 60), kind = case when p_kind in ('art', 'music', 'dance') then p_kind else kind end,
           days = p_days, start_time = p_start, end_time = p_end where id = p_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.udayan_o_class_remove(p_token text, p_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  update udayan.classes set active = false where id = p_id;     -- archived, history is kept
  return jsonb_build_object('ok', true);
end $$;

-- ════════════════════════ sample data (owner-only, fully removable) ════════════════════════
create or replace function public.udayan_o_demo_clear(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  delete from udayan.students where demo;          -- cascades: enrollments, attendance, ledger, claims, redemptions, sessions
  delete from udayan.leads where demo;             -- cascades: lead_entries
  delete from udayan.shows where demo;             -- cascades: artists
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.udayan_o_demo_load(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare
  names text[] := array['Aarav Shah','Diya Mehta','Kabir Joshi','Anaya Desai','Vihaan Patel','Myra Kulkarni','Reyansh Nair','Ira Sharma',
    'Advait Rao','Saanvi Iyer','Arjun Gupta','Kiara Bose','Ishaan Verma','Meera Pillai','Dev Malhotra','Tara Kapoor','Rohan Deshmukh',
    'Navya Reddy','Aditya Menon','Zara Khan','Yash Thakur','Anika Jain','Veer Chauhan','Riya Banerjee','Krish Agarwal','Pari Sethi',
    'Neel Parekh','Aisha Qureshi','Om Bhatt','Sia Naidu'];
  lead_names text[] := array['Aman','Bhavna','Chirag','Dipti','Esha','Farhan','Gauri','Harsh','Isha','Jay','Komal','Lakshmi','Manish','Nisha',
    'Omkar','Pooja','Qasim','Rahul','Sneha','Tanvi','Uday','Vidya','Wasim','Yamini','Zubin','Anjali','Bunty','Charu','Deepak','Ekta'];
  last_names text[] := array['Shah','Mehta','Joshi','Patil','Naik','Rane','Gupta','Sawant','Pandey','Jain','Khan','Das','Menon','Rao','Kamat'];
  cls bigint[]; c udayan.classes%rowtype; sid bigint; i int; w int; d date; today date := udayan.ist_today();
  profile text; p numeric; start_wk int; end_wk int; total int; join_d date; k int; enrolled bigint[]; sh bigint; a_ids bigint[]; aid bigint;
  counts int[] := array[31, 22, 14, 8]; styles text[] := array['Soulful acoustic', 'Indie & jazz', 'Bollywood unplugged', 'Classical fusion'];
  artist_names text[] := array['Rohan Kapoor', 'Mira & the Strings', 'Sahil Anand', 'Tanmay Raag'];
  lid bigint; n int; t_ig bigint; t_rev bigint; reward_candle bigint; reward_fee bigint;
begin
  perform udayan.owner_check(p_token);
  if exists (select 1 from udayan.students where demo) then return jsonb_build_object('ok', true, 'already', true); end if;
  select array_agg(id order by sort) into cls from udayan.classes where active;
  if cls is null then return jsonb_build_object('ok', false, 'message', 'Add at least one class first.'); end if;
  select id into t_ig from udayan.tasks where deleted_at is null order by sort limit 1;
  select id into reward_candle from udayan.rewards where active and kind = 'product' order by cost limit 1;
  select id into reward_fee from udayan.rewards where active and kind = 'fee' order by cost limit 1;

  for i in 1..array_length(names, 1) loop
    profile := case when i <= 17 then 'active' when i <= 25 then 'slipping' else 'new' end;
    start_wk := case profile when 'active' then 9 - (i % 4) * 2 when 'slipping' then 9 else 1 end;
    end_wk   := case profile when 'active' then 0 when 'slipping' then 3 + (i % 4) else 0 end;
    p := case profile when 'active' then 0.85 - (i % 3) * 0.1 when 'slipping' then 0.7 else 0.9 end;
    join_d := today - (start_wk * 7 + 2 + (i % 5));
    insert into udayan.students (phone, name, joined_at, last_seen, demo)
    values ('61000' || lpad(i::text, 5, '0'), names[i], (join_d::timestamp at time zone 'Asia/Kolkata'), now(), true) returning id into sid;
    -- 1–3 enrolled classes
    enrolled := array[cls[1 + (i % array_length(cls, 1))]];
    if i % 3 = 0 then enrolled := enrolled || cls[1 + ((i + 3) % array_length(cls, 1))]; end if;
    enrolled := (select array_agg(distinct e) from unnest(enrolled) e);
    insert into udayan.enrollments (student_id, class_id) select sid, unnest(enrolled);
    insert into udayan.ledger (student_id, delta, reason, label, created_at) values (sid, 20, 'welcome', 'Welcome to Udayan', join_d::timestamp at time zone 'Asia/Kolkata');
    total := 0;
    for w in reverse start_wk..end_wk loop
      for k in 1..array_length(enrolled, 1) loop
        select * into c from udayan.classes where id = enrolled[k];
        d := (date_trunc('week', today)::date - 7 * w) + ((c.days[1] + 6) % 7);
        continue when d > today or d < join_d or random() > p;
        insert into udayan.attendance (student_id, class_id, day, marked_at, coins)
        values (sid, c.id, d, (d + c.start_time + interval '3 minutes') at time zone 'Asia/Kolkata', 10) on conflict do nothing;
        if found then
          total := total + 1;
          insert into udayan.ledger (student_id, delta, reason, label, created_at)
          values (sid, 10, 'attendance', c.name, (d + c.start_time + interval '3 minutes') at time zone 'Asia/Kolkata');
          if total in (5, 12, 25) then
            insert into udayan.ledger (student_id, delta, reason, label, created_at)
            values (sid, case total when 5 then 25 when 12 then 40 else 75 end, 'level', 'Level up', (d + c.start_time + interval '3 minutes') at time zone 'Asia/Kolkata');
          end if;
        end if;
      end loop;
    end loop;
    -- a few students completed the social tasks
    if i % 4 = 0 and t_ig is not null then
      insert into udayan.task_claims (task_id, student_id, status, decided_at) values (t_ig, sid, 'approved', now()) on conflict do nothing;
      insert into udayan.ledger (student_id, delta, reason, label) select sid, coins, 'task', title from udayan.tasks where id = t_ig;
    elsif i in (2, 6, 9) and t_ig is not null then
      insert into udayan.task_claims (task_id, student_id, status) values (t_ig, sid, 'pending') on conflict do nothing;
    end if;
    -- two pending vouchers on the busiest students
    if i in (1, 3) and reward_candle is not null then
      if udayan.balance(sid) < 150 then
        insert into udayan.ledger (student_id, delta, reason, label) values (sid, 160, 'task', 'Referral bonus');
      end if;
      insert into udayan.redemptions (student_id, reward_id, code, cost, status)
      values (sid, reward_candle, 'UD-DEMO' || i, 150, 'pending');
      insert into udayan.ledger (student_id, delta, reason, label) values (sid, -150, 'redeem', 'Scented candle');
    end if;
  end loop;

  -- a past show night with 4 musicians
  insert into udayan.shows (title, show_date, kind, demo, created_at)
  values ('Sample · Sunday Sunset Sessions', today - 12, 'music', true, now() - interval '12 days') returning id into sh;
  a_ids := '{}';
  for i in 1..4 loop
    insert into udayan.artists (show_id, name, style, code, created_at) values (sh, artist_names[i], styles[i], 'DEMO' || lpad(i::text, 2, '0'), now() - interval '12 days') returning id into aid;
    a_ids := a_ids || aid;
  end loop;
  n := 0;
  for i in 1..4 loop
    for k in 1..counts[i] loop
      n := n + 1;
      insert into udayan.leads (phone, name, first_artist_id, first_seen_at, consent_at, demo)
      values ('62000' || lpad(n::text, 5, '0'), lead_names[1 + (n % array_length(lead_names, 1))] || ' ' || last_names[1 + ((n * 7) % array_length(last_names, 1))],
              a_ids[i], now() - interval '12 days' + (n || ' minutes')::interval, now() - interval '12 days', true) returning id into lid;
      insert into udayan.lead_entries (lead_id, show_id, artist_id, result_key, created_at)
      values (lid, sh, a_ids[i], (array['dreamer', 'groover', 'storyteller', 'rebel', 'romantic'])[1 + (n % 5)], now() - interval '12 days' + (n || ' minutes')::interval);
    end loop;
  end loop;
  return jsonb_build_object('ok', true);
end $$;

-- ════════════════════════ grants ════════════════════════
revoke all on all functions in schema udayan from public;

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
