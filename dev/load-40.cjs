// Load test: ~40 students all use the app at the same time (first login + every tab), while the owner and front desk are busy.
// Usage: bash dev/reset-db.sh && node dev/server.mjs & node dev/load-40.cjs
const { execFileSync } = require('node:child_process');
const B = process.env.BASE || 'http://localhost:5173';
const N = Number(process.env.N || 40);
const api = async (fn, b = {}) => { const t = performance.now(); const r = await fetch(B + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); const j = await r.json(); return { j, ms: performance.now() - t, status: r.status }; };
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
(async () => {
  // roster: N approved students enrolled in the real batches
  const sql = `with n as (select g, '98${'00000000'}'::text as z from generate_series(1,${N}) g),
    st as (insert into udayan.students (phone, name, status, status_at) select '98' || lpad(g::text, 8, '0'), 'Load Student ' || g, 'active', now() from n returning id),
    en as (insert into udayan.enrollments (student_id, class_id, since) select st.id, (select id from udayan.classes where active order by sort offset (st.id % 7) limit 1), current_date from st returning 1)
    select count(*) from en;`;
  execFileSync('psql', ['-q', '-d', 'udayan_dev', '-c', sql]);
  const ot = (await api('udayan_owner_login', { p_pin: '1234' })).j.token;
  const lat = {}; const rec = (k, ms) => (lat[k] ||= []).push(ms);
  let fails = 0;
  const t0 = performance.now();
  // every student: log in, then open every tab, at the same moment
  await Promise.all(Array.from({ length: N }, async (_, i) => {
    const ph = '98' + String(i + 1).padStart(8, '0');
    const l = await api('udayan_student_login', { p_phone: ph, p_name: 'Load Student ' + (i + 1) }); rec('student_login', l.ms);
    if (!l.j.ok) { fails++; return; }
    const tk = l.j.token;
    for (const fn of ['udayan_me', 'udayan_att_today', 'udayan_tasks', 'udayan_games', 'udayan_loyalty', 'udayan_history', 'udayan_my_interests', 'udayan_public_info', 'udayan_rewards']) {
      const r = await api(fn, fn === 'udayan_public_info' ? {} : { p_token: tk }); rec(fn, r.ms); if (r.status >= 400 || r.j?.error) { fails++; console.log('FAIL', fn, JSON.stringify(r.j).slice(0, 120)); }
    }
  }));
  const wall = performance.now() - t0;
  // owner + front desk at the same time as a second wave of students
  const adminPin = (await api('udayan_o_admin_pin', { p_token: ot, p_pin: '4321' })).j; const at = (await api('udayan_admin_login', { p_pin: '4321' })).j.token;
  const cls = (await api('udayan_public_info')).j.classes;
  const t1 = performance.now();
  await Promise.all([
    ...Array.from({ length: 10 }, async () => { for (const fn of ['udayan_o_students', 'udayan_o_attendance', 'udayan_o_loyalty', 'udayan_o_approvals', 'udayan_o_tasks', 'udayan_o_crowd']) { const r = await api(fn, { p_token: ot }); rec(fn, r.ms); if (r.status >= 400) { fails++; console.log('FAIL', fn, JSON.stringify(r.j).slice(0, 120)); } } }),
    ...Array.from({ length: 10 }, async () => { for (const c of cls) { const r = await api('udayan_a_roster', { p_token: at, p_class_id: c.id }); rec('a_roster', r.ms); if (r.status >= 400) { fails++; console.log('FAIL roster', JSON.stringify(r.j).slice(0, 120)); } } const r2 = await api('udayan_a_classes', { p_token: at }); rec('a_classes', r2.ms); }),
  ]);
  const wall2 = performance.now() - t1;
  console.log(`\n${N} students × 10 calls each at once: ${wall.toFixed(0)} ms total; owner + desk burst: ${wall2.toFixed(0)} ms total; failures: ${fails}`);
  console.log('call'.padEnd(26), 'n'.padStart(4), 'p50'.padStart(7), 'p95'.padStart(7), 'max'.padStart(7));
  let worst = 0;
  for (const [k, a] of Object.entries(lat)) { worst = Math.max(worst, Math.max(...a)); console.log(k.padEnd(26), String(a.length).padStart(4), pct(a, 0.5).toFixed(0).padStart(7), pct(a, 0.95).toFixed(0).padStart(7), Math.max(...a).toFixed(0).padStart(7)); }
  if (fails) { console.error('LOAD TEST FAILED'); process.exit(1); }
  console.log(`\nLOAD TEST PASSED (slowest single call ${worst.toFixed(0)} ms)`);
})().catch((e) => { console.error(e); process.exit(1); });
