// "Nebeneinander" mit dem Finger (iPad): Halten und Ziehen verschiebt, Halten und Loslassen wählt ein Datum,
// Tippen und Wischen bleiben. Dazu der Filter "Wichtig" auf der großen Startseite.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const ok = (n) => console.log('OK  ', n);
const items = async (entity) => (await fetch(`${BASE}/__mock/items?entity=${entity}`)).json();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await fetch(`${BASE}/__mock/add-item?entity=todo.haushalt&summary=${encodeURIComponent('❗ Dach prüfen')}`, { method: 'POST' });
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 1180, height: 820 }, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const cdp = await context.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const col = (id) => page.locator(`.board-col[data-list="${id}"]`);
  const row = (id, text) => col(id).locator('li.swipe', { hasText: text });
  const center = async (locator) => {
    const b = await locator.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const glide = async (from, to) => {
    for (let i = 1; i <= 10; i++) {
      await touch('touchMove', from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10);
      await sleep(20);
    }
  };
  try {
    // 1. Filter "Wichtig" auf der Startseite
    await page.goto(APP);
    const chip = page.locator('.dash-filter .filter-chip');
    await chip.waitFor();
    assert.match(await chip.innerText(), /Wichtig\s*2/);
    assert.equal(await page.locator('.dash-col').count(), 3);
    await chip.click();
    await page.waitForSelector('.dash-col[data-col="later"]');
    assert.equal(await chip.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.dash li.swipe').count(), 2);
    assert.match(await page.locator('.dash-col[data-col="week"]').innerText(), /Arzt anrufen/);
    assert.match(await page.locator('.dash-col[data-col="later"]').innerText(), /Dach prüfen/);
    await chip.click();
    await page.waitForFunction(() => document.querySelectorAll('.dash-col').length === 3);
    ok('Filter Wichtig zeigt alles Wichtige, auch ohne Datum');

    // 2. Tippen öffnet die Aufgabe
    await page.locator('[data-nav="board"]').click();
    await row('todo.einkaufsliste', 'Milch').waitFor();
    let from = await center(row('todo.haushalt', 'Rauchmelder'));
    await page.touchscreen.tap(from.x, from.y);
    await page.waitForSelector('#sheet-title');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.sheet-root'));
    ok('Tippen öffnet die Aufgabe');

    // 3. Halten und Ziehen verschiebt in die andere Spalte
    from = await center(row('todo.einkaufsliste', 'Milch'));
    const to = await center(col('todo.haushalt'));
    await touch('touchStart', from.x, from.y);
    await page.waitForSelector('.board-ghost');
    await glide(from, to);
    await page.waitForSelector('.board-col[data-list="todo.haushalt"].board-drop');
    await touch('touchEnd');
    await row('todo.haushalt', 'Milch').waitFor();
    await row('todo.einkaufsliste', 'Milch').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.board-ghost, .board-drop, .lifting').count(), 0);
    assert.equal((await items('todo.haushalt')).find((i) => i.summary === 'Milch').description, 'Fettarm, 1 Liter');
    assert.equal(await page.locator('.sheet-root').count(), 0, 'Dialog ist aufgegangen');
    ok('Halten und Ziehen verschiebt');

    // 4. In die eigene Spalte zurück: nichts passiert
    from = await center(row('todo.einkaufsliste', 'Brot'));
    await touch('touchStart', from.x, from.y);
    await page.waitForSelector('.board-ghost');
    await glide(from, { x: from.x, y: from.y + 80 });
    await touch('touchEnd');
    await sleep(500);
    assert.equal(await row('todo.einkaufsliste', 'Brot').count(), 1);
    assert.equal(await page.locator('.sheet-root, .board-ghost').count(), 0);
    ok('Zurück in die eigene Spalte ändert nichts');

    // 5. Halten und Loslassen ohne Bewegung: Datum wählen
    from = await center(row('todo.einkaufsliste', 'Brot'));
    await touch('touchStart', from.x, from.y);
    await page.waitForSelector('.board-ghost');
    await sleep(500);
    assert.equal(await page.locator('.sheet-root').count(), 0, 'Datum kommt schon während des Haltens');
    await touch('touchEnd');
    await page.waitForSelector('.sheet-root.open');
    assert.equal(await page.locator('#sheet-title').count(), 0);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.sheet-root'));
    ok('Halten und Loslassen wählt ein Datum');

    // 6. Schnelles Wischen erledigt weiter, ohne anzuheben
    await sleep(900);
    const box = await row('todo.einkaufsliste', 'Brot').boundingBox();
    const y = box.y + box.height / 2;
    await touch('touchStart', box.x + 20, y);
    for (let i = 1; i <= 8; i++) await touch('touchMove', box.x + 20 + (box.width * 0.4 * i) / 8, y);
    await touch('touchEnd');
    await row('todo.einkaufsliste', 'Brot').waitFor({ state: 'detached' });
    assert.equal((await items('todo.einkaufsliste')).find((i) => i.summary === 'Brot').status, 'completed');
    ok('Wischen erledigt weiter');

    assert.deepEqual(errors, []);
    console.log('\nALLES OK');
  } catch (err) {
    console.error('FEHLER', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
