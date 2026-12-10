-- 15: referrals, give/take coins, interests. Run after a fresh reset.
do $$
declare ot text := (public.udayan_owner_login('1234')->>'token'); at_ text; r jsonb; cid bigint; ref bigint; code text; f1 bigint; f2 bigint; f3 bigint;
begin
  perform public.udayan_o_admin_pin(ot, '4321'); at_ := public.udayan_admin_login('4321')->>'token';
  select id into cid from udayan.classes where active order by sort limit 1;
  -- a referrer (approved student) with a code
  perform public.udayan_student_login('9855500001', 'Riya Referrer', array[cid]);
  ref := (select id from udayan.students where phone = '9855500001');
  perform public.udayan_o_student_decide(ot, ref, true);
  code := (select referral_code from udayan.students where id = ref);
  assert code ~ '^UD[A-Z2-9]{5}$', 'every student has a code: ' || coalesce(code, 'null');
  r := public.udayan_student_login('9855500001');
  assert (public.udayan_my_referral(r->>'token')->>'code') = code, 'student sees their code';

  -- friends join with the code; wrong code is refused; own code refused
  assert public.udayan_student_login('9855500009', 'Nope', array[cid], null, 'UDXXXXX')->>'error' = 'BAD_REF', 'bad code refused';
  assert not exists (select 1 from udayan.students where phone = '9855500009'), 'bad code creates no account';
  perform public.udayan_student_login('9855500002', 'Friend One',   array[cid], null, lower(code));
  perform public.udayan_student_login('9855500003', 'Friend Two',   array[cid], null, code);
  perform public.udayan_student_login('9855500004', 'Friend Three', array[cid], null, code);
  f1 := (select id from udayan.students where phone = '9855500002'); f2 := (select id from udayan.students where phone = '9855500003'); f3 := (select id from udayan.students where phone = '9855500004');
  r := public.udayan_o_approvals(ot);
  assert exists (select 1 from jsonb_array_elements(r->'rows') x where x->>'name' = 'Friend One' and x->>'referrer' = 'Riya Referrer'), 'approval card shows who referred';
  perform public.udayan_o_student_decide(ot, f1, true); perform public.udayan_o_student_decide(ot, f2, true); perform public.udayan_o_student_decide(ot, f3, true);
  assert udayan.balance(f1) = 100, 'friend gets the usual 100 only';
  assert udayan.balance(ref) = 100, 'nothing paid before a class is confirmed';

  -- paid on the friend's first Confirm final; ticks alone pay nothing
  perform public.udayan_a_mark(at_, cid, f1, true);
  assert udayan.balance(ref) = 100, 'a tick pays nothing';
  perform public.udayan_a_finalize(at_, cid, f1);
  assert udayan.balance(ref) = 225, 'referrer +125 on first confirmed class';
  assert (select referral_state from udayan.students where id = f1) = 'paid';
  perform public.udayan_a_finalize(at_, cid, f1);
  assert udayan.balance(ref) = 225, 'never paid twice';
  -- owner cancels friend two before it pays
  assert (public.udayan_o_referral_remove(ot, f2)->>'ok')::boolean;
  perform public.udayan_a_mark(at_, cid, f2, true); perform public.udayan_a_finalize(at_, cid, f2);
  assert udayan.balance(ref) = 225, 'removed referral does not pay';
  assert public.udayan_o_referral_remove(ot, f1)->>'error' = 'PAID', 'cannot remove a paid referral';
  -- limit of 2 paid: raise to pay another, lower to block
  perform public.udayan_o_referral_settings(ot, 125, 1);
  perform public.udayan_a_mark(at_, cid, f3, true); perform public.udayan_a_finalize(at_, cid, f3);
  assert udayan.balance(ref) = 225 and (select referral_state from udayan.students where id = f3) = 'over_limit', 'over the limit pays nothing';
  assert (public.udayan_o_referral_settings(ot, 150, 2)->>'coins')::int = 150, 'reward is editable';
  assert (select coins from udayan.tasks where title = 'Bring a friend to a trial class') = 150, 'task follows the reward';

  -- give / take coins
  r := public.udayan_o_coins_adjust(ot, ref, 50, 'Birthday');
  assert (r->>'balance')::int = 275, 'give coins';
  assert public.udayan_o_coins_adjust(ot, ref, -200000, 'x')->>'error' = 'BAD_AMOUNT', 'huge amount refused';
  assert public.udayan_o_coins_adjust(ot, ref, -1000, 'x')->>'error' = 'TOO_LOW', 'cannot go below zero';
  assert (public.udayan_o_coins_adjust(ot, ref, -75, 'Correction')->>'balance')::int = 200, 'take coins';
  assert exists (select 1 from udayan.ledger where student_id = ref and reason = 'adjust' and label = 'Correction' and delta = -75), 'shows in history';
  assert public.udayan_o_coins_adjust(ot, ref, 0, 'x')->>'error' = 'BAD_AMOUNT', 'zero refused';

  -- edit interests + attach a referrer by hand
  r := public.udayan_o_student_save(ot, f2, 'Friend Two', '9855500003', array[cid], array['music'], code);
  assert (r->>'ok')::boolean, r::text;
  assert (select referral_state from udayan.students where id = f2) = 'waiting', 'owner can re-attach a removed referral';
  assert exists (select 1 from udayan.interests where student_id = f2 and kind = 'music'), 'interest saved';
  r := public.udayan_o_student_detail(ot, f2);
  assert r->>'referrer' = 'Riya Referrer' and jsonb_array_length(r->'kinds') >= 1, 'detail has referrer and interests';
  assert public.udayan_o_student_save(ot, f2, 'Friend Two', '9855500003', array[cid], null, 'NOPE')->>'error' = 'BAD_REF';
  raise notice 'test_15 ok';
end $$;
