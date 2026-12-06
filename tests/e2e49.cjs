// Langes Wischen nach rechts: neues Datum über die Schnellwahl (wie im Dialog) mit Kalender-Symbol für ein freies Datum.
// Kurzes Wischen nach rechts erledigt weiterhin. Abbrechen lässt alles, wie es war. Rückgängig setzt das alte Datum zurück.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const getJson = async (p) => (await fetch(`${BASE}${p}`)).json();
const calls = () => getJson('/__mock/calls');
const item = async (uid) => (await getJson('/__mock/items?entity=todo.einkaufsliste')).find((i) => i.uid === uid);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(50);
  }
  throw new Error(`Bedingung nicht erfüllt: ${fn}`);
};
const dayStr = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ok = (name) => console.log('OK  ', name);

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 412, height: 860 }, hasTouch: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  const row = (text) => page.locator('li.swipe', { hasText: text });
  async function swipe(text, fraction) {
    await page.waitForFunction(() => !document.querySelector('[data-uid^="tmp-"]'));
    const box = await row(text).boundingBox();
    const y = box.y + box.height / 2;
    const x0 = box.x + 24;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (box.width * fraction * i) / 12, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  await page.goto(APP);
  await page.waitForSelector('.list-tile');
  await page.locator('.list-tile', { hasText: 'Einkaufsliste' }).click();
  await page.waitForSelector('li.swipe');

  // 1. Kurz nach rechts (ein Drittel): erledigt wie bisher, kein Fenster
  let n0 = (await calls()).length;
  await swipe('Brot', 0.33);
  await until(async () => (await item('u1')).status === 'completed');
  assert.equal(await page.locator('.reschedule-chips').count(), 0);
  ok('Kurz nach rechts: erledigt');

  // 2. Weit nach rechts: Fenster mit Schnellwahl und Kalender-Symbol
  await swipe('Milch', 0.7);
  await page.waitForSelector('.reschedule-chips');
  const labels = await page.locator('.reschedule-chips .quick-chip').allInnerTexts();
  assert.deepEqual(labels.slice(0, 12), ['Keine', 'Heute', 'Morgen', '1 Woche', '2 Wochen', '3 Wochen', '1 Monat', '2 Monate', '3 Monate', '1 Jahr', '2 Jahre', '3 Jahre']);
  assert.equal(await page.locator('.reschedule-chips .reschedule-pick[aria-label="Datum wählen …"]').count(), 1);
  assert.equal((await item('u2')).status, 'needs_action', 'Weites Wischen hat erledigt');
  ok('Weit nach rechts: Fenster mit Schnellwahl und Kalender-Symbol, nicht erledigt');

  // 3. "1 Woche": neues Datum, Meldung mit Rückgängig
  n0 = (await calls()).length;
  await page.locator('.reschedule-chips .quick-chip', { hasText: '1 Woche' }).click();
  await until(async () => (await item('u2')).due === dayStr(7));
  await page.waitForFunction(() => /Fällig/.test(document.querySelector('#snackbar').textContent));
  await page.locator('#snackbar .snackbar-action').click();
  await until(async () => (await item('u2')).due === dayStr(0));
  ok('1 Woche setzt das Datum, Rückgängig holt das alte zurück');

  // 4. Abbrechen: nichts gesendet, Zeile wieder da
  await swipe('Milch', 0.7);
  await page.waitForSelector('.reschedule-chips');
  n0 = (await calls()).length;
  await page.keyboard.press('Escape');
  await page.waitForSelector('.reschedule-chips', { state: 'detached' });
  await sleep(500);
  assert.equal((await calls()).length, n0);
  assert.ok(await row('Milch').isVisible());
  ok('Abbrechen ändert nichts');

  // 5. Erledigte Aufgabe: weit nach rechts öffnet kein Fenster (öffnet sie nur wieder)
  await page.locator('.done-section, .done-toggle, button', { hasText: /Erledigt \(/ }).first().click();
  await page.waitForSelector('li.swipe:has-text("Brot")');
  await swipe('Brot', 0.7);
  await sleep(500);
  assert.equal(await page.locator('.reschedule-chips').count(), 0);
  await until(async () => (await item('u1')).status === 'needs_action');
  ok('Erledigte Aufgabe: weit nach rechts öffnet wieder, kein Datumsfenster');

  assert.deepEqual(errors, []);
  await browser.close();
})().catch((e) => {
  console.log('FEHLER', e);
  process.exit(1);
});
