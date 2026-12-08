-- Behavioural tests for the udayan_* RPC layer. Run via:  bash db/test-local.sh
-- Works against a throwaway database; wipes udayan data first.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;

create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'ok   - %', msg; end $$;
-- the front desk confirming a self-marked class (coins are paid on confirmation)
create or replace function pg_temp.confirm(p_sid bigint, p_cid bigint) returns jsonb language plpgsql as $$
begin
  update udayan.attendance set verified = true, verified_at = now() where student_id = p_sid and class_id = p_cid and day = udayan.ist_today();
  return udayan.award_attendance(p_sid, p_cid);
end $$;


truncate udayan.attendance, udayan.ledger, udayan.task_claims, udayan.task_opens, udayan.game_plays, udayan.redemptions, udayan.lead_entries, udayan.leads,
         udayan.artists, udayan.shows, udayan.session_overrides, udayan.enrollments, udayan.sessions, udayan.owner_attempts,
         udayan.students restart identity cascade;
update udayan.settings set value = 'false' where key = 'approval_required';

do $$
declare
  r jsonb; tok text; otok text; cid_live bigint; cid_soon bigint; cid_past bigint; cid_none bigint; cid_ov bigint;
  n timestamp := udayan.ist_now(); dow int := extract(dow from udayan.ist_now())::int; i int; tid bigint; claim bigint;
  acode text; sid bigint; bal int; rid bigint; tok2 text;
begin
  -- phones
  perform pg_temp.ok(udayan.norm_phone('+91 98765 43211') = '9876543211', 'phone: +91 and spaces normalised');
  perform pg_temp.ok(udayan.norm_phone('09876543211') = '9876543211', 'phone: leading 0 stripped');
  perform pg_temp.ok(udayan.norm_phone('5876543210') is null, 'phone: must start 6-9');
  perform pg_temp.ok(udayan.norm_phone('9999999999') is null, 'phone: repeated digit rejected');
  perform pg_temp.ok(udayan.norm_phone('9000000000') is null, 'phone: 9000000000 rejected');
  perform pg_temp.ok(udayan.norm_phone('98765') is null, 'phone: too short rejected');

  -- classes relative to the current IST time
  insert into udayan.classes (name, kind, days, start_time, end_time, sort) values
    ('T live',  'art',   array[dow]::smallint[], (n - interval '10 minutes')::time, (n + interval '50 minutes')::time, 101) returning id into cid_live;
  insert into udayan.classes (name, kind, days, start_time, end_time, sort) values
    ('T soon',  'music', array[dow]::smallint[], (n + interval '4 minutes')::time, (n + interval '64 minutes')::time, 102) returning id into cid_soon;
  insert into udayan.classes (name, kind, days, start_time, end_time, sort) values
    ('T later', 'music', array[dow]::smallint[], (n + interval '40 minutes')::time, (n + interval '100 minutes')::time, 103) returning id into cid_past;
  insert into udayan.classes (name, kind, days, start_time, end_time, sort) values
    ('T other day', 'dance', array[(dow + 3) % 7]::smallint[], '10:00', '11:00', 104) returning id into cid_none;
  insert into udayan.classes (name, kind, days, start_time, end_time, sort) values
    ('T override', 'dance', array[(dow + 2) % 7]::smallint[], '10:00', '11:00', 105) returning id into cid_ov;
  -- guard against the test running within 10 minutes of midnight
  if n::time > '23:30' or n::time < '00:30' then raise notice 'skipping time-window assertions near midnight'; return; end if;

  perform pg_temp.ok(udayan.class_status(cid_live)->>'state' = 'live', 'class_status: running class is live');
  perform pg_temp.ok(udayan.class_status(cid_soon)->>'state' = 'live', 'class_status: within early window is live');
  perform pg_temp.ok(udayan.class_status(cid_past)->>'state' = 'upcoming', 'class_status: later class is upcoming');
  perform pg_temp.ok(udayan.class_status(cid_none)->>'state' = 'none', 'class_status: other-day class is none');

  -- login
  r := public.udayan_student_login('9811111111');
  perform pg_temp.ok(r->>'error' = 'NEW_STUDENT', 'login: unknown phone asks for name');
  r := public.udayan_student_login('1234', 'Aria');
  perform pg_temp.ok(r->>'error' = 'BAD_PHONE', 'login: bad phone rejected');
  r := public.udayan_student_login('9811111111', 'Aria Mehta', array[cid_live, cid_soon, cid_past, cid_none]);
  perform pg_temp.ok((r->>'ok')::boolean and (r->>'is_new')::boolean, 'login: new student created');
  tok := r->>'token';
  r := public.udayan_me(tok);
  perform pg_temp.ok((r->>'balance')::int = 100, 'welcome coins granted');
  perform pg_temp.ok(jsonb_array_length(r->'classes') = 4, 'enrolled classes returned');
  r := public.udayan_student_login('+91 98111 11111');
  perform pg_temp.ok((r->>'ok')::boolean and not (r->>'is_new')::boolean, 'login: same phone logs back in (no duplicate)');
  perform pg_temp.ok((select count(*) from udayan.students) = 1, 'login: still one student');
  begin perform public.udayan_me('nope'); perform pg_temp.ok(false, 'bad token must raise'); exception when others then perform pg_temp.ok(sqlerrm = 'UNAUTHORIZED', 'auth: bad token raises UNAUTHORIZED'); end;

  -- attendance
  r := public.udayan_mark_attendance(tok, cid_past);
  perform pg_temp.ok(r->>'error' = 'NOT_LIVE', 'attendance: blocked before the window');
  r := public.udayan_mark_attendance(tok, cid_none);
  perform pg_temp.ok(r->>'error' = 'NOT_LIVE', 'attendance: blocked on a non-class day');
  r := public.udayan_mark_attendance(tok, cid_live);
  perform pg_temp.ok((r->>'ok')::boolean and (r->>'pending')::boolean and udayan.balance(udayan.student_id(tok)) = 100, 'attendance: marked, coins wait for the front desk');
  perform pg_temp.confirm(udayan.student_id(tok), cid_live);
  perform pg_temp.ok(udayan.balance(udayan.student_id(tok)) = 150, 'attendance: +50 coins once confirmed');
  r := public.udayan_mark_attendance(tok, cid_live);
  perform pg_temp.ok(r->>'error' = 'ALREADY', 'attendance: only once a day per class');
  r := public.udayan_mark_attendance(tok, cid_soon);
  perform pg_temp.ok((r->>'ok')::boolean, 'attendance: second class same day is fine');

  -- not enrolled
  r := public.udayan_student_login('9822222222', 'Bo Shah');
  r := public.udayan_mark_attendance(r->>'token', cid_live);
  perform pg_temp.ok(r->>'error' = 'NOT_ENROLLED', 'attendance: not enrolled is refused');

  -- level + streak bonuses: backfill attendance to 4, then mark one more to hit "Flow" (5)
  select id into sid from udayan.students where phone = '9811111111';
  for i in 1..2 loop
    insert into udayan.attendance (student_id, class_id, day, coins) values (sid, cid_none, udayan.ist_today() - 30 - i, 10);
  end loop;
  -- count now 2 (today) + 2 = 4 ; delete today's soon to test level crossing deterministically
  delete from udayan.attendance where student_id = sid and class_id = cid_soon and day = udayan.ist_today();
  delete from udayan.attendance where student_id = sid and class_id = cid_live and day = udayan.ist_today();
  insert into udayan.attendance (student_id, class_id, day, coins) values (sid, cid_none, udayan.ist_today() - 40, 10), (sid, cid_none, udayan.ist_today() - 41, 10);
  perform pg_temp.ok((select count(*) from udayan.attendance where student_id = sid) = 4, 'setup: 4 lifetime classes');
  bal := udayan.balance(sid);
  r := public.udayan_mark_attendance(tok, cid_live);
  r := pg_temp.confirm(sid, cid_live);
  perform pg_temp.ok(udayan.level_info((select count(*) from udayan.attendance where student_id = sid)::int)->>'name' = 'Flow', 'level: 5th class levels up to Flow');
  perform pg_temp.ok(udayan.balance(sid) = bal + 50 + 125, 'level: +50 attendance +125 level bonus');

  -- streak: 4 consecutive weeks
  delete from udayan.attendance where student_id = sid;
  delete from udayan.ledger where student_id = sid and reason in ('level', 'streak', 'attendance');
  insert into udayan.attendance (student_id, class_id, day, coins)
    select sid, cid_none, (date_trunc('week', udayan.ist_today())::date) - 7 * g + 1, 10 from generate_series(1, 3) g;
  perform pg_temp.ok(udayan.week_streak(sid) = 3, 'streak: 3 consecutive past weeks (current empty) = 3');
  r := public.udayan_mark_attendance(tok, cid_live);
  r := pg_temp.confirm(sid, cid_live);
  perform pg_temp.ok(exists (select 1 from jsonb_array_elements(r->'bonuses') b where b->>'kind' = 'streak'), 'streak: 4th consecutive week pays +20');

  -- tasks (the Instagram-follow task was removed from the product, its code-verified mechanism still works)
  update udayan.tasks set deleted_at = null where title like 'Follow%';
  r := public.udayan_tasks(tok);
  perform pg_temp.ok(jsonb_array_length(r->'tasks') = 4, 'tasks: 4 seeded');
  perform pg_temp.ok((r->'tasks'->0->>'url') like 'https://instagram.com/%' or (r->'tasks'->0->>'url') like 'https://search.google.com/%', 'tasks: url placeholders resolved');
  select id into tid from udayan.tasks where title like 'Follow%';
  select id into rid from udayan.tasks where title like '%Google review%';
  perform pg_temp.ok((select proof from udayan.tasks where id = tid) = 'code' and (select verify from udayan.tasks where id = tid) = 'auto', 'tasks: Instagram follow is code-verified, instant');
  bal := udayan.balance(sid);
  r := public.udayan_task_claim(tok, tid, 'CANVAS', 'aryan.s');
  perform pg_temp.ok(r->>'error' = 'NOT_OPENED' and udayan.balance(sid) = bal, 'verify: cannot claim without opening the link');
  r := public.udayan_task_open(tok, tid);
  perform pg_temp.ok((r->>'ok')::boolean and (r->>'wait_s')::int between 1 and 15, 'verify: opening the link starts a wait');
  r := public.udayan_task_claim(tok, tid, 'CANVAS', 'aryan.s');
  perform pg_temp.ok(r->>'error' = 'TOO_FAST', 'verify: claiming straight after opening is refused');
  update udayan.task_opens set opened_at = now() - interval '20 seconds' where task_id = tid;
  r := public.udayan_task_claim(tok, tid, 'WRONGWORD', 'aryan.s');
  perform pg_temp.ok(r->>'error' = 'WRONG_CODE' and udayan.balance(sid) = bal, 'verify: wrong code word earns nothing');
  r := public.udayan_task_claim(tok, tid, 'canvas', 'not a handle!');
  perform pg_temp.ok(r->>'error' = 'BAD_HANDLE', 'verify: invalid Instagram handle refused');
  r := public.udayan_task_claim(tok, tid, ' canvas ', '@Aryan.S');
  perform pg_temp.ok(r->>'status' = 'approved' and udayan.balance(sid) = bal + 50, 'verify: right code + handle pays instantly, no owner step');
  r := public.udayan_task_claim(tok, tid, 'CANVAS', 'aryan.s');
  perform pg_temp.ok(r->>'error' = 'ALREADY', 'task: cannot claim twice');

  -- a second student: same Instagram account refused, brute force locked
  r := public.udayan_student_login('9123456780', 'Second Student');
  tok2 := r->>'token';
  perform public.udayan_task_open(tok2, tid);
  update udayan.task_opens set opened_at = now() - interval '20 seconds' where task_id = tid;
  r := public.udayan_task_claim(tok2, tid, 'CANVAS', 'aryan.s');
  perform pg_temp.ok(r->>'error' = 'HANDLE_USED', 'verify: one Instagram account cannot pay two students');
  for i in 1..5 loop perform public.udayan_task_claim(tok2, tid, 'GUESS' || i, 'other.acc'); end loop;
  r := public.udayan_task_claim(tok2, tid, 'CANVAS', 'other.acc');
  perform pg_temp.ok(r->>'error' = 'LOCKED', 'verify: five wrong guesses lock the code entry');

  -- review: needs the visit + reviewer name, then the owner confirms
  bal := udayan.balance(sid);
  r := public.udayan_task_open(tok, rid);
  update udayan.task_opens set opened_at = now() - interval '20 seconds' where task_id = rid;
  r := public.udayan_task_claim(tok, rid, null, null);
  perform pg_temp.ok(r->>'error' = 'BAD_NAME', 'verify: review needs the reviewer name');
  r := public.udayan_task_claim(tok, rid, null, 'Aryan S');
  perform pg_temp.ok(r->>'status' = 'pending' and udayan.balance(sid) = bal, 'verify: review claim waits for the owner, no coins yet');

  -- games
  bal := udayan.balance(sid);
  r := public.udayan_game_play(tok, 'music', 'soul', '{"picks":["a","b","c"]}');
  perform pg_temp.ok((r->>'first')::boolean and (r->>'coins')::int = 25 and udayan.balance(sid) = bal + 25, 'game: first play of a quiz pays +25');
  r := public.udayan_game_play(tok, 'music', 'raga', null);
  perform pg_temp.ok(not (r->>'first')::boolean and (r->>'coins')::int = 0 and (r->>'already')::boolean and r->>'result' = 'soul' and udayan.balance(sid) = bal + 25, 'game: a second play is refused, the saved result comes back');
  r := public.udayan_game_play(tok, 'music', 'dreamer', null);
  perform pg_temp.ok(r->>'error' = 'BAD_GAME', 'game: result must belong to the quiz');
  r := public.udayan_game_play(tok, 'chess', 'soul', null);
  perform pg_temp.ok(r->>'error' = 'BAD_GAME', 'game: unknown quiz refused');
  r := public.udayan_game_play(tok, 'art', 'bold', null);
  perform pg_temp.ok((r->>'coins')::int = 25, 'game: art quiz pays too');
  r := public.udayan_games(tok);
  perform pg_temp.ok((r->'quizzes'->0->>'plays')::int = 1 and r->'quizzes'->0->>'latest' = 'soul' and jsonb_array_length(r->'history') = 2, 'game: one play per game, result kept');
  perform pg_temp.ok(udayan.balance(sid) = bal + 50, 'game: balance matches');

  -- owner
  r := public.udayan_owner_login('0000');
  perform pg_temp.ok(r->>'error' = 'WRONG_PIN', 'owner: wrong PIN refused');
  r := public.udayan_owner_login('1234');
  perform pg_temp.ok((r->>'ok')::boolean and (r->>'default_pin')::boolean, 'owner: default PIN works and is flagged default');
  otok := r->>'token';
  begin perform public.udayan_o_students(tok); perform pg_temp.ok(false, 'student token must not open owner'); exception when others then perform pg_temp.ok(sqlerrm = 'UNAUTHORIZED', 'owner: student token cannot call owner RPC'); end;
  r := public.udayan_o_tasks(otok);
  perform pg_temp.ok(jsonb_array_length(r->'claims') = 1 and r->'claims'->0->>'handle' = 'Aryan S', 'owner: sees 1 pending review claim with the reviewer name');
  claim := (r->'claims'->0->>'id')::bigint;
  bal := udayan.balance(sid);
  perform public.udayan_o_claim_decide(otok, claim, true);
  perform pg_temp.ok(udayan.balance(sid) = bal + 50, 'owner: approving credits the coins');
  r := public.udayan_o_claim_decide(otok, claim, true);
  perform pg_temp.ok(not (r->>'ok')::boolean, 'owner: cannot approve twice');
  r := public.udayan_o_task_add(otok, 'Refer a friend', 'Bring a friend', 30, 'example.com/x', 'owner', 'friends');
  perform pg_temp.ok((r->>'ok')::boolean, 'owner: add task');
  r := public.udayan_o_task_add(otok, 'x', null, 5);
  perform pg_temp.ok(not (r->>'ok')::boolean, 'owner: short title refused');
  r := public.udayan_o_task_add(otok, 'Too rich', null, 50000);
  perform pg_temp.ok(not (r->>'ok')::boolean, 'owner: absurd coins refused');
  perform pg_temp.ok((select url from udayan.tasks where title = 'Refer a friend') = 'https://example.com/x', 'owner: url gets https://');
  perform public.udayan_o_task_delete(otok, (select id from udayan.tasks where title = 'Refer a friend'));
  perform pg_temp.ok(jsonb_array_length(public.udayan_tasks(tok)->'tasks') = 4, 'owner: deleted task disappears for students');

  -- rewards
  r := public.udayan_redeem(tok, (select id from udayan.rewards where kind = 'renewal'));
  perform pg_temp.ok(r->>'error' = 'NOT_ENOUGH', 'redeem: not enough coins refused');
  insert into udayan.ledger (student_id, delta, reason, label) values (sid, 500, 'welcome', 'test top-up');
  bal := udayan.balance(sid);
  r := public.udayan_redeem(tok, (select id from udayan.rewards where title = 'Scented candle'));
  perform pg_temp.ok((r->>'ok')::boolean and (r->>'code') ~ '^UD-[A-Z0-9]{5}$' and udayan.balance(sid) = bal - 750, 'redeem: coins deducted, voucher code issued');
  perform pg_temp.ok((select count(*) from udayan.redemptions where status = 'pending') = 1, 'redeem: voucher pending');
  perform public.udayan_o_voucher_give(otok, (select id from udayan.redemptions limit 1));
  perform pg_temp.ok((select status from udayan.redemptions limit 1) = 'given', 'owner: voucher marked given');

  -- manual override: owner opens a class that is not scheduled today
  r := public.udayan_o_session(otok, cid_none, 'open');
  perform pg_temp.ok(r->'status'->>'state' = 'live', 'owner: can open a class manually');
  r := public.udayan_mark_attendance(tok, cid_none);
  perform pg_temp.ok((r->>'ok')::boolean, 'attendance: works while owner override is open');
  r := public.udayan_o_session(otok, cid_live, 'close');
  perform pg_temp.ok(r->'status'->>'state' = 'ended', 'owner: can close a running class');
  r := public.udayan_o_session(otok, cid_live, 'auto');
  perform pg_temp.ok(r->'status'->>'state' = 'live', 'owner: reset returns to schedule');

  -- owner attendance + student data
  r := public.udayan_o_attendance(otok);
  perform pg_temp.ok((r->>'is_today')::boolean and jsonb_array_length(r->'classes') >= 3, 'owner: attendance sheet lists today''s classes');
  r := public.udayan_o_students(otok);
  perform pg_temp.ok((r->'kpi'->>'students')::int = 3, 'owner: student KPIs');

  -- show nights & capture
  r := public.udayan_o_show_create(otok, 'Saturday Sunset Sessions', current_date + 3, 'music', array['Rohan Kapoor', 'Mira & the Strings', '  ']);
  perform pg_temp.ok((r->>'ok')::boolean and (select count(*) from udayan.artists) = 2, 'owner: show + 2 artists created (blank ignored)');
  select a.code into acode from udayan.artists a where a.name = 'Rohan Kapoor';
  r := public.udayan_show_info(acode);
  perform pg_temp.ok((r->>'found')::boolean and r->>'artist' = 'Rohan Kapoor', 'show_info: artist found by code');
  r := public.udayan_show_info('ZZZZZZ');
  perform pg_temp.ok(not (r->>'found')::boolean, 'show_info: unknown code is a polite miss');
  r := public.udayan_capture(acode, 'Neha', '9833333333', '[1,2]'::jsonb, 'dreamer');
  perform pg_temp.ok((r->>'ok')::boolean and (r->>'new_contact')::boolean, 'capture: new contact saved');
  r := public.udayan_capture(acode, 'Neha', '+91 98333 33333', null, 'dreamer');
  perform pg_temp.ok((r->>'already')::boolean and not (r->>'new_contact')::boolean, 'capture: same phone same show is deduped');
  r := public.udayan_capture((select a.code from udayan.artists a where a.name like 'Mira%'), 'Neha', '9833333333');
  perform pg_temp.ok((r->>'already')::boolean, 'capture: same person via another artist still deduped for the show');
  r := public.udayan_capture(acode, 'Karan', '9844444444');
  r := public.udayan_capture((select a.code from udayan.artists a where a.name like 'Mira%'), 'Zoya', '9855555555');
  r := public.udayan_capture(acode, 'A', '9866666666');
  perform pg_temp.ok(r->>'error' = 'BAD_NAME', 'capture: name too short refused');
  r := public.udayan_capture(acode, 'Pia', '12345');
  perform pg_temp.ok(r->>'error' = 'BAD_PHONE', 'capture: bad phone refused');
  r := public.udayan_capture(acode, 'Aria Mehta', '9811111111');
  perform pg_temp.ok((r->>'is_student')::boolean, 'capture: recognises an existing student');
  r := public.udayan_o_crowd(otok);
  perform pg_temp.ok((r->'totals'->>'contacts')::int = 4, 'crowd: 4 distinct contacts');
  perform pg_temp.ok(r->'shows'->0->'artists'->0->>'name' = 'Rohan Kapoor' and (r->'shows'->0->'artists'->0->>'count')::int = 3, 'crowd: leaderboard ranks Rohan first with 3');
  r := public.udayan_o_leads(otok, 'neh');
  perform pg_temp.ok((r->>'total')::int = 1, 'owner: lead search by name');

  -- settings
  r := public.udayan_o_social_save(otok, '@udayan_studio', 'https://g.page/r/abc/review', '74000 64437');
  perform pg_temp.ok((r->>'ok')::boolean, 'settings: social links saved');
  r := public.udayan_o_settings(otok);
  perform pg_temp.ok(r->>'instagram' = 'udayan_studio' and not (r->'placeholders'->>'instagram')::boolean, 'settings: instagram updated, placeholder flag cleared');
  r := public.udayan_o_social_save(otok, 'bad handle!', '', '');
  perform pg_temp.ok(not (r->>'ok')::boolean, 'settings: bad instagram handle refused');
  r := public.udayan_o_class_save(otok, null, 'Test class', 'art', array[1,3]::smallint[], '10:00', '11:00');
  perform pg_temp.ok((r->>'ok')::boolean, 'settings: class created');
  r := public.udayan_o_class_save(otok, null, 'Bad', 'art', array[1]::smallint[], '12:00', '11:00');
  perform pg_temp.ok(not (r->>'ok')::boolean, 'settings: end before start refused');

  -- pin change
  r := public.udayan_o_pin_change(otok, '1234', '987654');
  perform pg_temp.ok((r->>'ok')::boolean, 'pin: changed');
  r := public.udayan_owner_login('1234');
  perform pg_temp.ok(r->>'error' = 'WRONG_PIN', 'pin: old PIN stops working');
  r := public.udayan_owner_login('987654');
  perform pg_temp.ok((r->>'ok')::boolean and not (r->>'default_pin')::boolean, 'pin: new PIN works');

  -- lockout
  for i in 1..5 loop perform public.udayan_owner_login('000' || i); end loop;
  r := public.udayan_owner_login('987654');
  perform pg_temp.ok(r->>'error' = 'LOCKED', 'lockout: correct PIN blocked after 5 failures');
  delete from udayan.owner_attempts;
  r := public.udayan_owner_login('987654');
  perform pg_temp.ok((r->>'ok')::boolean, 'lockout: clears after window');

  -- sample data
  r := public.udayan_owner_login('987654');
  otok := r->>'token';
  r := public.udayan_o_demo_load(otok);
  perform pg_temp.ok((r->>'ok')::boolean, 'demo: loads');
  perform pg_temp.ok((select count(*) from udayan.students where demo) = 30, 'demo: 30 sample students');
  perform pg_temp.ok((select count(*) from udayan.attendance a join udayan.students s on s.id = a.student_id where s.demo) > 100, 'demo: has attendance history');
  perform pg_temp.ok((public.udayan_o_students(otok)->'kpi'->>'slipping')::int >= 5, 'demo: some students are slipping');
  perform pg_temp.ok((select count(*) from udayan.leads where demo) = 75, 'demo: 75 sample contacts');
  r := public.udayan_o_demo_load(otok);
  perform pg_temp.ok((r->>'already')::boolean, 'demo: loading twice is a no-op');
  perform public.udayan_o_demo_clear(otok);
  perform pg_temp.ok((select count(*) from udayan.students where demo) = 0 and (select count(*) from udayan.leads where demo) = 0
                     and (select count(*) from udayan.shows where demo) = 0, 'demo: clears completely');
  perform pg_temp.ok((select count(*) from udayan.students) = 3 and (select count(*) from udayan.leads) = 4, 'demo: real data untouched');

  -- direct table access is impossible for the API roles
  perform pg_temp.ok(not has_table_privilege('anon', 'udayan.students', 'select'), 'security: anon has no table grants');
  perform pg_temp.ok(not has_schema_privilege('anon', 'udayan', 'usage'), 'security: anon has no schema usage');
  perform pg_temp.ok(has_function_privilege('anon', 'public.udayan_student_login(text,text,bigint[],text[])', 'execute'), 'security: anon can execute login');
  perform pg_temp.ok(not has_function_privilege('anon', 'udayan.owner_check(text)', 'execute'), 'security: anon cannot execute internal helpers');
end $$;

\echo ALL DB TESTS PASSED
