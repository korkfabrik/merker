// Tab im Dialog nur durch die Eingabefelder (wie auf dem iPad): Titel, Fälligkeit, Beschreibung, dann wieder Titel.
// Knöpfe (Wichtig, Schnell-Datum, Wiederholen) werden übersprungen. Große Ansicht: Beschreibung von Anfang an höher.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const APP = 'http://localhost:8123/local/merker/index.html';
const ok = (name) => console.log('OK  ', name);

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ locale: 'de-DE', viewport: { width: 1024, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const focused = () => page.evaluate(() => document.activeElement?.name || document.activeElement?.className || document.activeElement?.tagName);

  await page.goto(APP);
  await page.waitForSelector('.list-tile');

  // 1. Neue Aufgabe: Tab und Umschalt+Tab
  await page.locator('#btn-new').click(); // große Ansicht: Knopf in der Kopfzeile statt schwebendem Plus
  await page.waitForSelector('#new-title');
  await page.locator('#new-title').focus();
  const forward = [];
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab');
    forward.push(await focused());
  }
  assert.deepEqual(forward, ['due', 'description', 'title']);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focused(), 'description');
  ok('Neue Aufgabe: Tab nur durch Titel, Fälligkeit, Beschreibung');

  // 2. Große Ansicht: Beschreibung höher
  const tall = await page.locator('.sheet textarea[name=description]').evaluate((e) => e.offsetHeight);
  assert.ok(tall >= 180, `Beschreibung nur ${tall}px hoch`);
  ok('Große Ansicht: Beschreibung mindestens 180px hoch');

  // 2b. Beim Tippen im Titel ein Schnell-Datum wählen: Datum gesetzt, Fokus (Tastatur) bleibt im Titel
  await page.locator('#new-title').fill('Zahnarzt');
  await page.locator('.sheet .quick-chip', { hasText: 'Morgen' }).click();
  assert.notEqual(await page.locator('#new-due').inputValue(), '');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'new-title', 'Tastatur würde sich schließen');
  ok('Schnell-Datum beim Tippen: Fokus bleibt im Titel');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet-root', { state: 'detached' });

  // 3. Bearbeiten: dasselbe
  await page.locator('.list-tile', { hasText: 'Einkaufsliste' }).click();
  await page.locator('li.swipe', { hasText: 'Milch' }).locator('.item-title').click();
  await page.waitForSelector('#sheet-title');
  await page.locator('#sheet-title').focus();
  const edit = [];
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab');
    edit.push(await focused());
  }
  assert.deepEqual(edit, ['due', 'description', 'title']);
  ok('Bearbeiten: Tab nur durch Titel, Fälligkeit, Beschreibung');

  // 4. Schmale Ansicht: Beschreibung bleibt klein
  await page.setViewportSize({ width: 393, height: 852 });
  await page.waitForTimeout(200);
  const small = await page.locator('.sheet textarea[name=description]').evaluate((e) => e.offsetHeight);
  assert.ok(small < 180, `Beschreibung auf dem Handy ${small}px hoch`);
  ok('Handy: Beschreibung bleibt kompakt');

  assert.deepEqual(errors, []);
  await browser.close();
})().catch((e) => {
  console.log('FEHLER', e);
  process.exit(1);
});
