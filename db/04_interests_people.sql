-- Udayan — student interests (demand), owner "people" feed (new sign-ups + show-night contacts), timetable-sample flag.

create table if not exists udayan.interests (
  student_id bigint not null references udayan.students(id) on delete cascade,
  kind       text   not null check (kind in ('art','music','dance')),
  created_at timestamptz not null default now(),
  primary key (student_id, kind)
);
alter table udayan.interests enable row level security;

-- the seeded timetable is a sample until the owner edits it
update udayan.settings set value = value || '{"timetable": true}'::jsonb
 where key = 'placeholders' and not (value ? 'timetable');

create or replace function udayan.touch_timetable() returns trigger language plpgsql as $$
begin
  update udayan.settings set value = jsonb_set(value, '{timetable}', 'false') where key = 'placeholders';
  return null;
end $$;
create or replace trigger classes_touch after insert or update or delete on udayan.classes
  for each statement execute function udayan.touch_timetable();

-- ───────────── student ─────────────
create or replace function public.udayan_set_interests(p_token text, p_kinds text[]) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  delete from udayan.interests where student_id = sid;
  insert into udayan.interests (student_id, kind)
    select sid, k from (select distinct unnest(coalesce(p_kinds, '{}')) k) x where k in ('art', 'music', 'dance');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.udayan_my_interests(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare sid bigint := udayan.student_id(p_token);
begin
  return jsonb_build_object('ok', true, 'kinds', (select coalesce(jsonb_agg(kind order by kind), '[]') from udayan.interests where student_id = sid));
end $$;

-- ───────────── owner ─────────────
create or replace function public.udayan_o_people(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone, 'demo', s.demo, 'at', s.joined_at,
        'classes', (select string_agg(c.name, ', ' order by c.sort) from udayan.enrollments e join udayan.classes c on c.id = e.class_id where e.student_id = s.id and c.active),
        'wants', (select string_agg(k, ', ' order by k) from (
            select i.kind k from udayan.interests i where i.student_id = s.id
            union select c.kind from udayan.enrollments e join udayan.classes c on c.id = e.class_id where e.student_id = s.id and c.active) w)
      ) order by s.joined_at desc, s.id desc), '[]') from (select * from udayan.students order by joined_at desc, id desc limit 12) s),
    'prospects_total', (select count(*) from udayan.leads l where not exists (select 1 from udayan.students s where s.phone = l.phone)),
    'prospects', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'phone', l.phone, 'demo', l.demo, 'at', l.first_seen_at,
        'artist', a.name, 'result', (select e.result_key from udayan.lead_entries e where e.lead_id = l.id order by e.created_at desc limit 1)) order by l.first_seen_at desc), '[]')
      from (select * from udayan.leads x where not exists (select 1 from udayan.students s where s.phone = x.phone) order by first_seen_at desc limit 100) l
      left join udayan.artists a on a.id = l.first_artist_id));
end $$;

create or replace function public.udayan_o_demand(p_token text) returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'sample', coalesce((select (value ->> 'timetable')::boolean from udayan.settings where key = 'placeholders'), false),
    'students', (select count(*) from udayan.students),
    'undecided', (select count(*) from udayan.students s where not exists (select 1 from udayan.interests i where i.student_id = s.id)
                    and not exists (select 1 from udayan.enrollments e join udayan.classes c on c.id = e.class_id and c.active where e.student_id = s.id)),
    'kinds', (select jsonb_agg(jsonb_build_object('kind', k.kind,
        'interested', (select count(distinct sid) from (
            select i.student_id sid from udayan.interests i where i.kind = k.kind
            union select e.student_id from udayan.enrollments e join udayan.classes c on c.id = e.class_id and c.active where c.kind = k.kind) u),
        'classes', (select count(*) from udayan.classes c where c.active and c.kind = k.kind),
        'sessions_week', (select coalesce(sum(cardinality(c.days)), 0) from udayan.classes c where c.active and c.kind = k.kind)) order by k.ord)
      from (values ('art', 1), ('music', 2), ('dance', 3)) k(kind, ord)),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind, 'days', c.days,
        'starts', to_char(c.start_time, 'HH24:MI'), 'ends', to_char(c.end_time, 'HH24:MI'),
        'enrolled', (select count(*) from udayan.enrollments e where e.class_id = c.id)) order by c.sort, c.id), '[]')
        from udayan.classes c where c.active));
end $$;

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
