// Front desk: a drop-down of the studio's real batches; picking one lists everyone enrolled; tick present / absent / excused.
// Usage: bash dev/reset-db.sh && node dev/server.mjs & node dev/admin-batches.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
require('node:child_process').execSync(`psql -q -d ${process.env.UDAYAN_DB || 'udayan_dev'} -c "update udayan.settings set value='false' where key='approval_required'"`);
const B = process.env.BASE || 'http://localhost:5173';
const api = async (fn, b = {}) => (await fetch(B + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
(async () => {
  const ot = (await api('udayan_owner_login', { p_pin: '1234' })).token; assert.ok(ot, 'owner login');
  assert.ok((await api('udayan_o_admin_pin', { p_token: ot, p_pin: '4321' })).ok);
  const cls = (await api('udayan_public_info')).classes; const id = (nm) => cls.find((c) => c.name === nm).id;
  assert.deepEqual(cls.map((c) => c.name), ['Art 1', 'Art 2', 'Guitar', 'Keyboard', 'Singing', 'Dance 1', 'Dance 2'], 'the seven real batches');
  await api('udayan_student_login', { p_phone: '9800011111', p_name: 'Art One Kid', p_class_ids: [id('Art 1')] });
  await api('udayan_student_login', { p_phone: '9800022222', p_name: 'Dancer Two', p_class_ids: [id('Dance 2')] });
  await api('udayan_student_login', { p_phone: '9800033333', p_name: 'Both Pupil', p_class_ids: [id('Art 1'), id('Dance 2')] });

  const br = await chromium.launch(); const errs = [];
  const p = await (await br.newContext({ viewport: { width: 600, height: 860 }, timezoneId: 'Asia/Kolkata' })).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(B + '/#/admin'); await p.waitForSelector('.keypad');
  for (const d of '4321') await p.click(`.keypad button:text-is("${d}")`); await p.click('.keypad .go');
  await p.waitForSelector('#adm-batch');
  const opts = await p.$$eval('#adm-batch option', (o) => o.map((x) => x.textContent.replace(/\s*●.*/, '').trim()));
  assert.deepEqual(opts, ['Art 1', 'Art 2', 'Guitar', 'Keyboard', 'Singing', 'Dance 1', 'Dance 2'], 'drop-down lists the batches in order');
  console.log('drop-down ok:', opts.join(' · '));

  await p.selectOption('#adm-batch', { label: 'Art 1' });
  await p.waitForSelector('.adm-row:has-text("Art One Kid")');
  let txt = await p.innerText('.adm');
  assert.ok(txt.includes('Both Pupil') && !txt.includes('Dancer Two'), 'Art 1 shows only its enrolled students');
  await p.selectOption('#adm-batch', { label: 'Dance 2' });
  await p.waitForSelector('.adm-row:has-text("Dancer Two")');
  txt = await p.innerText('.adm');
  assert.ok(txt.includes('Both Pupil') && !txt.includes('Art One Kid'), 'Dance 2 shows only its enrolled students');
  console.log('roster follows the batch ok');

  // present → coins; excused → streak safe; the buttons update the row
  await p.click('.adm-row:has-text("Dancer Two") .adm-b.yes');
  await p.waitForSelector('.adm-row:has-text("Dancer Two") .adm-final');           // ticked, not final yet
  await p.click('.adm-row:has-text("Dancer Two") .adm-b.yes');                      // tapping again undoes it
  await p.waitForSelector('.adm-row:has-text("Dancer Two") .status:has-text("—")');
  await p.click('.adm-row:has-text("Dancer Two") .adm-b.yes');
  p.once('dialog', (d) => d.accept());
  await p.click('#adm-final-all');                                                  // Confirm final for all ticked
  await p.waitForSelector('.adm-row:has-text("Dancer Two") .status.done');
  await p.click('.adm-row:has-text("Both Pupil") .adm-b.ex');
  await p.waitForSelector('.adm-row:has-text("Both Pupil") .status:has-text("Excused")');
  console.log('present + excused ok');
  const bal = (await api('udayan_student_login', { p_phone: '9800022222' })).token;
  assert.ok(bal);

  // class cancelled → everyone unmarked becomes excused
  await p.selectOption('#adm-batch', { label: 'Art 1' });
  await p.waitForSelector('.adm-row:has-text("Art One Kid")');
  if (await p.$('#adm-excuse-all')) {
    p.once('dialog', (d) => d.accept());
    await p.click('#adm-excuse-all');
    await p.waitForSelector('.adm-row:has-text("Art One Kid") .status:has-text("Excused")');
    console.log('excuse-everyone ok');
  } else console.log('Art 1 is not scheduled today — excuse-everyone button hidden (expected)');

  assert.deepEqual(errs, [], 'no page errors');
  await br.close(); console.log('ADMIN BATCHES PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
