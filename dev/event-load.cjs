// Event night: ~150 guests check in within seconds (some twice, some from the same phone at the same instant), and a guest on bad wifi is not lost.
// Usage: bash dev/reset-db.sh && node dev/server.mjs & node dev/event-load.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const B = process.env.BASE || 'http://localhost:5173';
const api = async (fn, b = {}) => { const r = await fetch(B + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); const j = await r.json(); if (!r.ok) throw new Error(fn + ': ' + JSON.stringify(j)); return j; };
(async () => {
  const ot = (await api('udayan_owner_login', { p_pin: '1234' })).token;
  const mk = await api('udayan_o_show_create', { p_token: ot, p_title: 'Load Night', p_date: new Date().toISOString().slice(0, 10), p_kind: 'music', p_artists: ['Act One', 'Act Two', 'Act Three'] });
  assert.ok(mk.ok, JSON.stringify(mk));
  const crowd = await api('udayan_o_crowd', { p_token: ot });
  const codes = crowd.shows.find((s) => s.title === 'Load Night').artists.map((a) => a.code);
  assert.equal(codes.length, 3);
  // one real student, who must stay out of the "event guests" list
  await api('udayan_student_login', { p_phone: '9000000001', p_name: 'Existing Student', p_class_ids: null });

  const N = 150, unique = 140;
  const jobs = Array.from({ length: N }, (_, i) => {
    const u = i % unique; // 10 phones appear twice, at the same instant
    const phone = u === 0 ? '9000000001' : String(9100000000 + u);
    return api('udayan_capture', { p_code: codes[i % 3], p_name: `Guest ${u}`, p_phone: phone, p_answers: null, p_result: null, p_consent: true });
  });
  const t0 = Date.now(); const res = await Promise.all(jobs); const ms = Date.now() - t0;
  assert.ok(res.every((r) => r.ok), 'every check-in accepted');
  const leads = await api('udayan_o_leads', { p_token: ot, p_limit: 200, p_offset: 0, p_scope: 'all' });
  assert.equal(leads.total, unique, 'one contact per phone, none lost: ' + leads.total);
  const ev = await api('udayan_o_leads', { p_token: ot, p_limit: 200, p_offset: 0, p_scope: 'event' });
  assert.equal(ev.total, unique - 1, 'event guests exclude the existing student');
  assert.ok(ev.rows.every((r) => !r.student), 'no students in event scope');
  const exp = await api('udayan_o_leads_export', { p_token: ot, p_scope: 'event' });
  assert.ok(exp.rows.length >= unique - 1 && exp.rows.every((r) => r.phone && r.name), 'export rows: ' + exp.rows.length);
  console.log(`${N} simultaneous check-ins in ${ms}ms → ${leads.total} contacts, ${ev.total} event guests, ${exp.rows.length} export rows`);

  // a guest on bad wifi: the scan page keeps the entry and delivers it when the connection returns
  const br = await chromium.launch(); const errs = [];
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  let blocked = true;
  await ctx.route('**/rpc/udayan_capture', (route) => (blocked ? route.abort('internetdisconnected') : route.continue()));
  await p.goto(B + '/#/show/' + codes[0]); await p.waitForSelector('input');
  const inputs = await p.$$('input'); await inputs[0].fill('Wifi Guest'); await inputs[1].fill('98000 12345');
  await p.click('button.primary, button:has-text("Check in")');
  await p.waitForSelector('.show-main:not(.gate)', { timeout: 15000 });
  assert.ok(/checked in|play|follow/i.test(await p.innerText('body')), 'guest sees the checked-in screen despite no connection');
  assert.equal(JSON.parse(await p.evaluate(() => localStorage.getItem('ud.capq') || '[]')).length, 1, 'entry kept on the phone');
  blocked = false; await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await p.waitForFunction(() => (localStorage.getItem('ud.capq') || '[]') === '[]', null, { timeout: 10000 });
  const after = await api('udayan_o_leads', { p_token: ot, p_q: 'Wifi Guest', p_limit: 5, p_offset: 0, p_scope: 'event' });
  assert.equal(after.total, 1, 'queued guest arrived once the connection came back');
  assert.deepEqual(errs, [], 'no page errors');
  await br.close(); console.log('EVENT LOAD PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
