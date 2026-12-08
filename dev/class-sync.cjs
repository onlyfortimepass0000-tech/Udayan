// Joining/leaving classes and toggling interests keep the Classes tab chips and the Play tab games in step, and respond instantly.
// Usage: bash dev/reset-db.sh && node dev/server.mjs & node dev/class-sync.cjs
const { chromium } = require('playwright');
// these walk-throughs are about other things: turn the one-time owner approval off for them (approval itself is covered in e2e.cjs)
require('node:child_process').execSync(`psql -q -d ${process.env.UDAYAN_DB || 'udayan_dev'} -c "update udayan.settings set value='false' where key='approval_required'"`);
const assert = require('node:assert/strict');
const B = process.env.BASE || 'http://localhost:5173';
(async () => {
  const br = await chromium.launch(); const errs = [];
  const p = await (await br.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(B + '/#/'); await p.fill('#f-name', 'Sync Kid'); await p.fill('#f-phone', '98000 77712'); await p.click('button:has-text("Continue")');
  await p.waitForSelector('.picker'); await p.click('button:has-text("Send request to studio")');
  await p.waitForSelector('.terms'); await p.check('#terms-ok'); await p.click('.terms .btn.primary');
  await p.waitForSelector('.welcome-coin'); await p.click('button:has-text("Open my wallet")').catch(() => {}); await p.waitForSelector('.fbk-pop', { timeout: 8000 }); await p.click('button:has-text("Not now")'); await p.waitForSelector('.fbk-pop', { state: 'detached' }); await p.waitForSelector('.tabbar');
  const tap = (sel) => p.locator(sel).first().evaluate((e) => e.click());
  const tab = (t) => p.click(`.tabbar button:has-text("${t}")`);
  const games = async () => (await p.$$eval('.game-card h4', (e) => e.map((x) => x.textContent))).join('|');
  const chips = async () => p.$$eval('.chips .btn-chip.on', (e) => e.map((x) => x.textContent.trim()).sort());
  await tab('Classes'); await p.waitForSelector('.ticket');
  console.log('no interests yet → chips', await chips());

  // join a dance class → Dance chip on right away, only Dance game on Play
  const t0 = Date.now(); await tap('.ticket.k-dance button:has-text("Join")');
  await p.waitForSelector('.ticket.k-dance button:has-text("Joined")'); const ms = Date.now() - t0;
  assert.ok(ms < 400, `join feedback took ${ms}ms`);
  assert.deepEqual(await chips(), ['Dance'], 'dance interest added by joining');
  await tab('Play'); await p.waitForSelector('.game-card');
  assert.ok(/dance/i.test(await games()) && !/artist|music/i.test(await games()), 'only dance game: ' + await games());
  console.log('join dance → only dance game', await games());

  // join an art class → both
  await tab('Classes'); await tap('.ticket.k-art button:has-text("Join")');
  await p.waitForSelector('.ticket.k-art button:has-text("Joined")');
  assert.deepEqual(await chips(), ['Art', 'Dance']);
  await tab('Play'); await p.waitForSelector('.game-card');
  assert.equal((await p.$$('.game-card')).length, 2, 'two games: ' + await games());

  // remove Dance interest by chip → dance game disappears even though class is still joined
  await tab('Classes'); await tap('.chips .btn-chip.k-dance');
  assert.deepEqual(await chips(), ['Art']);
  await tab('Play'); await p.waitForSelector('.game-card');
  assert.ok(!/dance/i.test(await games()), 'dance game hidden after removing interest: ' + await games());
  console.log('interest off → game hidden', await games());

  // survives reload (server state matches)
  await p.waitForTimeout(600);
  await p.reload(); await p.waitForSelector('.tabbar'); await tab('Classes'); await p.waitForSelector('.ticket');
  assert.deepEqual(await chips(), ['Art'], 'server matches after reload');
  await tab('Play'); await p.waitForSelector('.game-card');
  assert.equal((await p.$$('.game-card')).length, 1);

  // leave every art class → art interest dropped → no interests → all games shown
  await tab('Classes');
  const joined = await p.$$('.ticket.k-art button:has-text("Joined")');
  for (const b of joined) { await b.evaluate((e) => e.click()); await p.waitForTimeout(300); }
  assert.deepEqual(await chips(), [], 'leaving last art class drops art');
  await tab('Play'); await p.waitForSelector('.game-card');
  assert.equal((await p.$$('.game-card')).length, 3, 'no interests → all games');
  assert.deepEqual(errs, [], 'no page errors');
  await br.close(); console.log('CLASS SYNC PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
