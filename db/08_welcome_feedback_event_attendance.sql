-- 1) feedback from a brand-new account (shown once, skippable) kept apart from per-class feedback
alter table udayan.students add column if not exists welcome_fb_at timestamptz;
alter table udayan.feedback add column if not exists kind text not null default 'class';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'feedback_kind_check') then
    alter table udayan.feedback add constraint feedback_kind_check check (kind in ('class', 'welcome'));
  end if;
end $$;

create or replace function public.udayan_welcome_feedback_status(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  return jsonb_build_object('ok', true, 'pending', (select welcome_fb_at is null from udayan.students where id = sid));
end $$;

create or replace function public.udayan_welcome_feedback(p_token text, p_stars int default null, p_comment text default null, p_skip boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  if not coalesce(p_skip, false) then
    if p_stars is null or p_stars < 1 or p_stars > 5 then return jsonb_build_object('ok', false, 'error', 'BAD_STARS', 'message', 'Tap 1 to 5 stars.'); end if;
    if exists (select 1 from udayan.students where id = sid and welcome_fb_at is null) then
      insert into udayan.feedback (student_id, kind, stars, comment)
      values (sid, 'welcome', p_stars, nullif(left(btrim(regexp_replace(coalesce(p_comment, ''), '[[:cntrl:]]', ' ', 'g')), 500), ''));
    end if;
  end if;
  update udayan.students set welcome_fb_at = coalesce(welcome_fb_at, now()) where id = sid;
  return jsonb_build_object('ok', true);
end $$;

-- 2) owner feedback view: class feedback only in the class parts, plus a separate "new account" list
create or replace function public.udayan_o_feedback(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'count', (select count(*) from udayan.feedback where student_id is not null and kind = 'class'),
    'avg', (select round(avg(stars)::numeric, 2) from udayan.feedback where student_id is not null and kind = 'class'),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'n', x.n, 'avg', x.a) order by x.n desc), '[]')
        from (select class_id, count(*) n, round(avg(stars)::numeric, 2) a from udayan.feedback where student_id is not null and kind = 'class' group by class_id) x
        join udayan.classes c on c.id = x.class_id),
    'students', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone, 'demo', s.demo, 'n', x.n, 'avg', x.a, 'last_at', x.last_at,
          'rows', (select coalesce(jsonb_agg(jsonb_build_object('class', c.name, 'day', f.day, 'stars', f.stars, 'comment', f.comment) order by f.created_at desc), '[]')
                     from (select * from udayan.feedback f2 where f2.student_id = s.id and f2.kind = 'class' order by f2.created_at desc limit 5) f left join udayan.classes c on c.id = f.class_id)) order by x.last_at desc), '[]')
        from (select student_id, count(*) n, round(avg(stars)::numeric, 2) a, max(created_at) last_at from udayan.feedback where student_id is not null and kind = 'class' group by student_id) x
        join udayan.students s on s.id = x.student_id),
    'welcome_count', (select count(*) from udayan.feedback where kind = 'welcome'),
    'welcome_avg', (select round(avg(stars)::numeric, 2) from udayan.feedback where kind = 'welcome'),
    'welcome', (select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'phone', s.phone, 'demo', s.demo, 'stars', f.stars, 'comment', f.comment, 'at', f.created_at) order by f.created_at desc), '[]')
        from (select * from udayan.feedback where kind = 'welcome' order by created_at desc limit 50) f join udayan.students s on s.id = f.student_id));
end $$;

-- 3) one event's attendance: everyone who entered name + number for it
create or replace function public.udayan_o_show_attendance(p_token text, p_show_id bigint) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sh udayan.shows%rowtype;
begin
  perform udayan.owner_check(p_token);
  select * into sh from udayan.shows where id = p_show_id and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'GONE', 'message', 'That event no longer exists.'); end if;
  return jsonb_build_object('ok', true,
    'show', jsonb_build_object('id', sh.id, 'title', sh.title, 'date', sh.show_date, 'kind', sh.kind),
    'total', (select count(*) from udayan.lead_entries e where e.show_id = sh.id),
    'students', (select count(*) from udayan.lead_entries e join udayan.leads l on l.id = e.lead_id where e.show_id = sh.id and exists (select 1 from udayan.students s where s.phone = l.phone)),
    'played', (select count(*) from udayan.lead_entries e where e.show_id = sh.id and e.result_key is not null),
    'by_artist', (select coalesce(jsonb_agg(jsonb_build_object('name', a.name, 'count', (select count(*) from udayan.lead_entries e where e.artist_id = a.id)) order by a.id), '[]') from udayan.artists a where a.show_id = sh.id),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'phone', l.phone, 'demo', l.demo, 'at', e.created_at, 'artist', a.name, 'result', e.result_key,
        'student', exists (select 1 from udayan.students s where s.phone = l.phone)) order by e.created_at), '[]')
      from udayan.lead_entries e join udayan.leads l on l.id = e.lead_id left join udayan.artists a on a.id = e.artist_id where e.show_id = sh.id));
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('udayan_welcome_feedback_status', 'udayan_welcome_feedback', 'udayan_o_feedback', 'udayan_o_show_attendance') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('grant execute on function %s to anon', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
