// Front-desk "due now" window: classes appear LEAD hours before start (all concurrent classes together), far/old ones stay out.
// Usage: bash dev/reset-db.sh && node dev/server.mjs & node dev/admin-window.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const B = process.env.BASE || 'http://localhost:5173';
const api = async (fn, b = {}) => (await fetch(B + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
const ist = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
const f = (x) => String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0');
const mins = (n, m) => new Date(+n + m * 60000);
(async () => {
  const n = ist(), h = n.getHours();
  if (h < 4 || h >= 18) { console.log('SKIP: run between 04:00 and 18:00 IST so the test classes fit inside one day'); return; }
  const ot = (await api('udayan_owner_login', { p_pin: '1234' })).token;
  assert.ok(ot, 'owner login');
  assert.ok((await api('udayan_o_admin_pin', { p_token: ot, p_pin: '4321' })).ok);
  const day = [n.getDay()];
  const save = (name, kind, s, e) => api('udayan_o_class_save', { p_token: ot, p_id: null, p_name: name, p_kind: kind, p_days: day, p_start: f(s), p_end: f(e) });
  const info0 = await api('udayan_public_info');
  for (const c of info0.classes) await api('udayan_o_class_remove', { p_token: ot, p_id: c.id }); // clean slate
  const soon = mins(n, 90);
  await save('Dance Due', 'dance', soon, mins(soon, 60));
  await save('Art Due', 'art', soon, mins(soon, 60));
  await save('Far Away', 'music', mins(n, 330), mins(n, 390));       // starts in 5h30 -> outside the 3h lead
  await save('Long Gone', 'art', mins(n, -240), mins(n, -180));       // ended 3h ago -> outside the 1h tail
  const cls = (await api('udayan_public_info')).classes; const id = (nm) => cls.find((c) => c.name === nm).id;
  const join = async (name, phone, names) => api('udayan_student_login', { p_phone: phone, p_name: name, p_class_ids: names.map(id) });
  await join('Dancer One', '9800011111', ['Dance Due']);
  await join('Artist One', '9800022222', ['Art Due']);
  await join('Both Two', '9800033333', ['Dance Due', 'Art Due']);
  await join('Far Fan', '9800044444', ['Far Away']);
  await join('Gone Gal', '9800055555', ['Long Gone']);

  const br = await chromium.launch(); const errs = [];
  const p = await (await br.newContext({ viewport: { width: 1000, height: 800 }, timezoneId: 'Asia/Kolkata' })).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(B + '/#/admin'); await p.waitForSelector('.keypad');
  for (const d of '4321') await p.click(`.keypad button:text-is("${d}")`); await p.click('.keypad .go');
  await p.waitForSelector('.adm-class');
  let txt = await p.innerText('.adm');
  const secs = await p.$$eval('.adm-class', (e) => e.map((x) => x.dataset.class));
  assert.deepEqual(secs.sort(), ['Art Due', 'Dance Due'], 'only classes within 3h are shown, concurrent classes together');
  for (const nm of ['Dancer One', 'Artist One', 'Both Two']) assert.ok(txt.includes(nm), nm + ' listed');
  assert.ok(!txt.includes('Far Fan') && !txt.includes('Gone Gal'), 'far / long-ended classes stay hidden');
  assert.equal((txt.match(/Both Two/g) || []).length, 2, 'student in both classes appears under each');
  assert.ok(/Due now\s*2/.test(txt) && /All today\s*4/.test(txt), 'tab counts');
  console.log('due window ok: Art + Dance together, Far/Gone hidden');

  // confirming in one class does not affect the other
  await p.click('.adm-class[data-class="Dance Due"] .adm-row:has-text("Both Two") .adm-b.yes');
  await p.waitForSelector('.adm-class[data-class="Dance Due"] .adm-row:has-text("Both Two") .status.done');
  assert.ok(await p.$('.adm-class[data-class="Art Due"] .adm-row:has-text("Both Two") .status:not(.done)'), 'other class untouched');
  console.log('per-class confirm ok');

  // All today shows every class; Far Away reachable there
  await p.click('#adm-all'); await p.waitForSelector('.adm-tabs');
  await p.click('.adm-tabs .chip:has-text("Far Away")');
  assert.ok((await p.innerText('.adm')).includes('Far Fan'), 'all-today lists far class students');
  await p.click('#adm-due'); await p.waitForSelector('.adm-class');
  console.log('all-today tab ok');

  // a class that just fell out of the window but has a waiting self-mark stays visible
  const tok = (await api('udayan_student_login', { p_phone: '9800055555' })).token;
  const gone = id('Long Gone');
  await api('udayan_o_class_save', { p_token: ot, p_id: gone, p_name: 'Long Gone', p_kind: 'art', p_days: day, p_start: f(mins(n, -5)), p_end: f(mins(n, 55)) });
  await api('udayan_o_class_save', { p_token: ot, p_id: id('Dance Due'), p_name: 'Dance Due', p_kind: 'dance', p_days: day, p_start: f(mins(n, 240)), p_end: f(mins(n, 300)) });
  assert.ok(tok);
  const m = await api('udayan_mark_attendance', { p_token: tok, p_class_id: gone }); assert.ok(m.ok, JSON.stringify(m));
  await api('udayan_o_class_save', { p_token: ot, p_id: gone, p_name: 'Long Gone', p_kind: 'art', p_days: day, p_start: f(mins(n, -300)), p_end: f(mins(n, -200)) });
  await p.reload(); await p.waitForSelector('.adm-class');
  const secs2 = await p.$$eval('.adm-class', (e) => e.map((x) => x.dataset.class));
  assert.ok(secs2.includes('Long Gone'), 'class with a waiting self-mark stays on the desk');
  assert.ok(!secs2.includes('Dance Due'), 'class moved to 4h away leaves the list');
  console.log('pending stays, far leaves ok');

  assert.deepEqual(errs, [], 'no page errors');
  await br.close(); console.log('ADMIN WINDOW PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
