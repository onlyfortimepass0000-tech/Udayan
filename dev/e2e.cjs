// End-to-end walkthrough of all three surfaces against the local dev server (node dev/server.mjs) + local Postgres.
// Usage: node dev/e2e.cjs [--shots DIR]     (resets nothing — run `bash dev/reset-db.sh` first for a clean database)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.BASE || 'http://localhost:5173';
const shotsArg = process.argv.indexOf('--shots');
const SHOTS = shotsArg > -1 ? process.argv[shotsArg + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const api = async (fn, body = {}) => (await fetch(`${BASE}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const istNow = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));

let step = 0;
const log = (m) => console.log(`  ✓ ${m}`);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${String(++step).padStart(2, '0')}-${name}.png`) }); };
  const settle = (ms = 500) => page.waitForTimeout(ms);

  // ── arrange: owner creates a class that is live right now ──
  const owner = await api('udayan_owner_login', { p_pin: '1234' });
  assert.ok(owner.ok, 'owner default PIN works');
  const now = istNow();
  const start = new Date(now.getTime() - 10 * 60000), end = new Date(now.getTime() + 50 * 60000);
  assert.ok(now.getHours() >= 1 && now.getHours() < 23, 'run outside midnight hour');
  await api('udayan_o_class_save', { p_token: owner.token, p_id: null, p_name: 'Live Watercolour Lab', p_kind: 'art', p_days: [now.getDay()], p_start: hhmm(start), p_end: hhmm(end) });
  const info = await api('udayan_public_info');
  const liveClass = info.classes.find((c) => c.name === 'Live Watercolour Lab');
  const otherClass = info.classes.find((c) => c.kind === 'music');
  assert.ok(liveClass, 'live class created');

  console.log('Student');
  await page.goto(BASE + '/#/');
  await page.waitForSelector('.login-card');
  await shot('student-login');
  await page.click('button:has-text("Continue")');
  await page.waitForSelector('.form-err:not(:empty)');
  log('empty phone is rejected with a message');
  await page.fill('#f-name', 'Aria Mehta');
  await page.fill('#f-phone', '98765 43211');
  await page.click('button:has-text("Continue")');
  await page.waitForSelector('.picker');
  await shot('student-pick-classes');
  await page.click(`.pick:has-text("Live Watercolour Lab")`);
  await page.click(`.pick:has-text("${otherClass.name}")`);
  await page.click('button:has-text("Send request to studio")');
  // first-time numbers wait for the owner's OK (one-time), then walk in by themselves
  await page.waitForSelector('.pending');
  assert.equal((await api('udayan_o_approvals', { p_token: owner.token })).rows.length, 1, 'owner sees one waiting request');
  assert.equal((await api('udayan_student_login', { p_phone: '9876543211', p_name: 'Aria Mehta' })).error, 'PENDING', 'no token before approval');
  await shot('student-pending');
  log('new number is held for approval — request sent screen');
  const wait = (await api('udayan_o_approvals', { p_token: owner.token })).rows[0];
  assert.ok((await api('udayan_o_student_decide', { p_token: owner.token, p_student_id: wait.id, p_approve: true })).ok);
  await page.waitForSelector('.terms', { timeout: 20000 });
  assert.ok(await page.isDisabled('.terms .btn.primary'), 'terms: accept stays disabled until ticked');
  await page.check('#terms-ok'); await page.click('.terms .btn.primary');
  log('first login shows the terms once; accepting is required');
  await page.waitForSelector('.welcome-coin');
  await settle(700);
  await shot('student-welcome');
  await page.click('button:has-text("Open my wallet")');
  await page.waitForSelector('.fbk-pop', { timeout: 8000 }); await page.click('button:has-text("Not now")'); await page.waitForSelector('.fbk-pop', { state: 'detached' }); // new-account feedback popup
  await page.waitForSelector('.wallet');
  await settle(1200);
  assert.equal((await page.textContent('#pill-num')).trim(), '100');
  log('approved → signed up, 100 welcome coins in the wallet');
  await shot('student-home-live');

  await page.waitForSelector('.btn.mark');
  await page.click('.btn.mark');
  await page.waitForSelector('.btn-wait:has-text("front desk will confirm")');
  assert.equal((await page.textContent('#pill-num')).trim(), '100');
  log('self-mark waits for the front desk — no coins yet');
  assert.ok((await api('udayan_o_admin_pin', { p_token: owner.token, p_pin: '4321' })).ok);
  const deskLogin = await api('udayan_admin_login', { p_pin: '4321' });
  const sid = (await api('udayan_a_roster', { p_token: deskLogin.token, p_class_id: liveClass.id })).students.find((x) => x.name === 'Aria Mehta').id;
  assert.equal((await api('udayan_a_mark', { p_token: deskLogin.token, p_class_id: liveClass.id, p_student_id: sid, p_present: true })).state, 'ticked');
  await page.reload(); await page.waitForSelector('.btn-wait');
  assert.equal((await api('udayan_a_finalize', { p_token: deskLogin.token, p_class_id: liveClass.id, p_student_id: sid })).state, 'present');
  await page.reload(); await page.waitForSelector('.btn-done');
  await settle(1400);
  assert.equal((await page.textContent('#pill-num')).trim(), '100');
  log('desk ticks (still waiting) → Confirm final → counted, no attendance coins');
  await page.click('.fbk-pop .linkbtn', { timeout: 1500 }).catch(() => {});
  await shot('student-home-marked');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await settle(400);
  await shot('student-home-bottom');

  await page.click('.tab:has-text("Earn")');
  await page.waitForSelector('.task');
  await settle(500);
  await shot('student-earn');
  const openLink = async () => page.evaluate(() => { const a = document.querySelector('.sheet .steps a'); a.addEventListener('click', (e) => e.preventDefault(), { capture: true }); a.click(); });
  const doneBtn = '.sheet button.btn.primary.block';
  // the customer-side Instagram follow task is gone; only the Google review task remains
  assert.equal(await page.locator('.task:has-text("Follow us")').count(), 0, 'no Instagram follow task for customers');
  log('no Instagram follow task on the Earn tab');
  await page.click('.task:has-text("Google review")');
  await page.waitForSelector('.sheet .steps');
  assert.match(await page.textContent(doneBtn), /Open the link first/);
  await openLink();
  await page.keyboard.press('Escape'); await settle(300);
  log('opened Google link (visit recorded server-side)');
  await settle(15500);

  await page.click('.task:has-text("Google review")');
  await page.waitForSelector('.sheet .steps'); await openLink();
  await page.waitForFunction(() => /I’ve done it/.test(document.querySelector('.sheet button.btn.primary.block')?.textContent || ''), null, { timeout: 8000 });
  await page.click(doneBtn);
  await page.waitForSelector('.sheet .form-err:not(:empty)');
  await page.fill('.sheet input[placeholder="Your name on the review"]', 'Aria M');
  await page.click(doneBtn);
  await page.waitForSelector('.task.pending');
  log('review claim needs the reviewer name and waits for the owner');

  await page.click('.tab:has-text("Play")');
  await page.waitForSelector('.game-card');
  await settle(500);
  await shot('student-play');
  await page.click('.game-card >> nth=0');
  await page.waitForSelector('.game-overlay .btn:has-text("Start")');
  await shot('student-game-intro');
  await page.click('.game-overlay .btn:has-text("Start")');
  for (let i = 0; i < 3; i++) {
    await page.waitForSelector('.game-overlay .opt');
    await settle(250);
    if (i === 0) await shot('student-game-question');
    await page.click('.game-overlay .opt >> nth=0');
    await settle(700);
  }
  await page.waitForSelector('.game-reward.win');
  await settle(500);
  await shot('student-game-result');
  await page.click('.game-overlay .btn:has-text("Done")');
  await page.waitForSelector('.game-overlay', { state: 'detached' });
  await page.waitForSelector('.game-card .game-go:has-text("My result")');
  assert.equal((await page.textContent('#pill-num')).trim(), '125');
  await shot('student-play-played');
  log('game played → +25 coins, result saved');

  await page.click('.tab:has-text("Rewards")');
  await page.waitForSelector('.loy-card');
  await settle(500);
  await shot('student-rewards');
  assert.equal(await page.locator('.loy-card').count(), 3, 'art, music and dance loyalty cards');
  assert.equal(await page.locator('.reward, .ribbon').count(), 0, 'no coin-spend rewards or Year-2 card');
  assert.ok(!/candle|Year-2/i.test(await page.innerText('.app')), 'no candle / Year-2 wording');
  log('rewards tab shows the 6-month / 1-year loyalty cards only');

  await page.click('.tab:has(span:text-is("Me"))');
  await page.waitForSelector('.profile');
  await settle(600);
  await shot('student-me');

  // returning login on the same device after sign-out
  await page.click('button:has-text("Sign out")');
  await page.click('.sheet button:has-text("Sign out")');
  await page.waitForSelector('.login-card');
  await page.fill('#f-phone', '+91 98765 43211');
  await page.click('button:has-text("Continue")');
  await page.waitForSelector('.wallet');
  assert.equal((await page.textContent('#pill-num')).trim(), '125');
  log('returning login by phone restores the same wallet');

  console.log('Owner');
  await page.goto(BASE + '/#/owner');
  await page.waitForSelector('.keypad');
  await shot('owner-pin');
  for (const d of '0000') await page.click(`.keypad button:text-is("${d}")`);
  await page.click('.keypad .go');
  await page.waitForSelector('.form-err:not(:empty)');
  log('wrong PIN is refused');
  for (const d of '1234') await page.click(`.keypad button:text-is("${d}")`);
  await page.click('.keypad .go');
  await page.waitForSelector('.o-content .class-card');
  await settle(600);
  await shot('owner-attendance');
  const attendeeText = await page.textContent('.class-card:has-text("Live Watercolour Lab") .attendees');
  assert.match(attendeeText, /Aria Mehta/);
  log('owner sees Aria in today’s attendance');
  assert.ok(await page.isVisible('.banner.warn'));
  log('default-PIN warning shown');

  await page.click('.o-tabbar .ot:has-text("Tasks")');
  await page.waitForSelector('.claim');
  await settle(400);
  await shot('owner-tasks');
  assert.match(await page.textContent('.claim'), /Aria M/);
  assert.equal(await page.locator('.pro, .lock-badge').count(), 0);
  await page.click('.claim .icon-btn.ok');
  await page.waitForSelector('.claim', { state: 'detached' });
  log('owner sees the reviewer name, approves the review; no locked teasers anywhere');
  await page.click('button:has-text("Add task")');
  await page.waitForSelector('.sheet');
  await page.click('.sheet .btn-chip:has-text("Bring a friend")');
  await settle(300);
  await shot('owner-add-task');
  await page.click('.sheet button:has-text("Add task")');
  await page.waitForSelector('.task-row:has-text("Bring a friend to a trial class") >> nth=1').catch(() => {});
  await settle(500);
  const rowsBefore = await page.locator('.task-row').count();
  await page.locator('.task-row:has-text("Share a class moment") .icon-btn.deny').click();
  await page.click('.sheet button:has-text("Delete task")');
  await settle(700);
  assert.equal(await page.locator('.task-row').count(), rowsBefore - 1);
  log('owner added and deleted tasks');

  await page.click('.o-tabbar .ot:has-text("Show")');
  await page.waitForSelector('.empty, .show-card');
  await shot('owner-crowd-empty');
  await page.click('button:has-text("New show night")');
  await page.fill('.sheet input[placeholder^="e.g. Saturday"]', 'Sunset Sessions');
  await page.fill('.sheet input[placeholder="Musician 1"]', 'Rohan Kapoor');
  await page.fill('.sheet input[placeholder="Musician 2"]', 'Mira & the Strings');
  await settle(200);
  await shot('owner-new-show');
  await page.click('.sheet button:has-text("Create & get QR codes")');
  await page.waitForSelector('.show-card');
  await settle(600);
  await shot('owner-crowd');
  await page.locator('.lrow .icon-btn').first().click();
  await page.waitForSelector('.qr svg');
  await settle(300);
  await shot('owner-qr');
  const code = (await page.textContent('.urlbox')).split('/show/')[1].trim();
  assert.match(code, /^[A-Z0-9]{6}$/);
  log(`QR link generated for the musician (${code})`);
  await page.keyboard.press('Escape');

  console.log('Show night');
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'en-IN' });
  const g = await guest.newPage();
  g.on('pageerror', (e) => errors.push('guest pageerror: ' + e.message));
  const gshot = async (name) => { if (SHOTS) await g.screenshot({ path: path.join(SHOTS, `${String(++step).padStart(2, '0')}-${name}.png`) }); };
  await g.goto(`${BASE}/#/show/${code}`);
  await g.waitForSelector('.show-main.gate');
  await g.waitForTimeout(900);
  await gshot('show-checkin');
  await g.click('button:has-text("check me in")');
  await g.waitForSelector('.form-err:not(:empty)');
  await g.fill('input[name=name]', 'Neha Kulkarni');
  await g.fill('input[name=tel]', '98330 00011');
  await g.click('button:has-text("check me in")');
  await g.waitForSelector('text=You’re checked in');
  await g.waitForTimeout(900);
  await gshot('show-checked-in');
  log('event guest: name + phone is the attendance (no quiz first)');
  await g.click('button:has-text("Play the game")');
  await g.waitForSelector('.show-main.intro');
  await g.click('button:has-text("Start the game")');
  await g.waitForSelector('.opts');
  for (let i = 0; i < 3; i++) { await g.waitForTimeout(900); await g.locator('.opt').first().click({ force: true }); }
  await g.waitForSelector('.result-card');
  await g.waitForTimeout(1500);
  await gshot('show-result');
  assert.match(await g.textContent('.rc-name'), /Midnight Storyteller/);
  log('quiz → gated reveal → result card with early-access pass');
  await g.reload();
  await g.waitForSelector('.result-card');
  log('returning guest goes straight back to their result');

  // a second person via another route, plus a duplicate number
  for (const [n, p] of [['Karan Shah', '9844000012'], ['Neha K', '9833000011']]) await api('udayan_capture', { p_code: code, p_name: n, p_phone: p, p_answers: { picks: ['soul'] }, p_result: 'soul' });
  await page.click('.o-tabbar .ot:has-text("Show")');
  await page.waitForSelector('.lrow');
  await page.reload();
  await page.waitForSelector('.keypad, .o-content');
  await settle(800);
  const crowd = await api('udayan_o_crowd', { p_token: owner.token });
  const rohan = crowd.shows[0].artists.find((a) => a.name === 'Rohan Kapoor');
  assert.equal(rohan.count, 2, 'two distinct people counted for Rohan (duplicate number ignored)');
  log('leaderboard counts distinct contacts per musician');

  console.log('Owner · sample data');
  await page.goto(BASE + '/#/owner/settings');
  if (await page.isVisible('.keypad')) { for (const d of '1234') await page.click(`.keypad button:text-is("${d}")`); await page.click('.keypad .go'); }
  await page.waitForSelector('button:has-text("Load sample data")');
  await settle(500);
  await shot('owner-settings');
  await page.click('button:has-text("Load sample data")');
  await page.waitForSelector('button:has-text("Remove sample data")');
  await page.click('.o-tabbar .ot:has-text("Students")');
  await page.waitForSelector('.srow');
  await settle(900);
  await shot('owner-students');
  await page.evaluate(() => window.scrollTo(0, 700));
  await settle(300);
  await shot('owner-students-list');
  await page.click('.o-tabbar .ot:has-text("Show")');
  await page.waitForSelector('.show-card');
  await settle(800);
  await shot('owner-crowd-sample');
  await page.click('.o-tabbar .ot:has-text("Voucher")');
  await page.waitForSelector('.loy-row'); // coin-spend rewards are retired; the owner edits loyalty rewards here
  await shot('owner-vouchers');

  // desktop owner view
  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-IN' });
  const d = await desk.newPage();
  await d.goto(BASE + '/#/owner/students');
  await d.waitForSelector('.keypad');
  for (const dg of '1234') await d.click(`.keypad button:text-is("${dg}")`);
  await d.click('.keypad .go');
  await d.waitForSelector('.srow');
  await d.waitForTimeout(900);
  if (SHOTS) await d.screenshot({ path: path.join(SHOTS, `${String(++step).padStart(2, '0')}-owner-desktop-students.png`) });
  await d.click('.o-nav:has-text("Show nights")');
  await d.waitForSelector('.show-card');
  await d.waitForTimeout(700);
  if (SHOTS) await d.screenshot({ path: path.join(SHOTS, `${String(++step).padStart(2, '0')}-owner-desktop-crowd.png`) });

  assert.deepEqual(errors, [], 'no console/page errors:\n' + errors.join('\n'));
  log('no console or page errors');
  await browser.close();
  console.log('\nE2E PASSED');
})().catch((e) => { console.error('\nE2E FAILED:', e.message); process.exit(1); });
