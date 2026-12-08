update udayan.settings set value = 'false' where key = 'approval_required';
-- join/leave keeps interests in sync
do $$
declare tok text; a bigint; b bigint; c bigint; r jsonb;
begin
  select id into a from udayan.classes where active and kind = 'art' order by id limit 1;
  select id into b from udayan.classes where active and kind = 'art' order by id offset 1 limit 1;
  select id into c from udayan.classes where active and kind = 'dance' order by id limit 1;
  tok := public.udayan_student_login('9822211111', 'Sync Test', null)->>'token';
  assert (public.udayan_my_interests(tok)->'kinds') = '[]'::jsonb, 'starts empty';
  r := public.udayan_set_class(tok, a, true);
  assert (r->'kinds') = '["art"]'::jsonb, 'join art adds art interest';
  r := public.udayan_set_class(tok, c, true);
  assert (r->'kinds') = '["art","dance"]'::jsonb, 'join dance adds dance';
  r := public.udayan_set_class(tok, b, true);
  r := public.udayan_set_class(tok, a, false);
  assert (r->'kinds') = '["art","dance"]'::jsonb, 'leaving one of two art classes keeps art';
  r := public.udayan_set_class(tok, b, false);
  assert (r->'kinds') = '["dance"]'::jsonb, 'leaving last art class drops art';
  assert (public.udayan_games(tok)->'quizzes') is not null;
  r := public.udayan_set_class(tok, 999999, true); assert r->>'error' = 'GONE', 'unknown class';
  raise notice 'test_06 ok';
end $$;
