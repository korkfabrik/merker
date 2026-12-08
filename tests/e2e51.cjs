// Sortieren per Ziehen: Die Zeile bleibt unter dem Finger, auch wenn die Liste am unteren Rand mitscrollt und man danach
// die Richtung wechselt. Vorher verlor der Griff beim ersten Umsortieren die Pointer-Capture (Zeile blieb stehen und sprang),
// und das Scrollen am Rand wurde doppelt auf die Position gerechnet.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const post = (p) => fetch(`${BASE}${p}`, { method: 'POST' });
const getJson = async (p) => (await fetch(`${BASE}${p}`)).json();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (name) => console.log('OK  ', name);

(async () => {
  for (let i = 0; i < 14; i++) await post(`/__mock/add-item?entity=todo.einkaufsliste&summary=Artikel${i}`);
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 393, height: 700 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const offset = (fy) => page.evaluate((f) => { const r = document.querySelector('li.lifting').getBoundingClientRect(); return r.top + r.height / 2 - f; }, fy);

  await page.goto(APP);
  await page.waitForSelector('.list-tile');
  await page.locator('.list-tile', { hasText: 'Einkaufsliste' }).click();
  await page.waitForSelector('li.swipe');
  await page.locator('#btn-sort').click();
  await page.waitForSelector('.drag-handle');
  await sleep(300);

  const moving = await page.locator('li.swipe').nth(1).getAttribute('data-uid');
  const h = await page.locator('li.swipe').nth(1).locator('.drag-handle').boundingBox();
  const x = h.x + h.width / 2;
  let y = h.y + h.height / 2;
  const offsets = [];
  await touch('touchStart', x, y);
  // Nach unten bis in den Rand, dort stehen bleiben (Liste scrollt mit), dann zurück nach oben
  while (y < 670) { y += 8; await touch('touchMove', x, y); await sleep(20); offsets.push(await offset(y)); }
  for (let i = 0; i < 8; i++) { await sleep(100); offsets.push(await offset(y)); }
  const scrolled = await page.evaluate(() => document.querySelector('#content').scrollTop);
  for (let i = 0; i < 20; i++) { y -= 10; await touch('touchMove', x, y); await sleep(40); offsets.push(await offset(y)); }
  const worst = Math.max(...offsets.map(Math.abs));
  assert.ok(scrolled > 100, `Liste scrollt am Rand nicht mit (${scrolled})`);
  assert.ok(worst < 40, `Zeile entfernt sich vom Finger (bis ${Math.round(worst)} px)`);
  ok('Zeile bleibt unter dem Finger, auch beim Scrollen am Rand und beim Richtungswechsel');

  // Loslassen: Reihenfolge wird an HA geschickt und stimmt mit der Anzeige überein
  await touch('touchEnd');
  await page.waitForFunction(() => !document.querySelector('li.lifting'));
  const shown = await page.locator('li.swipe').evaluateAll((els) => els.map((e) => e.dataset.uid));
  for (let i = 0; i < 100; i++) {
    const server = (await getJson('/__mock/items?entity=todo.einkaufsliste')).filter((it) => it.status === 'needs_action').map((it) => it.uid);
    if (JSON.stringify(server) === JSON.stringify(shown)) break;
    await sleep(50);
  }
  const server = (await getJson('/__mock/items?entity=todo.einkaufsliste')).filter((it) => it.status === 'needs_action').map((it) => it.uid);
  assert.deepEqual(server, shown);
  assert.notEqual(shown[1], moving, 'Zeile wurde nicht verschoben');
  ok('Nach dem Loslassen: Reihenfolge in HA wie angezeigt');

  assert.deepEqual(errors, []);
  await browser.close();
})().catch((e) => {
  console.log('FEHLER', e);
  process.exit(1);
});
