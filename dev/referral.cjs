// Referral flow in the browser: friend signs up with a code, owner sees the badge, edits, gives coins, sets rules.
const { chromium } = require('playwright'); const assert = require('node:assert/strict'); const { execFileSync } = require('node:child_process');
const B = process.env.BASE || 'http://localhost:5173';
const sql = (q) => execFileSync('psql', ['-q', '-At', '-d', 'udayan_dev', '-c', q]).toString().trim();
(async () => {
  sql("insert into udayan.students(phone,name,status,terms_at,welcomed_at) values ('9000000001','Riya Referrer','active',now(),now())");
  const code = sql("select referral_code from udayan.students where phone='9000000001'");
  assert.match(code, /^UD[A-Z0-9]{5}$/);
  const br = await chromium.launch(); const errs = [];
  const sp = await (await br.newContext({ viewport: { width: 390, height: 844 } })).newPage(); sp.on('pageerror', (e) => errs.push(e.message));
  // friend signs up with a wrong code first, then the right one
  await sp.goto(B + '/#/'); await sp.fill('#f-name', 'Tina Friend'); await sp.fill('#f-phone', '90000 00002'); await sp.click('button:has-text("Continue")');
  await sp.waitForSelector('.picker'); await sp.fill('input[aria-label="Friend’s referral code"]', 'UDWRONG'); await sp.click('button:has-text("Send request to studio")');
  await sp.waitForTimeout(600); assert.equal(sql("select count(*) from udayan.students where phone='9000000002'"), '0'); console.log('wrong code refused ok');
  await sp.fill('input[aria-label="Friend’s referral code"]', code.toLowerCase()); await sp.click('button:has-text("Send request to studio")');
  await sp.waitForTimeout(800);
  assert.equal(sql("select r.name from udayan.students s join udayan.students r on r.id=s.referred_by where s.phone='9000000002'"), 'Riya Referrer'); console.log('friend signed up with code ok');
  // owner
  const o = await (await br.newContext({ viewport: { width: 414, height: 900 } })).newPage(); o.on('pageerror', (e) => errs.push(e.message)); o.on('dialog', (d) => d.accept());
  await o.goto(B + '/#/owner'); await o.waitForSelector('.keypad'); for (const d of '1234') await o.click(`.keypad button:text-is("${d}")`); await o.click('.keypad .go');
  await o.waitForSelector('.o-tabbar'); await o.click('.o-tabbar .ot:has-text("Students")');
  await o.waitForSelector('.appr-row.has-ref .ref-badge:has-text("Referred by Riya Referrer")'); console.log('approval badge visible ok');
  await o.screenshot({ path: process.env.SHOT || '/tmp/ref-owner.png' });
  await o.click('.appr-row.has-ref [aria-label="Approve"], .appr-row.has-ref .icon-btn.ok'); await o.waitForTimeout(600);
  await o.waitForSelector('.srow:has-text("Tina Friend")');
  await o.click('.srow:has-text("Tina Friend") [aria-label="Edit Tina Friend"]'); await o.waitForSelector('.ref-line:has-text("Referred by Riya Referrer")');
  assert.ok((await o.innerText('.sheet')).includes('waiting for first class')); console.log('edit shows referral status ok');
  // give coins
  await o.click('.sheet button:has-text("Give / take coins")'); await o.waitForSelector('input[aria-label="Number of coins"]');
  await o.fill('input[aria-label="Number of coins"]', '40'); await o.fill('input[aria-label="Reason"]', 'Birthday'); await o.click('button.btn.primary:text-is("Save")');
  await o.waitForTimeout(700);
  assert.equal(sql("select coalesce(sum(delta),0) from udayan.ledger l join udayan.students s on s.id=l.student_id where s.phone='9000000002' and reason='adjust'"), '40'); console.log('give coins ok');
  // settings
  await o.keyboard.press('Escape'); await o.waitForTimeout(400); await o.evaluate(() => document.querySelectorAll('.sheet-back').forEach((e) => e.remove()));
  await o.click('.o-tabbar .ot:has-text("Settings")'); await o.waitForSelector('input[aria-label="Referral reward in coins"]');
  await o.fill('input[aria-label="Referral reward in coins"]', '150'); await o.fill('input[aria-label="Maximum paid referrals per student"]', '3'); await o.click('button:has-text("Save referral rules")'); await o.waitForTimeout(600);
  assert.equal(sql("select value::text from udayan.settings where key='referral_coins'"), '150'); console.log('settings ok');
  // Riya sees her invite card
  const rp = await (await br.newContext({ viewport: { width: 390, height: 844 } })).newPage(); rp.on('pageerror', (e) => errs.push(e.message));
  await rp.goto(B + '/#/'); await rp.fill('#f-name', 'Riya Referrer'); await rp.fill('#f-phone', '90000 00001'); await rp.click('button:has-text("Continue")');
  await rp.waitForSelector('.tabbar'); await rp.click('.tabbar button:has-text("Earn")'); await rp.waitForSelector('.share-card .ref-code');
  assert.equal(await rp.innerText('.share-card .ref-code'), code); assert.ok((await rp.innerText('.share-card')).includes('150 coins')); console.log('invite card ok');
  assert.deepEqual(errs, []); await br.close(); console.log('REFERRAL PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
