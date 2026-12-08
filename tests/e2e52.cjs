// Schnellwahl zeigt das gewählte Datum: genau passender Knopf in der Akzentfarbe (is-current), sonst der nächstliegende
// gestrichelt (is-near). Im Dialog, bei Neue Aufgabe und im Fenster nach langem Wischen nach rechts.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const APP = 'http://localhost:8123/local/merker/index.html';
const dayStr = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ok = (name) => console.log('OK  ', name);

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 412, height: 860 }, hasTouch: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const marked = (scope) => page.evaluate((sc) => {
    const q = (c) => [...document.querySelectorAll(`${sc} .quick-chip.${c}`)].map((b) => b.textContent);
    return { current: q('is-current'), near: q('is-near') };
  }, scope);

  await page.goto(APP);
  await page.waitForSelector('.list-tile');
  await page.locator('.list-tile', { hasText: 'Einkaufsliste' }).click();
  await page.waitForSelector('li.swipe');

  // 1. Milch ist heute fällig: "Heute" in der Akzentfarbe
  await page.locator('li.swipe', { hasText: 'Milch' }).locator('.item-title').click();
  await page.waitForSelector('.sheet .quick-chip.is-current');
  assert.deepEqual(await marked('.sheet'), { current: ['Heute'], near: [] });
  // Hintergrund in der Akzentfarbe (nach der kurzen Farb-Animation)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.sheet .quick-chip.is-current')).backgroundColor !== 'rgba(0, 0, 0, 0)');
  ok('Dialog: heutiges Datum markiert "Heute"');

  // 2. In 10 Tagen: kein Knopf passt, "1 Woche" gestrichelt
  await page.locator('.sheet input[name=due]').fill(dayStr(10));
  assert.deepEqual(await marked('.sheet'), { current: [], near: ['1 Woche'] });
  const border = await page.locator('.sheet .quick-chip.is-near').evaluate((e) => getComputedStyle(e).borderTopStyle);
  assert.equal(border, 'dashed');
  ok('Ungerades Datum: nächstliegender Knopf gestrichelt');

  // 3. Knopf antippen: Markierung wandert mit
  await page.locator('.sheet .quick-chip', { hasText: '2 Wochen' }).click();
  assert.deepEqual(await marked('.sheet'), { current: ['2 Wochen'], near: [] });
  await page.locator('.sheet .quick-chip', { hasText: 'Keine' }).click();
  assert.deepEqual(await marked('.sheet'), { current: ['Keine'], near: [] });
  ok('Antippen: Markierung folgt, auch "Keine"');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet-root', { state: 'detached' });

  // 4. Fenster nach langem Wischen nach rechts: aktuelles Datum markiert
  const row = page.locator('li.swipe', { hasText: 'Milch' });
  // Zeile messen. Wird die Liste nach dem Schließen gerade neu gezeichnet, liefert boundingBox() kurz null: neu suchen.
  let box = null;
  for (let i = 0; i < 50 && !box; i++) {
    box = await row.boundingBox();
    if (!box) await page.waitForTimeout(20);
  }
  const y = box.y + box.height / 2;
  const x0 = box.x + 24;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
  for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (box.width * 0.7 * i) / 12, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForSelector('.reschedule-chips');
  assert.deepEqual(await marked('.reschedule-chips'), { current: ['Heute'], near: [] });
  ok('Wisch-Fenster: aktuelles Datum markiert');

  assert.deepEqual(errors, []);
  await browser.close();
})().catch((e) => {
  console.log('FEHLER', e);
  process.exit(1);
});
