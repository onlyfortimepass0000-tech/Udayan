update udayan.settings set value = 'false' where key = 'approval_required';
-- Interests / people feed / demand (time-independent). Run after test.sql; wipes udayan data first.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', msg; end if; raise notice 'ok   - %', msg; end $$;
truncate udayan.attendance, udayan.ledger, udayan.task_claims, udayan.task_opens, udayan.game_plays, udayan.redemptions, udayan.lead_entries, udayan.leads,
         udayan.artists, udayan.shows, udayan.session_overrides, udayan.enrollments, udayan.sessions, udayan.owner_attempts, udayan.interests,
         udayan.students restart identity cascade;
do $$
declare r jsonb; tok text; tok2 text; otok text;
begin
  r := public.udayan_student_login('9123456701', 'First Student'); tok := r->>'token';
  r := public.udayan_student_login('9123456702', 'Second Student'); tok2 := r->>'token';
  r := public.udayan_owner_login('1234'); otok := r->>'token';
  perform public.udayan_set_interests(tok, array['dance', 'dance', 'bogus']);
  perform pg_temp.ok(public.udayan_my_interests(tok)->'kinds' = '["dance"]'::jsonb, 'interests: valid kinds saved, junk dropped');
  perform public.udayan_set_interests(tok, array['art']);
  perform pg_temp.ok(public.udayan_my_interests(tok)->'kinds' = '["art"]'::jsonb, 'interests: saving replaces the previous choice');
  perform public.udayan_set_interests(tok2, array['dance']);
  insert into udayan.leads (phone, name) values ('9811111112', 'Walk In Fan'), ('9123456702', 'Second Student');
  r := public.udayan_o_people(otok);
  perform pg_temp.ok(r->'recent'->0->>'name' = 'Second Student' and r->'recent'->1->>'name' = 'First Student', 'people: newest sign-up first');
  perform pg_temp.ok((r->>'prospects_total')::int = 1 and r->'prospects'->0->>'name' = 'Walk In Fan', 'people: show-night contact listed, existing students not duplicated');
  perform pg_temp.ok(r->'recent'->0->>'wants' = 'dance', 'people: stated interest shows against the student');
  r := public.udayan_o_demand(otok);
  perform pg_temp.ok((select (k->>'interested')::int from jsonb_array_elements(r->'kinds') k where k->>'kind' = 'dance') = 1, 'demand: dance has 1 interested student');
  perform pg_temp.ok((select (k->>'classes')::int from jsonb_array_elements(r->'kinds') k where k->>'kind' = 'dance') = 2, 'demand: counts scheduled classes per kind');
  perform pg_temp.ok((r->>'sample')::boolean, 'demand: seeded timetable is flagged as a sample');
  perform public.udayan_o_class_save(otok, null, 'Salsa Beginners', 'dance', array[2]::smallint[], '18:00', '19:00');
  r := public.udayan_o_demand(otok);
  perform pg_temp.ok(not (r->>'sample')::boolean, 'demand: editing the timetable clears the sample flag');
  perform pg_temp.ok((select (k->>'classes')::int from jsonb_array_elements(r->'kinds') k where k->>'kind' = 'dance') = 3, 'demand: new class counted');
  begin perform public.udayan_o_people(tok); perform pg_temp.ok(false, 'student token must not open owner'); exception when others then perform pg_temp.ok(sqlerrm = 'UNAUTHORIZED', 'people: students cannot call owner RPC'); end;
end $$;
\echo ALL 04 TESTS PASSED
