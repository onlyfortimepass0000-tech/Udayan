-- 09: approval, blocking, batches, desk excuse, one game per number, x5 coins, loyalty. Run after a fresh reset.
do $$
declare ot text := (public.udayan_owner_login('1234')->>'token'); at_ text; r jsonb; sid bigint; sid2 bigint; tok text; cid bigint; art1 bigint; d date; shid bigint; code text; i int;
begin
  -- ── approval ──
  r := public.udayan_student_login('9844400001', 'New Person', null);
  assert r->>'error' = 'PENDING' and (r->>'new')::boolean and r->>'token' is null, 'new number waits for approval';
  r := public.udayan_student_login('9844400001');
  assert r->>'error' = 'PENDING' and not (r->>'new')::boolean, 'still pending on a second try';
  r := public.udayan_o_approvals(ot);
  assert jsonb_array_length(r->'rows') = 1 and r->'rows'->0->>'name' = 'New Person', 'owner sees the request';
  assert (public.udayan_o_attendance(ot)->>'pending_students')::int = 1, 'badge counts it';
  sid := (r->'rows'->0->>'id')::bigint;
  assert (select count(*) from udayan.ledger where student_id = sid) = 0, 'no welcome coins before approval';
  r := public.udayan_o_student_decide(ot, sid, true);
  assert (r->>'ok')::boolean and r->>'status' = 'active', 'approved';
  assert public.udayan_o_student_decide(ot, sid, true)->>'error' = 'GONE', 'approving twice is harmless';
  r := public.udayan_student_login('9844400001');
  assert (r->>'ok')::boolean and (r->>'is_new')::boolean, 'approved person gets in, first time';
  tok := r->>'token';
  assert udayan.balance(sid) = 100, 'welcome coins on approval (x5)';
  assert not (public.udayan_student_login('9844400001')->>'is_new')::boolean, 'welcome shown only once';
  -- rejected
  r := public.udayan_student_login('9844400002', 'Rejected Person', null);
  sid2 := (select id from udayan.students where phone = '9844400002');
  perform public.udayan_o_student_decide(ot, sid2, false);
  r := public.udayan_student_login('9844400002');
  assert r->>'error' = 'BLOCKED' and r->>'message' like '%not approved%', 'rejected person is told so';

  -- ── cancel membership (block), nothing deleted ──
  perform public.udayan_mark_attendance(tok, (select id from udayan.classes limit 1));   -- harmless
  r := public.udayan_o_student_block(ot, sid, true);
  assert r->>'status' = 'blocked', 'blocked';
  begin perform public.udayan_me(tok); assert false, 'blocked token must stop working'; exception when others then assert sqlerrm = 'UNAUTHORIZED', 'old token rejected'; end;
  r := public.udayan_student_login('9844400001');
  assert r->>'error' = 'BLOCKED' and r->>'message' like '%membership has ended%', 'blocked message';
  assert exists (select 1 from udayan.students where id = sid) and udayan.balance(sid) = 100, 'account and coins kept';
  assert (select count(*) from jsonb_array_elements(public.udayan_o_students(ot)->'students') s where s->>'acct' = 'blocked') = 2, 'blocked students listed (rejected + cancelled)';
  r := public.udayan_o_student_block(ot, sid, false);
  r := public.udayan_student_login('9844400001');
  assert (r->>'ok')::boolean, 'reinstated';
  tok := r->>'token';

  -- ── batches + front desk ──
  select id into art1 from udayan.classes where name = 'Art 1';
  assert (select string_agg(name, ',' order by sort) from udayan.classes where active) = 'Art 1,Art 2,Guitar,Keyboard,Singing,Dance 1,Dance 2', 'the 7 batches in order';
  perform public.udayan_o_admin_pin(ot, '4321');
  at_ := public.udayan_admin_login('4321')->>'token';
  r := public.udayan_a_classes(at_);
  assert jsonb_array_length(r->'classes') = 7 and r->'classes'->0->>'name' = 'Art 1', 'desk dropdown lists the batches';
  perform public.udayan_update_classes(tok, array[art1]);
  r := public.udayan_a_roster(at_, art1);
  assert jsonb_array_length(r->'students') = 1 and r->'students'->0->>'name' = 'New Person', 'enrolled student shows for the batch';
  r := public.udayan_a_mark(at_, art1, sid, true);
  assert r->>'state' = 'ticked', 'tick is tentative';
  r := public.udayan_a_finalize(at_, art1, sid);
  assert r->>'state' = 'present', 'confirm final locks it';
  r := public.udayan_a_excuse(at_, art1, sid, true);
  assert r->>'error' = 'CONFIRMED', 'cannot excuse a confirmed class';
  perform public.udayan_o_student_block(ot, sid2, true);
  assert (select count(*) from jsonb_array_elements(public.udayan_a_roster(at_, art1)->'students') s where s->>'name' = 'Rejected Person') = 0, 'blocked people are not on the roster';

  -- ── one game per number (event) ──
  perform public.udayan_o_show_create(ot, 'Game Night', current_date, 'music', array['Act A']);
  select a.code into code from udayan.artists a join udayan.shows s on s.id = a.show_id where s.title = 'Game Night';
  r := public.udayan_capture(code, 'Guest G', '9855500001');
  assert r->>'result' is null and not (r->>'played_before')::boolean, 'fresh guest has no result';
  r := public.udayan_capture(code, 'Guest G', '9855500001', '{"picks":["a"]}', 'soul');
  assert r->>'result' = 'soul', 'first play stored on the same check-in';
  r := public.udayan_capture(code, 'Guest G', '9855500001', '{"picks":["b"]}', 'spark');
  assert r->>'result' = 'soul' and (r->>'played_before')::boolean, 'second play returns the saved result';
  perform public.udayan_o_show_create(ot, 'Second Night', current_date, 'music', array['Act B']);
  select a.code into code from udayan.artists a join udayan.shows s on s.id = a.show_id where s.title = 'Second Night';
  r := public.udayan_capture(code, 'Guest G', '9855500001', null, 'groove');
  assert r->>'result' = 'soul', 'same number at another event: still the first result';
  assert (select count(*) from udayan.lead_entries where result_key is not null and lead_id = (select id from udayan.leads where phone = '9855500001')) = 1, 'only one stored play';
  r := public.udayan_o_show_attendance(ot, (select id from udayan.shows where title = 'Game Night'));
  assert r->>'google_review' like 'http%', 'attendance sheet carries the review link';

  -- ── one game per student ──
  r := public.udayan_game_play(tok, 'art', 'bold', null);
  assert (r->>'coins')::int = 25, 'student first play +25';
  r := public.udayan_game_play(tok, 'art', 'dreamer', null);
  assert (r->>'already')::boolean and r->>'result' = 'bold', 'student second play returns the saved result';

  -- ── 5 coins = Rs 1 scale ──
  assert (select cost from udayan.rewards where title like 'Scented%') = 750 and (select cost from udayan.rewards where kind = 'renewal') = 6000, 'reward prices x5';
  assert not exists (select 1 from udayan.tasks where deleted_at is null and title ilike 'Follow us%'), 'follow task gone';

  -- ── loyalty ──
  update udayan.enrollments set since = (udayan.ist_today() - interval '7 months')::date where student_id = sid and class_id = art1;
  update udayan.classes set days = '{1,2,3,4,5,6,0}' where id = art1;     -- daily, so every date is a class
  delete from udayan.attendance where student_id = sid;
  insert into udayan.attendance (student_id, class_id, day, coins, verified, verified_at)
    select sid, art1, g::date, 0, true, now() from generate_series((udayan.ist_today() - interval '7 months')::date::timestamp, (udayan.ist_today() - 1)::timestamp, interval '1 day') g;
  r := public.udayan_loyalty(tok);
  assert (r->'kinds'->0->>'streak')::int = 7 and (r->'kinds'->0->'ready') = '[6]'::jsonb, 'seven perfect months: 6-month reward ready: ' || (r->'kinds'->0)::text;
  -- one missed day in month 3 restarts the count
  d := (udayan.ist_today() - interval '7 months')::date + 70;
  delete from udayan.attendance where student_id = sid and day = d;
  r := public.udayan_loyalty(tok);
  assert (r->'kinds'->0->>'streak')::int <= 4 and (r->'kinds'->0->'ready') = '[]'::jsonb, 'a miss restarts the streak';
  -- excused by the desk: streak is whole again
  insert into udayan.attendance_excused (student_id, class_id, day) values (sid, art1, d);
  r := public.udayan_loyalty(tok);
  assert (r->'kinds'->0->>'streak')::int = 7, 'excused day does not break it';
  r := public.udayan_loyalty_claim(tok, 'art', 12);
  assert r->>'error' = 'NOT_YET', 'one-year reward is not unlocked';
  r := public.udayan_loyalty_claim(tok, 'art', 6);
  assert (r->>'ok')::boolean and r->>'code' like 'LY-%' and r->>'title' like '%Art Starter Kit%', 'six-month reward claimed';
  assert public.udayan_loyalty_claim(tok, 'art', 6)->>'error' = 'ALREADY', 'claimed once';
  r := public.udayan_o_loyalty(ot);
  assert jsonb_array_length(r->'claims') = 1 and jsonb_array_length(r->'rewards') = 6, 'owner sees claim and the 6 editable rewards';
  perform public.udayan_o_loyalty_reward_save(ot, (r->'rewards'->0->>'id')::bigint, 'Custom reward', 'Edited');
  assert (select title from udayan.loyalty_rewards order by id limit 1) = 'Custom reward', 'owner can edit a reward';
  perform public.udayan_o_loyalty_give(ot, (r->'claims'->0->>'id')::bigint);
  assert (select status from udayan.loyalty_claims limit 1) = 'given', 'handed over';
  raise notice 'test_09 ok';
end $$;
