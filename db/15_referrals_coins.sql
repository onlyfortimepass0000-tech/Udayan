-- 15: friend referrals (code → referrer paid when the friend's first class is confirmed final), owner give/take coins, owner edits interests.

alter table udayan.students add column if not exists referral_code  text;
alter table udayan.students add column if not exists referred_by    bigint references udayan.students(id) on delete set null;
alter table udayan.students add column if not exists referral_state text;   -- waiting | paid | over_limit | removed
alter table udayan.students add column if not exists referral_paid_at timestamptz;
create unique index if not exists students_referral_code_key on udayan.students (referral_code);
create index if not exists students_referred_by_idx on udayan.students (referred_by);

insert into udayan.settings (key, value) values ('referral_coins', '125'), ('referral_max', '2') on conflict (key) do nothing;

create or replace function udayan.new_ref_code() returns text language plpgsql volatile as $$
declare chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := 'UD';
    for i in 1..5 loop c := c || substr(chars, 1 + floor(random() * length(chars))::int, 1); end loop;
    exit when not exists (select 1 from udayan.students where referral_code = c);
  end loop;
  return c;
end $$;

create or replace function udayan.students_ref_code() returns trigger language plpgsql as $$
begin if new.referral_code is null then new.referral_code := udayan.new_ref_code(); end if; return new; end $$;
drop trigger if exists students_ref_code_trg on udayan.students;
create trigger students_ref_code_trg before insert on udayan.students for each row execute function udayan.students_ref_code();
update udayan.students set referral_code = udayan.new_ref_code() where referral_code is null;

-- pays the referrer once, on the friend's first Confirm final
create or replace function udayan.pay_referral(p_sid bigint) returns void
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare s udayan.students%rowtype; r udayan.students%rowtype; coins int := udayan.setting_int('referral_coins', 125); mx int := udayan.setting_int('referral_max', 2);
begin
  select * into s from udayan.students where id = p_sid for update;
  if not found or s.referral_state is distinct from 'waiting' or s.referred_by is null then return; end if;
  select * into r from udayan.students where id = s.referred_by;
  if not found or r.status <> 'active' or (select count(*) from udayan.students where referred_by = r.id and referral_state = 'paid') >= mx then
    update udayan.students set referral_state = 'over_limit' where id = s.id; return;
  end if;
  insert into udayan.ledger (student_id, delta, reason, label) values (r.id, coins, 'referral', 'Referral: ' || s.name);
  update udayan.students set referral_state = 'paid', referral_paid_at = now() where id = s.id;
end $$;

do $$
declare def text; new text;
begin
  def := pg_get_functiondef('public.udayan_a_finalize(text,bigint,bigint,date)'::regprocedure);
  new := replace(def, 'paid := udayan.award_attendance(p_student_id, p_class_id);', 'paid := udayan.award_attendance(p_student_id, p_class_id);' || E'\n  perform udayan.pay_referral(p_student_id);');
  if new = def then raise exception 'udayan_a_finalize rewrite did not apply'; end if;
  execute new;
end $$;

-- sign-in: a brand-new number may carry a friend's code
drop function if exists public.udayan_student_login(text, text, bigint[], text[]);
create or replace function public.udayan_student_login(p_phone text, p_name text default null, p_class_ids bigint[] default null, p_kinds text[] default null, p_ref_code text default null)
returns jsonb language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare ph text := udayan.norm_phone(p_phone); s udayan.students%rowtype; nm text; tok text; is_new boolean := false; need boolean := udayan.setting_text('approval_required', 'true') <> 'false';
  rc text := upper(btrim(coalesce(p_ref_code, ''))); refid bigint;
begin
  if ph is null then return jsonb_build_object('ok', false, 'error', 'BAD_PHONE', 'message', 'Please enter a valid 10-digit mobile number.'); end if;
  select * into s from udayan.students where phone = ph;
  if not found then
    nm := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
    if nm = '' then return jsonb_build_object('ok', false, 'error', 'NEW_STUDENT', 'message', 'Welcome! Tell us your name to get started.'); end if;
    if length(nm) < 2 or length(nm) > 60 then return jsonb_build_object('ok', false, 'error', 'BAD_NAME', 'message', 'Please enter your name (2–60 letters).'); end if;
    if rc <> '' then
      select id into refid from udayan.students where referral_code = rc and status = 'active';
      if refid is null then return jsonb_build_object('ok', false, 'error', 'BAD_REF', 'message', 'That friend code is not valid. Check it, or leave it empty.'); end if;
    end if;
    insert into udayan.students (phone, name, status, status_at, referred_by, referral_state)
      values (ph, nm, case when need then 'pending' else 'active' end, now(), refid, case when refid is not null then 'waiting' end) returning * into s;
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

-- the student's own code
create or replace function public.udayan_my_referral(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  return jsonb_build_object('ok', true, 'code', (select referral_code from udayan.students where id = sid),
    'coins', udayan.setting_int('referral_coins', 125), 'max', udayan.setting_int('referral_max', 2),
    'paid', (select count(*) from udayan.students where referred_by = sid and referral_state = 'paid'),
    'waiting', (select count(*) from udayan.students where referred_by = sid and referral_state = 'waiting'));
end $$;

-- owner: approval cards say who referred the person
create or replace function public.udayan_o_approvals(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true, 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone, 'demo', s.demo, 'at', s.joined_at,
      'referrer', (select r.name from udayan.students r where r.id = s.referred_by and s.referral_state is not null),
      'classes', (select string_agg(c.name, ', ' order by c.sort) from udayan.enrollments e join udayan.classes c on c.id = e.class_id where e.student_id = s.id and c.active),
      'wants', (select string_agg(k.kind, ', ' order by k.kind) from udayan.interests k where k.student_id = s.id)) order by s.joined_at), '[]')
    from udayan.students s where s.status = 'pending'));
end $$;

-- owner: everything about one student for the edit form
create or replace function public.udayan_o_student_detail(p_token text, p_student_id bigint) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare s udayan.students%rowtype;
begin
  perform udayan.owner_check(p_token);
  select * into s from udayan.students where id = p_student_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That student no longer exists.'); end if;
  return jsonb_build_object('ok', true, 'balance', udayan.balance(s.id), 'code', s.referral_code,
    'class_ids', (select coalesce(jsonb_agg(e.class_id), '[]') from udayan.enrollments e where e.student_id = s.id),
    'kinds', (select coalesce(jsonb_agg(k.kind), '[]') from udayan.interests k where k.student_id = s.id),
    'referrer', (select r.name from udayan.students r where r.id = s.referred_by), 'referral_state', s.referral_state,
    'referral_coins', udayan.setting_int('referral_coins', 125));
end $$;

-- owner: add / edit a student, now with interests and (optionally) the friend who referred them
drop function if exists public.udayan_o_student_save(text, bigint, text, text, bigint[]);
create or replace function public.udayan_o_student_save(p_token text, p_id bigint, p_name text, p_phone text, p_class_ids bigint[], p_kinds text[] default null, p_ref_code text default null) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare nm text := udayan.clean_name(p_name); ph text := udayan.norm_phone(p_phone); sid bigint := p_id; rc text := upper(btrim(coalesce(p_ref_code, ''))); refid bigint;
begin
  perform udayan.owner_check(p_token);
  if length(nm) < 2 or length(nm) > 60 then return jsonb_build_object('ok', false, 'error', 'BAD_NAME', 'message', 'Enter the name (2–60 letters).'); end if;
  if ph is null then return jsonb_build_object('ok', false, 'error', 'BAD_PHONE', 'message', 'Enter a valid 10-digit mobile number.'); end if;
  if exists (select 1 from udayan.students where phone = ph and id is distinct from p_id) then
    return jsonb_build_object('ok', false, 'error', 'PHONE_TAKEN', 'message', 'Another student already has this number.');
  end if;
  if rc <> '' then
    select id into refid from udayan.students where referral_code = rc and status = 'active' and id is distinct from p_id;
    if refid is null then return jsonb_build_object('ok', false, 'error', 'BAD_REF', 'message', 'That friend code is not valid.'); end if;
  end if;
  if p_id is null then
    insert into udayan.students (phone, name, status, status_at, referred_by, referral_state) values (ph, nm, 'active', now(), refid, case when refid is not null then 'waiting' end) returning id into sid;
  else
    update udayan.students set name = nm, phone = ph where id = p_id;
    if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That student no longer exists.'); end if;
    if refid is not null then
      update udayan.students set referred_by = refid, referral_state = 'waiting' where id = p_id and (referred_by is null or referral_state = 'removed');
    end if;
  end if;
  delete from udayan.enrollments where student_id = sid and not (class_id = any (coalesce(p_class_ids, '{}')));
  insert into udayan.enrollments (student_id, class_id)
    select sid, c.id from udayan.classes c where c.active and c.id = any (coalesce(p_class_ids, '{}'))
      and not exists (select 1 from udayan.enrollments e where e.student_id = sid and e.class_id = c.id);
  if p_kinds is not null then
    delete from udayan.interests where student_id = sid and not (kind = any (p_kinds)) and kind not in (select c.kind from udayan.classes c where c.id = any (coalesce(p_class_ids, '{}')));
  end if;
  insert into udayan.interests (student_id, kind)
    select sid, k from (select unnest(coalesce(p_kinds, '{}')) as k union select c.kind from udayan.classes c where c.id = any (coalesce(p_class_ids, '{}'))) q
     where k in ('art', 'music', 'dance') on conflict do nothing;
  return jsonb_build_object('ok', true, 'id', sid);
end $$;

-- owner: cancel a referral before it pays
create or replace function public.udayan_o_referral_remove(p_token text, p_student_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare st text;
begin
  perform udayan.owner_check(p_token);
  select referral_state into st from udayan.students where id = p_student_id;
  if st = 'paid' then return jsonb_build_object('ok', false, 'error', 'PAID', 'message', 'This referral is already paid. Use Give / take coins to correct it.'); end if;
  if st is null then return jsonb_build_object('ok', true); end if;
  update udayan.students set referral_state = 'removed' where id = p_student_id;
  return jsonb_build_object('ok', true);
end $$;

-- owner: give or take coins (never below zero)
create or replace function public.udayan_o_coins_adjust(p_token text, p_student_id bigint, p_amount int, p_reason text default null) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare bal int; lbl text := left(coalesce(nullif(udayan.clean_name(p_reason), ''), 'Adjusted by the studio'), 60);
begin
  perform udayan.owner_check(p_token);
  if p_amount is null or p_amount = 0 or abs(p_amount) > 100000 then return jsonb_build_object('ok', false, 'error', 'BAD_AMOUNT', 'message', 'Enter a number of coins (not 0).'); end if;
  perform 1 from udayan.students where id = p_student_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That student no longer exists.'); end if;
  bal := udayan.balance(p_student_id);
  if bal + p_amount < 0 then return jsonb_build_object('ok', false, 'error', 'TOO_LOW', 'message', 'They only have ' || bal || ' coins, so you can take at most ' || bal || '.'); end if;
  insert into udayan.ledger (student_id, delta, reason, label) values (p_student_id, p_amount, 'adjust', lbl);
  return jsonb_build_object('ok', true, 'balance', bal + p_amount);
end $$;

-- owner: referral reward + limit
create or replace function public.udayan_o_referral_settings(p_token text, p_coins int default null, p_max int default null) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  if p_coins is not null then
    if p_coins < 0 or p_coins > 5000 then return jsonb_build_object('ok', false, 'error', 'BAD_AMOUNT', 'message', 'Reward must be between 0 and 5000 coins.'); end if;
    insert into udayan.settings (key, value) values ('referral_coins', to_jsonb(p_coins)) on conflict (key) do update set value = excluded.value;
    update udayan.tasks set coins = greatest(1, least(500, p_coins)) where title = 'Bring a friend to a trial class';
  end if;
  if p_max is not null then
    if p_max < 0 or p_max > 100 then return jsonb_build_object('ok', false, 'error', 'BAD_AMOUNT', 'message', 'Limit must be between 0 and 100.'); end if;
    insert into udayan.settings (key, value) values ('referral_max', to_jsonb(p_max)) on conflict (key) do update set value = excluded.value;
  end if;
  return jsonb_build_object('ok', true, 'coins', udayan.setting_int('referral_coins', 125), 'max', udayan.setting_int('referral_max', 2));
end $$;

-- ───────────────────────── grants ─────────────────────────
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('udayan_student_login', 'udayan_my_referral', 'udayan_o_approvals', 'udayan_o_student_detail', 'udayan_o_student_save', 'udayan_o_referral_remove', 'udayan_o_coins_adjust', 'udayan_o_referral_settings') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('grant execute on function %s to anon', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
