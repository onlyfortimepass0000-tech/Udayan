// Owner: approve new people, cancel/reinstate a membership, edit loyalty rewards, WhatsApp review message on the event attendance sheet.
// Usage: bash dev/reset-db.sh && node dev/server.mjs & node dev/owner-membership.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const B = process.env.BASE || 'http://localhost:5173';
const api = async (fn, b = {}) => (await fetch(B + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
(async () => {
  const ot = (await api('udayan_owner_login', { p_pin: '1234' })).token;
  assert.ok((await api('udayan_o_social_save', { p_token: ot, p_instagram: 'udayan.art', p_google_review: 'https://g.page/r/udayan-test/review', p_whatsapp: '919800000000' })).ok);
  const cls = (await api('udayan_public_info')).classes;
  const r1 = await api('udayan_student_login', { p_phone: '9811100001', p_name: 'Newbie Nina', p_class_ids: [cls[0].id], p_kinds: [] });
  assert.equal(r1.error, 'PENDING'); assert.ok(!r1.token, 'no token while pending');

  const br = await chromium.launch(); const errs = [];
  const p = await (await br.newContext({ viewport: { width: 430, height: 900 } })).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(B + '/#/owner'); await p.waitForSelector('.keypad');
  for (const d of '1234') await p.click(`.keypad button:text-is("${d}")`); await p.click('.keypad .go');
  await p.waitForSelector('.o-tabbar');
  await p.waitForSelector('.o-tabbar .ot:has-text("Students") .nbadge');
  await p.click('.o-tabbar .ot:has-text("Students")');
  await p.waitForSelector('#approvals');
  assert.ok((await p.innerText('#approvals')).includes('Newbie Nina'), 'request shown on the owner dashboard');
  console.log('approval request visible');
  await p.click('#approvals .icon-btn.ok');
  await p.waitForSelector('#approvals', { state: 'detached' });
  const r2 = await api('udayan_student_login', { p_phone: '9811100001', p_name: 'Newbie Nina' });
  assert.ok(r2.ok && r2.token && r2.is_new, 'approved → in, first time flagged new');
  console.log('approve ok');

  // cancel membership
  await p.waitForSelector('.srow:has-text("Newbie Nina")');
  await p.click('.srow:has-text("Newbie Nina") [aria-label^="Cancel membership of"]');
  await p.click('.sheet button:has-text("Cancel membership")');
  await p.waitForFunction(() => !document.querySelector('.sheet'));
  const r3 = await api('udayan_student_login', { p_phone: '9811100001', p_name: 'Newbie Nina' });
  assert.equal(r3.error, 'BLOCKED'); assert.ok(r3.message);
  console.log('cancel → blocked:', r3.message);
  await p.click('.chips .btn-chip:has-text("Cancelled")');
  await p.waitForSelector('.srow.is-blocked:has-text("Newbie Nina")');
  await p.click('.srow.is-blocked .icon-btn.ok');
  await p.click('.sheet button:has-text("Reinstate")');
  await p.waitForFunction(() => !document.querySelector('.sheet'));
  assert.ok((await api('udayan_student_login', { p_phone: '9811100001', p_name: 'Newbie Nina' })).ok, 'reinstated');
  console.log('reinstate ok');

  // loyalty rewards editable in the Rewards tab
  await p.click('.o-tabbar .ot:has-text("Vouchers")');
  await p.waitForSelector('.loy-row');
  assert.equal((await p.$$('.loy-row')).length, 6, 'six default rewards (3 kinds x 6m/1y)');
  await p.click('.loy-row >> nth=0');
  await p.fill('.sheet input[aria-label="Reward title"]', 'Free sketchbook + 500 off');
  await p.click('.sheet button:has-text("Save reward")');
  await p.waitForSelector('.loy-row:has-text("Free sketchbook")');
  console.log('loyalty reward edit ok');

  // event attendance → WhatsApp with event name + review link
  await api('udayan_o_show_create', { p_token: ot, p_title: 'Jazz Evening', p_date: new Date().toISOString().slice(0, 10), p_kind: 'music', p_artists: ['Act A'] });
  const sh = (await api('udayan_o_crowd', { p_token: ot })).shows.find((s) => s.title === 'Jazz Evening');
  await api('udayan_capture', { p_code: sh.artists[0].code, p_name: 'Rohan Shah', p_phone: '9822200001', p_answers: null, p_result: null, p_consent: true });
  await p.click('.o-tabbar .ot:has-text("Show")');
  await p.waitForSelector('.att-btn'); await p.click('.att-btn');
  await p.waitForSelector('.att-list .wa-btn');
  const href = await p.getAttribute('.att-list .wa-btn', 'href');
  assert.ok(href.startsWith('https://wa.me/919822200001?text='), href);
  const msg = decodeURIComponent(href.split('?text=')[1]);
  assert.ok(msg.includes('Jazz Evening') && msg.includes('https://g.page/r/udayan-test/review') && msg.startsWith('Hi Rohan'), msg);
  console.log('WhatsApp message ok:', msg);

  assert.deepEqual(errs, [], 'no page errors');
  await br.close(); console.log('OWNER MEMBERSHIP PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
