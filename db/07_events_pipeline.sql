-- Event check-in hardening + event-guest data for the owner.
-- 1) udayan_capture: safe when many phones check in at the same instant (no unique-violation errors, no lost entries).
create or replace function public.udayan_capture(p_code text, p_name text, p_phone text,
                                                 p_answers jsonb default null, p_result text default null, p_consent boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = udayan, pg_temp as $$
declare
  ph text := udayan.norm_phone(p_phone);
  nm text := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
  a udayan.artists%rowtype; sh udayan.shows%rowtype; l_id bigint; existed boolean := true; ins bigint;
begin
  if length(nm) < 2 or length(nm) > 60 then
    return jsonb_build_object('ok', false, 'error', 'BAD_NAME', 'message', 'Please enter your name.');
  end if;
  if ph is null then
    return jsonb_build_object('ok', false, 'error', 'BAD_PHONE', 'message', 'Please enter a valid 10-digit mobile number.');
  end if;
  select * into a from udayan.artists where code = upper(btrim(coalesce(p_code, '')));
  if found then select * into sh from udayan.shows where id = a.show_id and deleted_at is null; end if;
  insert into udayan.leads (phone, name, first_artist_id, consent_at)
  values (ph, nm, case when sh.id is not null then a.id end, case when p_consent then now() end)
  on conflict (phone) do nothing returning id into l_id;
  if l_id is not null then existed := false;
  else
    select id into l_id from udayan.leads where phone = ph;
    update udayan.leads set consent_at = coalesce(consent_at, case when p_consent then now() end) where id = l_id;
  end if;
  insert into udayan.lead_entries (lead_id, show_id, artist_id, result_key, answers)
  values (l_id, sh.id, case when sh.id is not null then a.id end, left(p_result, 40), p_answers)
  on conflict do nothing returning id into ins;
  return jsonb_build_object('ok', true, 'already', ins is null, 'new_contact', not existed,
    'is_student', exists (select 1 from udayan.students where phone = ph),
    'artist', case when sh.id is not null then a.name end, 'show', sh.title);
end $$;

-- 2) owner: contacts list with an "event guests only" scope (people who are NOT students)
drop function if exists public.udayan_o_leads(text, text, int, int);
create or replace function public.udayan_o_leads(p_token text, p_q text default null, p_limit int default 50, p_offset int default 0, p_scope text default 'all') returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare q text := nullif(btrim(coalesce(p_q, '')), ''); ev boolean := coalesce(p_scope, 'all') = 'event';
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true,
    'total', (select count(*) from udayan.leads l where (q is null or l.name ilike '%' || q || '%' or l.phone like '%' || q || '%')
                and (not ev or not exists (select 1 from udayan.students s where s.phone = l.phone))),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'phone', x.phone, 'demo', x.demo, 'artist', x.artist, 'show', x.show,
                'result', x.result_key, 'at', x.at, 'student', x.is_student) order by x.at desc), '[]')
              from (select l.name, l.phone, l.demo, l.first_seen_at as at,
                           (select a.name from udayan.artists a where a.id = l.first_artist_id) as artist,
                           (select s.title from udayan.lead_entries e join udayan.shows s on s.id = e.show_id where e.lead_id = l.id order by e.created_at limit 1) as show,
                           (select e.result_key from udayan.lead_entries e where e.lead_id = l.id order by e.created_at desc limit 1) as result_key,
                           exists (select 1 from udayan.students s where s.phone = l.phone) as is_student
                      from udayan.leads l where (q is null or l.name ilike '%' || q || '%' or l.phone like '%' || q || '%')
                       and (not ev or not exists (select 1 from udayan.students s where s.phone = l.phone))
                     order by l.first_seen_at desc limit least(coalesce(p_limit, 50), 200) offset greatest(coalesce(p_offset, 0), 0)) x));
end $$;

-- 3) owner: every event entry (one row per check-in) for download
create or replace function public.udayan_o_leads_export(p_token text, p_scope text default 'event') returns jsonb
language plpgsql stable security definer set search_path = udayan, pg_temp as $$
declare ev boolean := coalesce(p_scope, 'event') = 'event';
begin
  perform udayan.owner_check(p_token);
  return jsonb_build_object('ok', true, 'rows', (select coalesce(jsonb_agg(r order by r.at desc), '[]') from (
    select l.name, l.phone, coalesce(s.title, '') as show, coalesce(a.name, '') as artist,
           coalesce(e.result_key, '') as result, (e.created_at at time zone 'Asia/Kolkata') as at,
           exists (select 1 from udayan.students st where st.phone = l.phone) as student
      from udayan.lead_entries e join udayan.leads l on l.id = e.lead_id
      left join udayan.shows s on s.id = e.show_id left join udayan.artists a on a.id = e.artist_id
     where not ev or not exists (select 1 from udayan.students st where st.phone = l.phone)
     order by e.created_at desc limit 5000) r));
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('udayan_capture', 'udayan_o_leads', 'udayan_o_leads_export') loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('grant execute on function %s to anon', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
