-- Udayan Art & Music Avenue — loyalty coins, attendance and show-night crowd capture.
-- Everything lives in the isolated schema "udayan". Public RPC wrappers are named udayan_*.
-- Remove everything with:  drop schema udayan cascade;  (then drop the udayan_* functions)

create schema if not exists udayan;

-- ───────────────────────── settings ─────────────────────────
create table if not exists udayan.settings (
  key   text primary key,
  value jsonb not null
);

-- ───────────────────────── classes & students ─────────────────────────
create table if not exists udayan.classes (
  id         bigint generated always as identity primary key,
  name       text not null,
  kind       text not null check (kind in ('art','music','dance')),
  teacher    text,
  days       smallint[] not null,               -- 0=Sun … 6=Sat
  start_time time not null,
  end_time   time not null,
  active     boolean not null default true,
  sort       int not null default 0
);

create table if not exists udayan.students (
  id        bigint generated always as identity primary key,
  phone     text not null unique,               -- 10-digit Indian mobile
  name      text not null,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  demo      boolean not null default false
);

create table if not exists udayan.enrollments (
  student_id bigint not null references udayan.students(id) on delete cascade,
  class_id   bigint not null references udayan.classes(id)  on delete cascade,
  primary key (student_id, class_id)
);

create table if not exists udayan.sessions (
  token      text primary key,
  role       text not null check (role in ('student','owner')),
  student_id bigint references udayan.students(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- owner/teacher can open a class early or late; attendance works inside [opens_at, closes_at]
create table if not exists udayan.session_overrides (
  id         bigint generated always as identity primary key,
  class_id   bigint not null references udayan.classes(id) on delete cascade,
  opens_at   timestamptz not null,
  closes_at  timestamptz not null,
  mode       text not null default 'open' check (mode in ('open','closed')),
  created_at timestamptz not null default now()
);

-- ───────────────────────── attendance & coins ─────────────────────────
create table if not exists udayan.attendance (
  id         bigint generated always as identity primary key,
  student_id bigint not null references udayan.students(id) on delete cascade,
  class_id   bigint not null references udayan.classes(id)  on delete cascade,
  day        date   not null,
  marked_at  timestamptz not null default now(),
  coins      int    not null,
  unique (student_id, class_id, day)
);
create index if not exists attendance_day_idx on udayan.attendance (day);

create table if not exists udayan.ledger (
  id         bigint generated always as identity primary key,
  student_id bigint not null references udayan.students(id) on delete cascade,
  delta      int    not null,
  reason     text   not null,                   -- welcome | attendance | level | streak | task | redeem
  label      text,
  created_at timestamptz not null default now()
);
create index if not exists ledger_student_idx on udayan.ledger (student_id, created_at desc);

-- ───────────────────────── earn tasks ─────────────────────────
create table if not exists udayan.tasks (
  id          bigint generated always as identity primary key,
  title       text not null,
  description text,
  coins       int  not null check (coins between 1 and 500),
  url         text,
  icon        text not null default 'spark',
  verify      text not null default 'owner' check (verify in ('auto','owner')),
  sort        int  not null default 0,
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create table if not exists udayan.task_claims (
  id         bigint generated always as identity primary key,
  task_id    bigint not null references udayan.tasks(id) on delete cascade,
  student_id bigint not null references udayan.students(id) on delete cascade,
  status     text   not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (task_id, student_id)
);

-- ───────────────────────── rewards ─────────────────────────
create table if not exists udayan.rewards (
  id          bigint generated always as identity primary key,
  title       text not null,
  description text,
  cost        int  not null check (cost > 0),
  kind        text not null check (kind in ('fee','product','renewal')),
  icon        text not null default 'gift',
  active      boolean not null default true,
  sort        int not null default 0
);

create table if not exists udayan.redemptions (
  id         bigint generated always as identity primary key,
  student_id bigint not null references udayan.students(id) on delete cascade,
  reward_id  bigint not null references udayan.rewards(id),
  code       text   not null unique,
  cost       int    not null,
  status     text   not null default 'pending' check (status in ('pending','given')),
  created_at timestamptz not null default now(),
  given_at   timestamptz
);

-- ───────────────────────── show nights & crowd capture ─────────────────────────
create table if not exists udayan.shows (
  id         bigint generated always as identity primary key,
  title      text not null,
  show_date  date,
  kind       text not null default 'music' check (kind in ('music','art')),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  demo       boolean not null default false
);

create table if not exists udayan.artists (
  id         bigint generated always as identity primary key,
  show_id    bigint not null references udayan.shows(id) on delete cascade,
  name       text not null,
  style      text,
  code       text not null unique,              -- short public code used in the QR / link
  created_at timestamptz not null default now()
);

create table if not exists udayan.leads (
  id              bigint generated always as identity primary key,
  phone           text not null unique,
  name            text not null,
  first_artist_id bigint references udayan.artists(id) on delete set null,
  first_seen_at   timestamptz not null default now(),
  consent_at      timestamptz,
  demo            boolean not null default false
);

create table if not exists udayan.lead_entries (
  id         bigint generated always as identity primary key,
  lead_id    bigint not null references udayan.leads(id) on delete cascade,
  show_id    bigint references udayan.shows(id) on delete cascade,
  artist_id  bigint references udayan.artists(id) on delete set null,
  result_key text,
  answers    jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists lead_entries_once on udayan.lead_entries (lead_id, coalesce(show_id, -1));

-- ───────────────────────── owner PIN brute-force log ─────────────────────────
create table if not exists udayan.owner_attempts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  ok boolean not null
);

-- No direct table access from the API: RLS on, no policies. Only the SECURITY DEFINER udayan_* functions touch data.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'udayan' loop
    execute format('alter table udayan.%I enable row level security', t);
  end loop;
end $$;

-- ───────────────────────── seed (idempotent) ─────────────────────────
insert into udayan.settings (key, value) values
  ('studio_name',      '"Udayan Art & Music Avenue"'),
  ('attendance_coins', '10'),
  ('welcome_coins',    '20'),
  ('early_window_min', '10'),
  ('whatsapp',         '"917400064437"'),
  ('instagram',        '"udayan.art"'),
  ('google_review',    '"https://www.google.com/maps/search/?api=1&query=Udayan+Art+Gallery+Hiranandani+Estate+Thane"'),
  ('placeholders',     '{"instagram": true, "google_review": true}'),
  ('owner_salt',       to_jsonb(replace(gen_random_uuid()::text, '-', ''))),
  ('owner_pin_hash',   'null')
on conflict (key) do nothing;

-- default owner PIN 1234 (change it in Settings)
update udayan.settings s
   set value = to_jsonb(encode(sha256(convert_to((select value #>> '{}' from udayan.settings where key = 'owner_salt') || '1234', 'utf8')), 'hex'))
 where s.key = 'owner_pin_hash' and s.value = 'null'::jsonb;

-- sample timetable — the owner edits this in Settings
insert into udayan.classes (name, kind, days, start_time, end_time, sort)
select * from (values
  ('Drawing & Painting · Kids',    'art',   '{2,4}'::smallint[], '16:30'::time, '18:00'::time, 1),
  ('Drawing & Painting · Adults',  'art',   '{6}'::smallint[],   '11:00'::time, '13:00'::time, 2),
  ('Sunday Sketch Club',           'art',   '{0}'::smallint[],   '11:00'::time, '13:00'::time, 3),
  ('Keyboard & Piano',             'music', '{3,5}'::smallint[], '17:00'::time, '18:00'::time, 4),
  ('Guitar',                       'music', '{2,4}'::smallint[], '17:30'::time, '18:30'::time, 5),
  ('Classical Vocal',              'music', '{6}'::smallint[],   '15:00'::time, '16:30'::time, 6),
  ('Tabla',                        'music', '{3}'::smallint[],   '15:30'::time, '16:30'::time, 7),
  ('Dance',                        'dance', '{5}'::smallint[],   '18:00'::time, '19:00'::time, 8)
) v(name, kind, days, start_time, end_time, sort)
where not exists (select 1 from udayan.classes);

insert into udayan.tasks (title, description, coins, url, icon, verify, sort)
select * from (values
  ('Follow us on Instagram',        'Follow the studio and watch what the other students are making.', 10, 'ig',     'instagram', 'owner', 1),
  ('Leave us a Google review',      'Two lines about your experience helps new students find us.',    10, 'review', 'star',      'owner', 2),
  ('Share a class moment on your story', 'Tag the studio in an Instagram story from class.',           5,  'ig',     'camera',    'owner', 3),
  ('Bring a friend to a trial class',    'A friend joins a trial class — we confirm it at the studio.',25, null,     'friends',   'owner', 4)
) v(title, description, coins, url, icon, verify, sort)
where not exists (select 1 from udayan.tasks);

insert into udayan.rewards (title, description, cost, kind, icon, sort)
select * from (values
  ('Scented candle',                 'Pick any candle from the Udayan shelf.',                              150,  'product', 'candle', 1),
  ('₹250 off next month''s fee',     'Taken off your next monthly fee at the studio desk.',                 300,  'fee',     'ticket', 2),
  ('Creative gift',                  'A handmade piece from the Udayan creative shelf.',                    450,  'product', 'gift',   3),
  ('₹1,500 off your Year-2 renewal', 'Stay a second year and we take ₹1,500 off. Your coins are waiting.', 1200, 'renewal', 'crown',  4)
) v(title, description, cost, kind, icon, sort)
where not exists (select 1 from udayan.rewards);
