update udayan.settings set value = 'false' where key = 'approval_required';
-- front desk verification, terms, feedback, event feedback, dance game. Time-independent (uses a manual class override).
do $$
declare ot text := (public.udayan_owner_login('1234')->>'token'); st jsonb; sid bigint; tok text; cid bigint; r jsonb; at_ text; n int; code text; eid bigint;
begin
  -- admin PIN: disabled until the owner sets it
  assert public.udayan_admin_login('4321')->>'error' = 'NOT_SET', 'admin disabled by default';
  assert (public.udayan_o_admin_pin(ot, '1234')->>'error') = 'SAME_PIN', 'must differ from owner pin';
  assert (public.udayan_o_admin_pin(ot, '4321')->>'set')::boolean, 'pin set';
  assert public.udayan_admin_login('0000')->>'error' = 'WRONG_PIN';
  at_ := public.udayan_admin_login('4321')->>'token'; assert at_ is not null, 'admin login';
  begin perform public.udayan_a_attendance(ot); assert false, 'owner token must not work as admin'; exception when others then assert sqlerrm = 'UNAUTHORIZED'; end;

  -- a student + a live class
  cid := (select id from udayan.classes where active order by id limit 1);
  update udayan.classes set days = array[extract(dow from udayan.ist_today())::smallint] where id = cid;
  perform public.udayan_o_session(ot, cid, 'open');
  tok := public.udayan_student_login('9811122233', 'Test Pupil', array[cid])->>'token';
  sid := udayan.student_id(tok);

  -- terms: first time not accepted, then accepted once
  assert not (public.udayan_terms_status(tok)->>'accepted')::boolean, 'terms not yet accepted';
  assert length(public.udayan_terms_status(tok)->>'text') > 50, 'terms text present';
  perform public.udayan_accept_terms(tok);
  assert (public.udayan_terms_status(tok)->>'accepted')::boolean, 'terms accepted';

  -- self-mark waits for the desk: no coins yet
  n := udayan.balance(sid);
  r := public.udayan_mark_attendance(tok, cid); assert (r->>'ok')::boolean and (r->>'pending')::boolean, 'pending: ' || r::text;
  assert udayan.balance(sid) = n, 'no coins before confirmation';
  assert (public.udayan_mark_attendance(tok, cid)->>'error') = 'ALREADY';
  r := public.udayan_a_attendance(at_);
  assert exists (select 1 from jsonb_array_elements(r->'classes') c, jsonb_array_elements(c->'students') s where s->>'name' = 'Test Pupil' and s->>'state' = 'pending'), 'admin sees pending self-mark';

  -- desk tick is tentative: can be undone, and nothing counts (no streak, no class count, no coins) until "Confirm final"
  assert (public.udayan_a_mark(at_, cid, sid, true)->>'state') = 'ticked';
  assert (public.udayan_me(tok)->>'count')::int = 0 and (public.udayan_me(tok)->>'streak')::int = 0, 'ticked does not count yet';
  assert (public.udayan_a_unmark(at_, cid, sid)->>'ok')::boolean, 'tick can be undone';
  assert (select count(*) from udayan.attendance where student_id = sid) = 0, 'undo clears the student self-mark too';
  perform public.udayan_a_mark(at_, cid, sid, true);
  assert (public.udayan_a_finalize(at_, cid, sid)->>'state') = 'present';
  assert udayan.balance(sid) = n, 'attendance pays no coins';
  assert (public.udayan_me(tok)->>'count')::int = 1 and (public.udayan_me(tok)->>'streak')::int = 1, 'confirm final updates count and streak';
  perform public.udayan_a_finalize(at_, cid, sid);
  assert (public.udayan_me(tok)->>'count')::int = 1, 'confirming twice does not double count';
  assert (public.udayan_a_mark(at_, cid, sid, false)->>'error') = 'CONFIRMED', 'cannot un-confirm';
  assert (public.udayan_a_unmark(at_, cid, sid)->>'error') = 'CONFIRMED', 'cannot un-tick a confirmed class';

  -- admin marks absent a second student who self-marked; tapping again is refused
  declare tok2 text := public.udayan_student_login('9811122244', 'Other Pupil', array[cid])->>'token'; sid2 bigint; begin
    sid2 := udayan.student_id(tok2); perform public.udayan_mark_attendance(tok2, cid);
    assert (public.udayan_a_mark(at_, cid, sid2, false)->>'state') = 'absent';
    assert udayan.balance(sid2) = 100, 'welcome coins only';
    assert (public.udayan_mark_attendance(tok2, cid)->>'error') = 'REJECTED';
    assert (select count(*) from udayan.attendance where student_id = sid2) = 0;
    -- admin can fix a mistake: present after absent, then confirm
    assert (public.udayan_a_mark(at_, cid, sid2, true)->>'state') = 'ticked';
    assert (public.udayan_a_finalize_all(at_, cid)->>'confirmed')::int = 1, 'confirm all ticked';
    assert udayan.balance(sid2) = 100, 'still no attendance coins';
  end;

  -- feedback appears only 15 min after the class ends, once per class per day
  assert jsonb_array_length(public.udayan_pending_feedback(tok)->'rows') = 0 or udayan.ist_now()::time >= (select end_time + interval '15 minutes' from udayan.classes where id = cid), 'not before class end + 15';
  assert (public.udayan_feedback_submit(tok, cid, 9, 'x')->>'error') = 'BAD_STARS';
  assert (public.udayan_feedback_submit(tok, cid, 5, 'Loved it')->>'ok')::boolean;
  perform public.udayan_feedback_submit(tok, cid, 1, 'again');
  assert (select count(*) from udayan.feedback where student_id = sid) = 1, 'one feedback per class per day';
  r := public.udayan_o_feedback(ot);
  assert (r->>'count')::int = 1 and (r#>>'{students,0,rows,0,comment}') = 'Loved it', 'owner sees per-account feedback: ' || r::text;

  -- event people: capture = attendance, feedback link per entry
  perform public.udayan_capture(null, 'Event Guest', '9822233344', null, null, true);
  r := public.udayan_o_event_feedback(ot, 0);
  assert exists (select 1 from jsonb_array_elements(r->'rows') x where x->>'name' = 'Event Guest'), 'event guest listed';
  code := (select x->>'code' from jsonb_array_elements(r->'rows') x where x->>'name' = 'Event Guest');
  assert public.udayan_feedback_info(code)->>'name' = 'Event Guest';
  assert (public.udayan_feedback_public(code, 4, 'Great night')->>'ok')::boolean;
  assert (public.udayan_feedback_info(code)->>'done')::boolean, 'marked done';
  assert (public.udayan_feedback_public('NOPE', 4, null)->>'error') = 'NOT_FOUND';

  -- dance game
  assert (public.udayan_game_play(tok, 'dance', 'flow', null)->>'coins')::int = 25, 'dance pays on first play';
  assert (public.udayan_game_play(tok, 'dance', 'bogus', null)->>'error') = 'BAD_GAME';

  -- owner clears the PIN -> admin sessions die and login is off again
  perform public.udayan_o_admin_pin(ot, '');
  assert public.udayan_admin_login('4321')->>'error' = 'NOT_SET';
  raise notice 'test_05 ok';
end $$;
