// Spalte rechts: Wechsel zu einer anderen Aufgabe oder Ansicht speichert Änderungen, mit Rückgängig.
// X und Escape verwerfen weiter, ohne Änderung wird nichts gesendet. Auf dem Handy verwirft Schließen wie bisher.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const ok = (n) => console.log('OK  ', n);
const items = async (entity) => (await fetch(`${BASE}/__mock/items?entity=${entity}`)).json();
const until = async (fn, what) => {
  const end = Date.now() + 8000;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Nicht eingetreten: ${what}`);
};
const LIST = 'todo.einkaufsliste';
const find = async (summary) => (await items(LIST)).find((i) => i.summary === summary);

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ locale: 'de-DE', viewport: { width: 1280, height: 800 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const row = (text) => page.locator('#content li.swipe', { hasText: text });
  const open = async (text) => {
    await row(text).locator('.item-title').click();
    await page.waitForFunction((v) => document.querySelector('#sheet-title')?.value === v, text);
  };
  const closed = () => page.waitForFunction(() => !document.querySelector('.sheet-root'));
  const snack = page.locator('#snackbar');
  try {
    await page.goto(APP);
    await page.locator('.side-nav[data-list="todo.einkaufsliste"]').click();
    await page.waitForFunction(() => location.hash === '#/liste/todo.einkaufsliste');

    // 1. Andere Aufgabe anklicken: Titel, Datum und Beschreibung sind gespeichert
    const before = await find('Milch');
    await open('Milch');
    await page.fill('#sheet-title', 'Hafermilch');
    await page.fill('#sheet-due', '2031-05-04');
    await page.fill('#sheet-description', 'Zwei Liter');
    await open('Brot');
    await until(async () => (await find('Hafermilch'))?.description === 'Zwei Liter', 'Änderung gespeichert');
    assert.equal((await find('Hafermilch')).due, '2031-05-04');
    assert.match(await snack.innerText(), /Gespeichert: Hafermilch/);
    assert.equal(await page.inputValue('#sheet-title'), 'Brot');
    ok('Wechsel zu einer anderen Aufgabe speichert');

    // 2. Rückgängig stellt alles wieder her, die offene Aufgabe bleibt offen
    await snack.locator('button').click();
    await until(async () => (await find('Milch'))?.description === before.description, 'Rückgängig');
    assert.equal((await find('Milch')).due, before.due);
    assert.equal(await page.inputValue('#sheet-title'), 'Brot');
    ok('Rückgängig stellt den alten Stand her');

    // 3. Ohne Änderung wird nichts gesendet
    await fetch(`${BASE}/__mock/calls`);
    const count = async () => JSON.stringify(await (await fetch(`${BASE}/__mock/calls`)).json()).split('update_item').length;
    const calls = await count();
    await open('Milch');
    await open('Brot');
    await page.waitForTimeout(400);
    assert.equal(await count(), calls, 'Unnötig gespeichert');
    ok('Ohne Änderung wird nichts gesendet');

    // 4. Escape und X verwerfen
    await page.fill('#sheet-title', 'Verworfen A');
    await page.keyboard.press('Escape');
    await closed();
    await open('Brot');
    await page.fill('#sheet-title', 'Verworfen B');
    await page.locator('.sheet-close').click();
    await closed();
    await page.waitForTimeout(400);
    assert.equal(await count(), calls);
    assert.ok(await find('Brot'));
    ok('Escape und X verwerfen');

    // 5. Wechsel über die Seitenleiste speichert auch, samt getippter Unteraufgabe. Leerer Titel: der alte bleibt.
    await open('Brot');
    await page.locator('.sheet .label-btn', { hasText: 'Unteraufgabe' }).click();
    await page.fill('.check-add-input', 'Beim Bäcker');
    await page.fill('#sheet-title', '');
    await page.locator('[data-nav="week"]').click();
    await closed();
    await until(async () => /- \[ \] Beim Bäcker/.test((await find('Brot'))?.description ?? ''), 'Unteraufgabe gespeichert');
    ok('Wechsel über die Seitenleiste speichert');

    // 6. Abhak-Kreis und Wechsel: Aufgabe ist erledigt
    await page.locator('.side-nav[data-list="todo.einkaufsliste"]').click();
    await open('Altpapier rausstellen');
    await page.locator('.sheet-check').click();
    await open('Milch');
    await until(async () => (await find('Altpapier rausstellen')).status === 'completed', 'erledigt');
    ok('Abhak-Kreis wird beim Wechsel übernommen');

    // 7. Handy: Antippen neben dem Dialog verwirft wie bisher
    await page.keyboard.press('Escape');
    await closed();
    await page.setViewportSize({ width: 390, height: 800 });
    await open('Milch');
    await page.fill('#sheet-title', 'Verworfen C');
    await page.goBack();
    await closed();
    await page.waitForTimeout(400);
    assert.ok(await find('Milch'));
    ok('Handy: Schließen verwirft wie bisher');

    assert.deepEqual(errors, []);
    console.log('\nALLES OK');
  } catch (err) {
    console.error('FEHLER', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
