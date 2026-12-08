-- 11: clean up leftovers of removed features (Instagram-follow task, coin vouchers) and keep sample data free of them.
update udayan.task_claims c set status = 'rejected', decided_at = now()
  from udayan.tasks t where t.id = c.task_id and t.deleted_at is not null and c.status = 'pending';
delete from udayan.ledger where reason = 'redeem' and student_id in (select id from udayan.students where demo);
delete from udayan.redemptions where student_id in (select id from udayan.students where demo) and status = 'pending';

create or replace function public.udayan_o_demo_load(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare
  names text[] := array['Aarav Shah','Diya Mehta','Kabir Joshi','Anaya Desai','Vihaan Patel','Myra Kulkarni','Reyansh Nair','Ira Sharma',
    'Advait Rao','Saanvi Iyer','Arjun Gupta','Kiara Bose','Ishaan Verma','Meera Pillai','Dev Malhotra','Tara Kapoor','Rohan Deshmukh',
    'Navya Reddy','Aditya Menon','Zara Khan','Yash Thakur','Anika Jain','Veer Chauhan','Riya Banerjee','Krish Agarwal','Pari Sethi',
    'Neel Parekh','Aisha Qureshi','Om Bhatt','Sia Naidu'];
  lead_names text[] := array['Aman','Bhavna','Chirag','Dipti','Esha','Farhan','Gauri','Harsh','Isha','Jay','Komal','Lakshmi','Manish','Nisha',
    'Omkar','Pooja','Qasim','Rahul','Sneha','Tanvi','Uday','Vidya','Wasim','Yamini','Zubin','Anjali','Bunty','Charu','Deepak','Ekta'];
  last_names text[] := array['Shah','Mehta','Joshi','Patil','Naik','Rane','Gupta','Sawant','Pandey','Jain','Khan','Das','Menon','Rao','Kamat'];
  cls bigint[]; c udayan.classes%rowtype; sid bigint; i int; w int; d date; today date := udayan.ist_today();
  profile text; p numeric; start_wk int; end_wk int; total int; join_d date; k int; enrolled bigint[]; sh bigint; a_ids bigint[]; aid bigint;
  counts int[] := array[31, 22, 14, 8]; styles text[] := array['Soulful acoustic', 'Indie & jazz', 'Bollywood unplugged', 'Classical fusion'];
  artist_names text[] := array['Rohan Kapoor', 'Mira & the Strings', 'Sahil Anand', 'Tanmay Raag'];
  lid bigint; n int;
begin
  perform udayan.owner_check(p_token);
  if exists (select 1 from udayan.students where demo) then return jsonb_build_object('ok', true, 'already', true); end if;
  select array_agg(id order by sort) into cls from udayan.classes where active;
  if cls is null then return jsonb_build_object('ok', false, 'message', 'Add at least one class first.'); end if;

  for i in 1..array_length(names, 1) loop
    profile := case when i <= 17 then 'active' when i <= 25 then 'slipping' else 'new' end;
    start_wk := case profile when 'active' then 9 - (i % 4) * 2 when 'slipping' then 9 else 1 end;
    end_wk   := case profile when 'active' then 0 when 'slipping' then 3 + (i % 4) else 0 end;
    p := case profile when 'active' then 0.85 - (i % 3) * 0.1 when 'slipping' then 0.7 else 0.9 end;
    join_d := today - (start_wk * 7 + 2 + (i % 5));
    insert into udayan.students (phone, name, joined_at, last_seen, demo)
    values ('61000' || lpad(i::text, 5, '0'), names[i], (join_d::timestamp at time zone 'Asia/Kolkata'), now(), true) returning id into sid;
    -- 1–3 enrolled classes
    enrolled := array[cls[1 + (i % array_length(cls, 1))]];
    if i % 3 = 0 then enrolled := enrolled || cls[1 + ((i + 3) % array_length(cls, 1))]; end if;
    enrolled := (select array_agg(distinct e) from unnest(enrolled) e);
    insert into udayan.enrollments (student_id, class_id) select sid, unnest(enrolled);
    insert into udayan.ledger (student_id, delta, reason, label, created_at) values (sid, 20, 'welcome', 'Welcome to Udayan', join_d::timestamp at time zone 'Asia/Kolkata');
    total := 0;
    for w in reverse start_wk..end_wk loop
      for k in 1..array_length(enrolled, 1) loop
        select * into c from udayan.classes where id = enrolled[k];
        d := (date_trunc('week', today)::date - 7 * w) + ((c.days[1] + 6) % 7);
        continue when d > today or d < join_d or random() > p;
        insert into udayan.attendance (student_id, class_id, day, marked_at, coins)
        values (sid, c.id, d, (d + c.start_time + interval '3 minutes') at time zone 'Asia/Kolkata', 10) on conflict do nothing;
        if found then
          total := total + 1;
          insert into udayan.ledger (student_id, delta, reason, label, created_at)
          values (sid, 10, 'attendance', c.name, (d + c.start_time + interval '3 minutes') at time zone 'Asia/Kolkata');
          if total in (5, 12, 25) then
            insert into udayan.ledger (student_id, delta, reason, label, created_at)
            values (sid, case total when 5 then 25 when 12 then 40 else 75 end, 'level', 'Level up', (d + c.start_time + interval '3 minutes') at time zone 'Asia/Kolkata');
          end if;
        end if;
      end loop;
    end loop;
  end loop;

  -- a past show night with 4 musicians
  insert into udayan.shows (title, show_date, kind, demo, created_at)
  values ('Sample · Sunday Sunset Sessions', today - 12, 'music', true, now() - interval '12 days') returning id into sh;
  a_ids := '{}';
  for i in 1..4 loop
    insert into udayan.artists (show_id, name, style, code, created_at) values (sh, artist_names[i], styles[i], 'DEMO' || lpad(i::text, 2, '0'), now() - interval '12 days') returning id into aid;
    a_ids := a_ids || aid;
  end loop;
  n := 0;
  for i in 1..4 loop
    for k in 1..counts[i] loop
      n := n + 1;
      insert into udayan.leads (phone, name, first_artist_id, first_seen_at, consent_at, demo)
      values ('62000' || lpad(n::text, 5, '0'), lead_names[1 + (n % array_length(lead_names, 1))] || ' ' || last_names[1 + ((n * 7) % array_length(last_names, 1))],
              a_ids[i], now() - interval '12 days' + (n || ' minutes')::interval, now() - interval '12 days', true) returning id into lid;
      insert into udayan.lead_entries (lead_id, show_id, artist_id, result_key, created_at)
      values (lid, sh, a_ids[i], (array['dreamer', 'groover', 'storyteller', 'rebel', 'romantic'])[1 + (n % 5)], now() - interval '12 days' + (n || ' minutes')::interval);
    end loop;
  end loop;
  return jsonb_build_object('ok', true);
end $$;
