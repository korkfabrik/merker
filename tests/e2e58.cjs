// Suche in einer Liste: Lupe oben oder oben nach unten ziehen. Treffer nur aus dieser Liste, Zurück führt in die Liste.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const ok = (n) => console.log('OK  ', n);

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 800 }, hasTouch: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const pull = async (distance) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 300 }] });
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: 300 + (distance * i) / 10 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const titles = () => page.locator('#content .item-title').allInnerTexts();
  try {
    await page.goto(APP);
    await page.waitForSelector('.list-tile');
    await page.evaluate(() => { location.hash = '#/liste/todo.einkaufsliste'; });
    await page.waitForSelector('li.swipe');

    // 1. Lupe in der Listenansicht öffnet die Suche in dieser Liste
    await page.locator('#btn-search').click();
    await page.waitForURL(/#\/suche\/todo\.einkaufsliste$/);
    const input = page.locator('.searchbar input');
    assert.equal(await input.getAttribute('placeholder'), 'In Einkaufsliste suchen');
    assert.equal(await page.locator('#view-title').innerText(), 'Einkaufsliste');
    ok('Lupe öffnet die Suche in der Liste');

    // 2. Nur Treffer aus dieser Liste, ohne Listennamen an der Aufgabe
    await input.fill('a');
    await page.waitForSelector('#content .item-title');
    const found = await titles();
    assert.ok(found.some((t) => t.includes('Altpapier')), JSON.stringify(found));
    assert.ok(!found.some((t) => t.includes('Rauchmelder')), `Treffer aus anderer Liste: ${JSON.stringify(found)}`);
    assert.equal(await page.locator('#content .item-list').count(), 0, 'kein Listenname');
    assert.equal(await page.locator('.search-lists').count(), 0, 'keine Listen-Treffer');
    await input.fill('einkauf');
    await page.waitForFunction(() => !document.querySelector('#content .item-title'));
    ok('Treffer nur aus dieser Liste, Listenname zählt nicht');

    // 3. Zurück führt in die Liste
    await page.locator('#btn-back').click();
    await page.waitForURL(/#\/liste\/todo\.einkaufsliste$/);
    await page.waitForSelector('li.swipe');
    ok('Zurück in die Liste');

    // 4. Oben nach unten ziehen öffnet dieselbe Suche, kurzes Ziehen nicht
    await pull(30);
    await page.waitForTimeout(300);
    assert.match(page.url(), /#\/liste\/todo\.einkaufsliste$/);
    await pull(140);
    await page.waitForURL(/#\/suche\/todo\.einkaufsliste$/);
    ok('Nach unten ziehen öffnet die Suche in der Liste');

    // 5. Startseite: Lupe und Ziehen suchen weiter in allen Listen
    await page.evaluate(() => { location.hash = '#/'; });
    await page.waitForSelector('.list-tile');
    await pull(140);
    await page.waitForURL(/#\/suche$/);
    assert.equal(await page.locator('.searchbar input').getAttribute('placeholder'), 'Alle Listen durchsuchen');
    ok('Startseite: Suche über alle Listen wie bisher');

    // 6. Einkaufsansicht: keine Lupe (eigenes Feld oben)
    await page.evaluate(() => localStorage.setItem('merker.shoppingLists', JSON.stringify(['todo.einkaufsliste'])));
    await page.evaluate(() => { location.hash = '#/liste/todo.einkaufsliste'; });
    await page.waitForSelector('.shop-name');
    assert.equal(await page.locator('#btn-search').isHidden(), true);
    ok('Einkaufsansicht ohne Lupe');

    assert.deepEqual(errors, []);
    console.log('\nE2E58 BESTANDEN');
  } catch (err) {
    console.log('FEHLER', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
