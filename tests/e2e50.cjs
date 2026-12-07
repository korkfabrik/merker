// Tastatur bleibt: Wer in einem Textfeld tippt und dann Datum, Wiederholen, Liste, Abhak-Kreis, Unteraufgaben-Kästchen
// oder Hinzufügen antippt, landet danach wieder im Textfeld. Auswahlfenster: erst nach dem Schließen.
// Ohne vorheriges Tippen öffnet sich keine Tastatur.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const post = (p) => fetch(`${BASE}${p}`, { method: 'POST' });
const ok = (name) => console.log('OK  ', name);

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ locale: 'de-DE', viewport: { width: 412, height: 860 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const focusIs = (id) => page.waitForFunction((x) => document.activeElement?.id === x, id, { timeout: 5000 }).then(() => true, () => false);
  const pick = async (text) => {
    await page.locator('.pick-row', { hasText: text }).first().click();
    await page.waitForFunction(() => document.querySelectorAll('.sheet-root').length === 1);
  };
  await post(`/__mock/add-item?entity=todo.haushalt&summary=Keller&desc=${encodeURIComponent('Text\n- [ ] Regal\n- [ ] Boden')}`);

  await page.goto(APP);
  await page.waitForSelector('.list-tile');
  await page.locator('.list-tile', { hasText: 'Haushalt' }).click();
  await page.waitForSelector('li.swipe');

  // Neue Aufgabe
  await page.locator('#fab').click();
  await page.waitForSelector('#new-title');
  await page.locator('#new-title').fill('Zahnarzt');

  await page.locator('#new-due').click();
  await page.locator('#new-due').fill('2026-12-24');
  assert.ok(await focusIs('new-title'), 'Datum: Fokus nicht zurück im Titel');
  ok('Neue Aufgabe: nach dem Datum wieder im Titel');

  await page.locator('.sheet .recur-btn').click();
  await page.waitForSelector('.pick-row');
  await pick('wöchentlich');
  assert.ok(await focusIs('new-title'), 'Wiederholen: Fokus nicht zurück im Titel');
  ok('Neue Aufgabe: nach Wiederholen wieder im Titel');

  await page.locator('#new-description').fill('Bonusheft mitnehmen');
  await page.locator('.band-pick').click();
  await page.waitForSelector('.pick-row');
  await pick('Einkaufsliste');
  assert.ok(await focusIs('new-description'), 'Liste: Fokus nicht zurück in der Beschreibung');
  ok('Neue Aufgabe: nach der Listenwahl wieder in der Beschreibung');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet-root', { state: 'detached' });

  // Bearbeiten: Kästchen und Abhak-Kreis
  await page.locator('li.swipe', { hasText: 'Keller' }).locator('.item-title').click();
  await page.waitForSelector('.sheet .check-row');
  await page.locator('#sheet-description').focus();
  await page.locator('.sheet .check-row', { hasText: 'Regal' }).click();
  assert.ok(await focusIs('sheet-description'), 'Kästchen: Fokus nicht zurück');
  await page.locator('.sheet-check').click();
  assert.ok(await focusIs('sheet-description'), 'Abhak-Kreis: Fokus nicht zurück');
  ok('Bearbeiten: nach Kästchen und Abhak-Kreis wieder in der Beschreibung');

  // Ohne Tippen: keine Tastatur
  await page.evaluate(() => document.activeElement?.blur());
  await page.locator('.sheet .recur-btn').click();
  await page.waitForSelector('.pick-row');
  await pick('monatlich');
  await page.waitForTimeout(300);
  assert.ok(!(await page.evaluate(() => document.activeElement?.matches('input[type=text], textarea'))), 'Ohne Tippen sprang der Fokus in ein Textfeld');
  ok('Ohne vorheriges Tippen öffnet sich keine Tastatur');

  assert.deepEqual(errors, []);
  await browser.close();
})().catch((e) => {
  console.log('FEHLER', e);
  process.exit(1);
});
