update udayan.settings set value = 'false' where key = 'approval_required';
do $$
declare ot text := (public.udayan_owner_login('1234')->>'token'); tok text; r jsonb; sid bigint; qr text; showid bigint;
begin
  tok := public.udayan_student_login('9833300001', 'Welcome Kid', null)->>'token';
  assert (public.udayan_welcome_feedback_status(tok)->>'pending')::boolean, 'new account is pending';
  assert public.udayan_welcome_feedback(tok, 0)->>'error' = 'BAD_STARS';
  assert (public.udayan_welcome_feedback(tok, 5, 'love it')->>'ok')::boolean;
  assert not (public.udayan_welcome_feedback_status(tok)->>'pending')::boolean, 'not pending after answering';
  perform public.udayan_welcome_feedback(tok, 1, 'again');  -- second answer is ignored
  r := public.udayan_o_feedback(ot);
  assert (r->>'welcome_count')::int = 1 and (r->>'count')::int = 0, 'welcome kept apart from class feedback';
  assert (r->'welcome'->0->>'comment') = 'love it';
  tok := public.udayan_student_login('9833300002', 'Skip Kid', null)->>'token';
  perform public.udayan_welcome_feedback(tok, null, null, true);
  assert not (public.udayan_welcome_feedback_status(tok)->>'pending')::boolean, 'skip counts';
  assert (public.udayan_o_feedback(ot)->>'welcome_count')::int = 1, 'skip stores nothing';

  -- event attendance
  perform public.udayan_o_show_create(ot, 'Attendance Night', current_date, 'music', array['Act A', 'Act B']);
  select id into showid from udayan.shows where title = 'Attendance Night';
  select a.code into qr from udayan.artists a where show_id = showid order by id limit 1;
  perform public.udayan_capture(qr, 'Guest One', '9811100001');
  perform public.udayan_capture(qr, 'Guest Two', '9811100002');
  perform public.udayan_capture(qr, 'Guest One', '9811100001');            -- same person again: still one attendance
  perform public.udayan_capture(qr, 'Existing Student', '9833300001');
  r := public.udayan_o_show_attendance(ot, showid);
  assert (r->>'total')::int = 3, 'three people attended: ' || (r->>'total');
  assert (r->>'students')::int = 1, 'one is a student';
  assert jsonb_array_length(r->'rows') = 3;
  assert (r->'rows'->0->>'name') = 'Guest One', 'ordered by check-in time';
  assert public.udayan_o_show_attendance(ot, 999999)->>'error' = 'GONE';
  raise notice 'test_08 ok';
end $$;
