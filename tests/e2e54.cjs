// Startseite "Fällig" (Variante C1): eine Zeile Beschreibung links, Listenname rechtsbündig unter dem Datum,
// mit Listen-Symbol dahinter (bei Einstellung Symbol). Mehrzeilige Beschreibung: erste Zeile und "…".
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const post = (p) => fetch(`${BASE}${p}`, { method: 'POST' });
const ok = (name) => console.log('OK  ', name);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

(async () => {
  await post(`/__mock/add-item?entity=todo.haushalt&summary=Heizung&due=${today()}&desc=${encodeURIComponent('Ventile prüfen\nDanach Druck messen\n- [ ] Bad')}`);
  await post('/__mock/set-icon?entity=todo.haushalt&icon=mdi:home');
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 412, height: 860 } });
  await context.addInitScript(() => localStorage.setItem('merker.listMarker', '"icon"'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(APP);
  await page.waitForSelector('.due-list li.swipe:has-text("Heizung")');
  const row = page.locator('.due-list li.swipe', { hasText: 'Heizung' });
  await row.locator('.item-list-icon path[d]').waitFor();

  // 1. Erste Zeile und "…", Unteraufgaben-Zeilen nicht im Text
  assert.equal(await row.locator('.item-desc-text').innerText(), 'Ventile prüfen …');
  ok('Mehrzeilige Beschreibung: erste Zeile und …');

  // 2. Listenname mit Symbol dahinter, rechtsbündig unter dem Datum, rechts neben der Beschreibung
  const geo = await row.evaluate((li) => {
    const box = (sel) => li.querySelector(sel).getBoundingClientRect().toJSON();
    return { due: box('.chip'), list: box('.item-list'), icon: box('.item-list-icon'), text: box('.item-desc-text'), name: li.querySelector('.item-list').textContent };
  });
  assert.equal(geo.name, 'Haushalt');
  assert.ok(Math.abs(geo.list.right - geo.due.right) < 3, `Name nicht rechtsbündig unter dem Datum: ${JSON.stringify(geo)}`);
  assert.ok(geo.list.top >= geo.due.bottom - 2, 'Name nicht unter dem Datum');
  assert.ok(geo.icon.left > geo.list.left + 20, 'Symbol nicht hinter dem Namen');
  assert.ok(geo.text.right <= geo.list.left + 1, 'Beschreibung nicht links vom Namen');
  ok('Name und Symbol rechtsbündig unter dem Datum, Beschreibung links');

  assert.deepEqual(errors, []);
  await browser.close();
})().catch((e) => {
  console.log('FEHLER', e);
  process.exit(1);
});
