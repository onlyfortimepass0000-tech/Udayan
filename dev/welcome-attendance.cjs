// New-account feedback popup (once, skippable), owner event attendance sheet, and a tidy six-slot bottom bar.
// Usage: bash dev/reset-db.sh && node dev/server.mjs & node dev/welcome-attendance.cjs [--shots DIR]
const { chromium } = require('playwright');
// these walk-throughs are about other things: turn the one-time owner approval off for them (approval itself is covered in e2e.cjs)
require('node:child_process').execSync(`psql -q -d ${process.env.UDAYAN_DB || 'udayan_dev'} -c "update udayan.settings set value='false' where key='approval_required'"`);
const assert = require('node:assert/strict');
const fs = require('node:fs');
const B = process.env.BASE || 'http://localhost:5173';
const si = process.argv.indexOf('--shots'); const SH = si > -1 ? process.argv[si + 1] : null; if (SH) fs.mkdirSync(SH, { recursive: true });
const api = async (fn, b = {}) => { const r = await fetch(B + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); const j = await r.json(); if (!r.ok) throw new Error(fn + ': ' + JSON.stringify(j)); return j; };
(async () => {
  const br = await chromium.launch(); const errs = [];
  const mk = async (w, h) => { const p = await (await br.newContext({ viewport: { width: w, height: h } })).newPage(); p.on('pageerror', (e) => errs.push(e.message)); return p; };
  const shot = (p, n) => SH && p.screenshot({ path: `${SH}/${n}.png` });

  // ── new account: welcome → wallet → feedback popup appears; sending stores it; never shown again
  const st = await mk(360, 760);
  await st.goto(B + '/#/'); await st.fill('#f-name', 'Fresh Face'); await st.fill('#f-phone', '98000 55501'); await st.click('button:has-text("Continue")');
  await st.waitForSelector('.picker'); await st.click('button:has-text("Send request to studio")');
  await st.waitForSelector('.terms'); await st.check('#terms-ok'); await st.click('.terms .btn.primary');
  await st.waitForSelector('.welcome-coin'); await st.click('button:has-text("Open my wallet")');
  await st.waitForSelector('.fbk-pop', { timeout: 8000 }); await shot(st, 'welcome-popup');
  await st.click('button:has-text("Send")'); assert.ok(/Tap a star/.test(await st.innerText('.fbk-pop')), 'needs a star first');
  await st.click('.fb-stars button:nth-child(4)'); await st.fill('.fbk-pop textarea', 'Looks great'); await st.click('button:has-text("Send")');
  await st.waitForSelector('.fbk-pop', { state: 'detached' });
  await st.reload(); await st.waitForSelector('.tabbar'); await st.waitForTimeout(2500);
  assert.ok(!(await st.$('.fbk-pop')), 'not asked again after answering');
  console.log('welcome feedback shown once and stored');

  // bottom bar: six equal slots, nothing overflowing
  const geo = await st.$$eval('.tabbar .tab', (els) => els.map((e) => { const r = e.getBoundingClientRect(); const sp = e.querySelector('span'); return { w: Math.round(r.width), over: sp.scrollWidth > sp.clientWidth + 1, y: Math.round(r.y) }; }));
  assert.equal(geo.length, 6); assert.ok(geo.every((g) => g.w === geo[0].w), 'equal widths ' + JSON.stringify(geo)); assert.ok(geo.every((g) => !g.over), 'labels fit'); assert.ok(geo.every((g) => g.y === geo[0].y), 'one row');
  await shot(st, 'tabbar');
  console.log('tab bar tidy', geo.map((g) => g.w).join('/'));

  // skipping counts as answered too
  const st2 = await mk(390, 800);
  await st2.goto(B + '/#/'); await st2.fill('#f-name', 'Skip Face'); await st2.fill('#f-phone', '98000 55502'); await st2.click('button:has-text("Continue")');
  await st2.waitForSelector('.picker'); await st2.click('button:has-text("Send request to studio")'); await st2.waitForSelector('.terms'); await st2.check('#terms-ok'); await st2.click('.terms .btn.primary');
  await st2.waitForSelector('.welcome-coin'); await st2.click('button:has-text("Open my wallet")'); await st2.waitForSelector('.fbk-pop'); await st2.click('button:has-text("Not now")');
  await st2.waitForSelector('.fbk-pop', { state: 'detached' }); await st2.reload(); await st2.waitForSelector('.tabbar'); await st2.waitForTimeout(2500);
  assert.ok(!(await st2.$('.fbk-pop')), 'skip not asked again');

  // ── owner: event attendance
  const ot = (await api('udayan_owner_login', { p_pin: '1234' })).token;
  await api('udayan_o_show_create', { p_token: ot, p_title: 'Attend Night', p_date: new Date().toISOString().slice(0, 10), p_kind: 'music', p_artists: ['Act A', 'Act B'] });
  const crowd = await api('udayan_o_crowd', { p_token: ot }); const sh = crowd.shows.find((s) => s.title === 'Attend Night');
  const [ca, cb] = sh.artists.map((a) => a.code);
  for (let i = 1; i <= 12; i++) await api('udayan_capture', { p_code: i % 2 ? ca : cb, p_name: `Guest ${i}`, p_phone: String(9200000000 + i), p_answers: null, p_result: i % 3 ? null : 'soul', p_consent: true });
  await api('udayan_capture', { p_code: ca, p_name: 'Guest 1', p_phone: '9200000001' }); // same person again → still 12
  const ow = await mk(430, 900);
  await ow.goto(B + '/#/owner'); await ow.waitForSelector('.keypad'); for (const d of '1234') await ow.click(`.keypad button:text-is("${d}")`); await ow.click('.keypad .go');
  await ow.waitForSelector('.o-tabbar'); await ow.click('.o-tabbar button:has-text("Show")');
  await ow.waitForSelector('.att-btn'); assert.ok(/12 checked in/.test(await ow.innerText('.att-btn')), 'card shows 12: ' + await ow.innerText('.att-btn'));
  await ow.click('.att-btn'); await ow.waitForSelector('.att-list .srow');
  assert.equal((await ow.$$('.att-list .srow')).length, 12, 'twelve attendees listed');
  assert.ok(/Guest 7/.test(await ow.innerText('.att-list')));
  await ow.fill('.sheet input[type=search]', '9200000005'); await ow.waitForFunction(() => document.querySelectorAll('.att-list .srow').length === 1);
  await ow.fill('.sheet input[type=search]', ''); await ow.waitForFunction(() => document.querySelectorAll('.att-list .srow').length === 12);
  await shot(ow, 'attendance-sheet');
  const [dl] = await Promise.all([ow.waitForEvent('download'), ow.click('.sheet button:has-text("CSV")')]);
  assert.ok(/udayan-attendance-attend-night\.csv/.test(dl.suggestedFilename()), dl.suggestedFilename());
  console.log('event attendance: 12 listed, search + CSV ok');

  // owner sees new-account feedback
  await ow.keyboard.press('Escape').catch(() => {}); await ow.reload(); await ow.waitForSelector('.o-tabbar'); await ow.click('.o-tabbar button:has-text("Students")');
  await ow.waitForFunction(() => /New-account feedback/.test(document.body.innerText), null, { timeout: 8000 });
  assert.ok(/Looks great/.test(await ow.innerText('body')), 'owner sees the comment');
  assert.deepEqual(errs, [], 'no page errors');
  await br.close(); console.log('WELCOME + ATTENDANCE PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
