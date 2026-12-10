// Owner can add, edit and remove students and show-night contacts by hand.
const { chromium } = require('playwright'); const assert = require('node:assert/strict'); const { execFileSync } = require('node:child_process');
const B = process.env.BASE || 'http://localhost:5173';
const sql = (q) => execFileSync('psql', ['-q', '-At', '-d', 'udayan_dev', '-c', q]).toString().trim();
(async () => {
  const br = await chromium.launch(); const p = await (await br.newContext({ viewport: { width: 414, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  await p.goto(B + '/#/owner'); await p.waitForSelector('.keypad'); for (const d of '1234') await p.click(`.keypad button:text-is("${d}")`); await p.click('.keypad .go');
  await p.waitForSelector('.o-tabbar'); await p.click('.o-tabbar .ot:has-text("Students")');
  // add a student with two batches
  await p.click('#add-student'); await p.waitForSelector('.sheet');
  await p.fill('.sheet input[aria-label="Name"]', 'Meera Shah'); await p.fill('.sheet input[aria-label="Mobile number"]', '98765 11122');
  await p.click('.sheet .chip:has-text("Art 1")'); await p.click('.sheet .chip:has-text("Dance 1")');
  await p.click('.sheet .btn.primary'); await p.waitForSelector('.srow:has-text("Meera Shah")');
  assert.equal(sql("select status || ',' || (select count(*) from udayan.enrollments e where e.student_id = s.id) from udayan.students s where phone='9876511122'"), 'active,2');
  console.log('add student ok');
  // bad / duplicate number is refused with a message
  await p.click('#add-student'); await p.waitForSelector('.sheet'); await p.fill('.sheet input[aria-label="Name"]', 'Dup'); await p.fill('.sheet input[aria-label="Mobile number"]', '9876511122');
  await p.click('.sheet .btn.primary'); await p.waitForSelector('.form-err:has-text("already")'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // edit: rename + change batches
  await p.click('.srow:has-text("Meera Shah") [aria-label="Edit Meera Shah"]'); await p.waitForSelector('.sheet .chip.on');
  await p.fill('.sheet input[aria-label="Name"]', 'Meera Shah Jr'); await p.click('.sheet .chip:has-text("Dance 1")');
  await p.click('.sheet .btn.primary'); await p.waitForSelector('.srow:has-text("Meera Shah Jr")');
  assert.equal(sql("select count(*) from udayan.enrollments e join udayan.students s on s.id=e.student_id where s.phone='9876511122'"), '1');
  console.log('edit student ok');
  await p.click('.srow:has-text("Meera Shah Jr") [aria-label="Delete Meera Shah Jr"]'); await p.waitForSelector('.sheet'); await p.click('.sheet .btn.danger, .sheet button:has-text("Delete")');
  await p.waitForFunction(() => !document.body.innerText.includes('Meera Shah Jr'));
  assert.equal(sql("select count(*) from udayan.students where phone='9876511122'"), '0');
  console.log('delete student ok');
  // show-night contacts
  await p.click('.seg-top button:has-text("Show-night contacts")'); await p.click('#add-contact'); await p.waitForSelector('.sheet');
  await p.fill('.sheet input[aria-label="Name"]', 'Walk In Fan'); await p.fill('.sheet input[aria-label="Mobile number"]', '9811100077'); await p.click('.sheet .btn.primary');
  await p.waitForSelector('.srow:has-text("Walk In Fan")');
  await p.click('.srow:has-text("Walk In Fan") [aria-label="Edit Walk In Fan"]'); await p.waitForSelector('.sheet'); await p.fill('.sheet input[aria-label="Name"]', 'Walk In Star'); await p.click('.sheet .btn.primary');
  await p.waitForSelector('.srow:has-text("Walk In Star")');
  assert.equal(sql("select name from udayan.leads where phone='9811100077'"), 'Walk In Star');
  await p.click('.srow:has-text("Walk In Star") [aria-label="Delete Walk In Star"]'); await p.waitForSelector('.sheet'); await p.click('.sheet button:has-text("Remove")');
  await p.waitForFunction(() => !document.body.innerText.includes('Walk In Star'));
  assert.equal(sql("select count(*) from udayan.leads where phone='9811100077'"), '0');
  console.log('add / edit / remove contact ok');
  assert.deepEqual(errs, []); await br.close(); console.log('CONTACTS EDIT PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
