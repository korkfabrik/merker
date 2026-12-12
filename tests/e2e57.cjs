// Wischgesten einstellbar: rechts und links je kurz und weit eine Aktion (Bedienung). Alte Einstellung wird übernommen.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const calls = async () => (await fetch(`${BASE}/__mock/calls`)).json();
const ok = (n) => console.log('OK  ', n);
const pad = (n) => String(n).padStart(2, '0');
const plus = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 800 }, hasTouch: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const rows = (text) => page.locator('li.swipe', { hasText: text });
  // fraction > 0: nach rechts, < 0: nach links (Anteil der Zeilenbreite)
  async function swipe(locator, fraction) {
    const box = await locator.boundingBox();
    const y = box.y + box.height / 2;
    const x0 = fraction > 0 ? box.x + 12 : box.x + box.width - 12;
    const x1 = x0 + box.width * fraction;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 12, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  const waitCall = async (n, service) => {
    for (let i = 0; i < 50; i++) {
      const found = (await calls()).slice(n).filter((c) => c.service === service);
      if (found.length) return found;
      await page.waitForTimeout(100);
    }
    return [];
  };
  const values = () => page.locator('.swipe-pick .swipe-value').allInnerTexts();
  const choose = async (index, label) => {
    await page.locator('.swipe-pick').nth(index).click();
    await page.locator('.pick-row', { hasText: label }).first().click();
    await page.waitForFunction(([i, l]) => document.querySelectorAll('.swipe-pick .swipe-value')[i]?.textContent === l, [index, label]);
  };
  try {
    await page.goto(APP);
    await page.waitForSelector('.list-tile');

    // 1. Alte Einstellung (links löschen) wird übernommen: links kurz Löschen, links weit Nichts
    await page.evaluate(() => localStorage.setItem('merker.swipeLeft', JSON.stringify('delete')));
    await page.goto(`${APP}#/einstellungen/bedienung`);
    await page.waitForSelector('.swipe-pick');
    assert.deepEqual(await values(), ['Erledigen', 'Später', 'Löschen', 'Nichts']);
    ok('Alte Einstellung übernommen');

    // 2. Auswahl im Fenster: alle Aktionen, gewählte mit Haken
    await page.locator('.swipe-pick').nth(0).click();
    await page.waitForSelector('.pick-row');
    assert.deepEqual(await page.locator('.pick-row .pick-name').allInnerTexts(), ['Erledigen', 'Datum wählen', 'Später', 'Auf morgen', 'Verschieben', 'Wichtig an oder aus', 'Löschen', 'Nichts']);
    assert.equal(await page.locator('.pick-row[aria-pressed="true"] .pick-name').innerText(), 'Erledigen');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.sheet-root', { state: 'detached' });

    // Neu: rechts kurz Wichtig, rechts weit Auf morgen, links kurz Nichts, links weit Verschieben
    await choose(0, 'Wichtig an oder aus');
    await choose(1, 'Auf morgen');
    await choose(2, 'Nichts');
    await choose(3, 'Verschieben');
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('merker.swipe'))), { right: 'prio', farRight: 'tomorrow', left: 'none', farLeft: 'move' });
    await page.evaluate(() => { location.hash = '#/einstellungen'; });
    await page.waitForSelector('.menu-row');
    assert.match(await page.locator('.menu-row', { hasText: 'Bedienung' }).innerText(), /Rechts: Wichtig an oder aus · Links: Nichts/);
    ok('Vier Gesten einstellbar, gespeichert, Übersicht zeigt die Wahl');

    // 3. In der Liste: rechts kurz setzt Wichtig, mit Rückgängig
    await page.goto(`${APP}#/liste/todo.einkaufsliste`);
    await page.waitForSelector('li.swipe');
    assert.ok(await rows('Brot').evaluate((e) => e.style.getPropertyValue('--sw-r-glyph').includes('prio')), 'Symbol rechts kurz');
    let n = (await calls()).length;
    await swipe(rows('Brot'), 0.35);
    let c = (await waitCall(n, 'update_item'))[0];
    assert.equal(c.data.rename, '❗ Brot');
    await page.waitForFunction(() => /Wichtig: Brot/.test(document.querySelector('#snackbar').textContent));
    n = (await calls()).length;
    await page.locator('.snackbar-action').click();
    c = (await waitCall(n, 'update_item'))[0];
    assert.equal(c.data.rename, 'Brot');
    ok('Rechts kurz: Wichtig mit Rückgängig');

    // 4. Rechts weit: Datum direkt auf morgen, ohne Fenster
    await page.waitForTimeout(500);
    n = (await calls()).length;
    await swipe(rows('Brot'), 0.7);
    c = (await waitCall(n, 'update_item'))[0];
    assert.equal(c.data.due_date, plus(1));
    assert.equal(await page.locator('.sheet-root').count(), 0, 'kein Fenster');
    ok('Rechts weit: auf morgen');

    // 5. Links kurz Nichts: federt zurück, nichts passiert. Links weit: Verschieben
    await page.waitForTimeout(500);
    n = (await calls()).length;
    await swipe(rows('Milch'), -0.35);
    await page.waitForTimeout(600);
    assert.equal((await calls()).length, n, 'keine Änderung');
    assert.equal(await page.locator('.sheet-root').count(), 0);
    await swipe(rows('Milch'), -0.7);
    await page.waitForSelector('.pick-row');
    assert.match(await page.locator('.pick-title').innerText(), /verschieben/i);
    await page.keyboard.press('Escape');
    ok('Links kurz Nichts, links weit Verschieben');

    assert.deepEqual(errors, []);
    console.log('\nE2E57 BESTANDEN');
  } catch (err) {
    console.log('FEHLER', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
