// Große Displays: Seitenleiste links, Startseite in Spalten, Aufgabe als Spalte rechts, Ansicht "Nebeneinander".
// Schmal bleibt alles wie auf dem Handy.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const ok = (n) => console.log('OK  ', n);
const items = async (entity) => (await fetch(`${BASE}/__mock/items?entity=${entity}`)).json();

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(APP);
    await page.waitForSelector('.list-tile');

    // 1. Seitenleiste mit Start, Woche, Suche, Nebeneinander, Listen und Einstellungen
    const side = page.locator('#sidebar');
    assert.ok(await side.isVisible(), 'Seitenleiste fehlt');
    for (const key of ['start', 'week', 'search', 'board', 'settings']) assert.equal(await side.locator(`[data-nav="${key}"]`).count(), 1, key);
    assert.equal(await side.locator('[data-list]').count(), 2);
    assert.equal(await side.locator('[data-nav="start"]').getAttribute('aria-current'), 'page');
    assert.equal(await side.locator('[data-nav="start"] .side-badge').innerText(), '1');
    assert.ok(await page.locator('#btn-week').isHidden(), 'Woche gehört in die Seitenleiste');
    ok('Seitenleiste mit Navigation und Listen');

    // 2. Startseite: Überfällig, Heute, nächste 7 Tage als Spalten
    const col = (key) => page.locator(`.dash-col[data-col="${key}"]`);
    await col('overdue').waitFor();
    assert.equal(await col('overdue').locator('li.swipe').count(), 1);
    assert.match(await col('overdue').innerText(), /Altpapier rausstellen/);
    assert.match(await col('today').innerText(), /Milch/);
    assert.match(await col('week').innerText(), /Arzt anrufen/);
    assert.match(await col('week').innerText(), /Rauchmelder testen/);
    assert.equal(await page.locator('.filter-row').count(), 0);
    ok('Startseite zeigt drei Spalten');

    // 3. Liste über die Seitenleiste
    await side.locator('[data-list="todo.einkaufsliste"]').click();
    await page.waitForFunction(() => location.hash === '#/liste/todo.einkaufsliste');
    assert.equal(await side.locator('[data-list="todo.einkaufsliste"]').getAttribute('aria-current'), 'page');
    assert.ok(await page.locator('#btn-back').isHidden());
    ok('Liste öffnet sich aus der Seitenleiste');

    // 4. Aufgabe öffnet sich rechts, die Liste bleibt bedienbar
    const historyBefore = await page.evaluate(() => history.length);
    await page.locator('li.swipe', { hasText: 'Milch' }).click();
    await page.waitForSelector('.sheet-root.side.open');
    assert.equal(await page.inputValue('#sheet-title'), 'Milch');
    assert.equal(await page.locator('.sheet-scrim').isVisible(), false);
    // Platz für die Spalte (Übergang abwarten)
    await page.waitForFunction(() => parseFloat(getComputedStyle(document.getElementById('app')).marginRight) >= 400, null, { timeout: 3000 });
    assert.ok(await page.locator('li.swipe', { hasText: 'Milch' }).locator('.item-open').count());
    // Andere Aufgabe anklicken: Spalte wechselt, kein neuer Verlaufseintrag
    await page.locator('li.swipe', { hasText: 'Brot' }).click();
    await page.waitForFunction(() => document.querySelector('#sheet-title')?.value === 'Brot');
    assert.equal(await page.locator('.sheet-root').count(), 1);
    assert.equal(await page.evaluate(() => history.length), historyBefore + 1);
    ok('Aufgabe rechts, Wechsel ohne neuen Verlaufseintrag');

    // 5. Speichern aus der Spalte
    await page.fill('#sheet-title', 'Vollkornbrot');
    await page.locator('.sheet-root.side button[type=submit]').click();
    await page.waitForFunction(() => !document.querySelector('.sheet-root'));
    await page.locator('li.swipe', { hasText: 'Vollkornbrot' }).waitFor();
    assert.ok((await items('todo.einkaufsliste')).some((i) => i.summary === 'Vollkornbrot'));
    assert.equal(await page.evaluate(() => location.hash), '#/liste/todo.einkaufsliste');
    ok('Speichern in der Spalte');

    // 6. Schließen über X führt zur Liste, nicht zur vorigen Aufgabe
    await page.locator('li.swipe', { hasText: 'Milch' }).click();
    await page.waitForSelector('.sheet-root.side.open');
    await page.locator('li.swipe', { hasText: 'Vollkornbrot' }).click();
    await page.waitForFunction(() => document.querySelector('#sheet-title')?.value === 'Vollkornbrot');
    await page.locator('.sheet-close').click();
    await page.waitForFunction(() => !document.querySelector('.sheet-root'));
    assert.equal(await page.evaluate(() => location.hash), '#/liste/todo.einkaufsliste');
    ok('Schließen führt zur Liste');

    // 7. Nebeneinander: Spalten je Liste, schnell hinzufügen
    await side.locator('[data-nav="board"]').click();
    await page.waitForFunction(() => location.hash === '#/nebeneinander');
    const boardCol = (id) => page.locator(`.board-col[data-list="${id}"]`);
    assert.equal(await page.locator('.board-col').count(), 2);
    assert.match(await boardCol('todo.haushalt').innerText(), /Rauchmelder testen/);
    const input = boardCol('todo.haushalt').locator('.board-input');
    await input.fill('Keller aufräumen');
    await input.press('Enter');
    await boardCol('todo.haushalt').locator('li.swipe', { hasText: 'Keller aufräumen' }).waitFor();
    assert.ok((await items('todo.haushalt')).some((i) => i.summary === 'Keller aufräumen'));
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.refocus), 'board:todo.haushalt', 'Feld hat den Fokus verloren');
    assert.equal(await input.inputValue(), '');
    ok('Nebeneinander: Hinzufügen, Feld behält den Fokus');

    // 8. Ziehen in eine andere Spalte verschiebt
    await boardCol('todo.einkaufsliste').locator('li.swipe', { hasText: 'Milch' }).dragTo(boardCol('todo.haushalt'));
    await boardCol('todo.haushalt').locator('li.swipe', { hasText: 'Milch' }).waitFor();
    await page.waitForFunction(() => !document.querySelector('.board-col[data-list="todo.einkaufsliste"]').innerText.includes('Milch'));
    const moved = (await items('todo.haushalt')).find((i) => i.summary === 'Milch');
    assert.ok(moved, 'Milch nicht in Haushalt');
    assert.equal(moved.description, 'Fettarm, 1 Liter');
    assert.ok(!(await items('todo.einkaufsliste')).some((i) => i.summary === 'Milch'));
    ok('Ziehen verschiebt in die andere Liste');

    // 9. Aufgabe aus Nebeneinander öffnet als Fenster in der Mitte, die Spalten bleiben darunter
    await boardCol('todo.haushalt').locator('li.swipe', { hasText: 'Rauchmelder testen' }).click();
    await page.waitForSelector('.sheet-root.open');
    assert.equal(await page.locator('.sheet-root.side').count(), 0, 'Aus Nebeneinander rechts statt als Fenster');
    assert.ok(await page.locator('.sheet-scrim').isVisible());
    assert.equal(await page.locator('.board-col').count(), 2);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => location.hash === '#/nebeneinander' && !document.querySelector('.sheet-root'));
    ok('Aufgabe aus Nebeneinander öffnet als Fenster');

    // 10. Design: Kopf der Spalte eckig und so hoch wie die Kopfzeile, Meldung über dem Plus-Knopf, kein Zurück in den Einstellungen
    await side.locator('[data-list="todo.haushalt"]').click();
    await page.locator('li.swipe', { hasText: 'Rauchmelder testen' }).click();
    await page.waitForSelector('.sheet-root.side.open');
    const band = await page.locator('.sheet-root.side .sheet-band').evaluate((el) => ({ r: getComputedStyle(el).borderTopLeftRadius, hgt: el.getBoundingClientRect().height }));
    assert.equal(band.r, '0px', 'Kopf der Spalte ist oben rund');
    const header = await page.locator('.app-header').evaluate((el) => el.getBoundingClientRect().height);
    assert.ok(Math.abs(band.hgt - header) <= 2, `Kopf ${band.hgt} statt ${header}`);
    await page.locator('li.swipe', { hasText: 'Keller aufräumen' }).locator('.item-check').click();
    await page.waitForSelector('#snackbar:not([hidden])');
    await page.waitForTimeout(500);
    const snack = await page.locator('#snackbar').boundingBox();
    assert.ok(snack.y + snack.height <= 900, 'Meldung außerhalb');
    assert.ok(await page.locator('#fab').isHidden(), 'Schwebendes Plus auf großem Display');
    await page.keyboard.press('Escape');
    await side.locator('[data-nav="settings"]').click();
    await page.waitForFunction(() => location.hash === '#/einstellungen');
    assert.ok(await page.locator('#btn-back').isHidden(), 'Zurück in den Einstellungen');
    ok('Spaltenkopf eckig, kein schwebendes Plus, kein Zurück');

    // 10b. Neue Aufgabe: Knopf in der Kopfzeile und Feld oben in der Liste
    await side.locator('[data-list="todo.haushalt"]').click();
    await page.waitForFunction(() => location.hash === '#/liste/todo.haushalt');
    assert.ok(await page.locator('#btn-new').isVisible(), 'Knopf Neue Aufgabe fehlt');
    const quick = page.locator('.list-add .board-input');
    await quick.fill('Dachrinne prüfen');
    await quick.press('Enter');
    await page.locator('li.swipe', { hasText: 'Dachrinne prüfen' }).waitFor();
    assert.ok((await items('todo.haushalt')).some((i) => i.summary === 'Dachrinne prüfen'));
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.refocus), 'list:todo.haushalt', 'Feld hat den Fokus verloren');
    await page.locator('#btn-new').click();
    await page.waitForSelector('.sheet-root.open #new-title, .sheet-root.open input[name=title]');
    assert.match(await page.locator('.sheet-root.open').innerText(), /Haushalt/);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.sheet-root'));
    ok('Neue Aufgabe über Kopfzeile und Feld in der Liste');

    // 11. iPad quer (1024): Spalten der Startseite nicht zu schmal, Titel brechen nicht buchstabenweise um
    await page.setViewportSize({ width: 1024, height: 768 });
    await side.locator('[data-nav="start"]').click();
    await page.waitForSelector('.dash-col');
    for (const width of await page.locator('.dash-col').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width))) assert.ok(width >= 260, `Spalte nur ${width}px`);
    const titleWidth = await page.locator('.dash-col li.swipe .item-title', { hasText: 'Rauchmelder' }).evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(titleWidth >= 100, `Titel nur ${titleWidth}px breit`);
    ok('Startseite auf dem iPad lesbar');

    // 12. App-Name nur in der Seitenleiste, dort auch bei vielen Listen (Leiste scrollt) nicht gestaucht. Inhalt höchstens 1200px.
    assert.equal(await page.locator('#view-title').innerText(), 'Start');
    await page.setViewportSize({ width: 1280, height: 380 });
    const brand = await page.locator('.side-brand').evaluate((el) => ({ h: el.getBoundingClientRect().height, sh: el.scrollHeight }));
    assert.ok(brand.h >= brand.sh - 1 && brand.h > 30, `App-Name abgeschnitten: ${JSON.stringify(brand)}`);
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.waitForFunction(() => document.getElementById('content').getBoundingClientRect().width <= 1200);
    const box = await page.locator('#content').boundingBox();
    const appBox = await page.locator('#app').boundingBox();
    assert.ok(Math.abs(box.x + box.width / 2 - (appBox.x + appBox.width / 2)) <= 2, `Inhalt nicht mittig: ${JSON.stringify(box)}`);
    ok('App-Name einmal und vollständig, Inhalt höchstens 1200px');

    // 13. Schmal: keine Seitenleiste, Startseite wie auf dem Handy, Dialog von unten
    await page.setViewportSize({ width: 390, height: 800 });
    await side.locator('[data-nav="start"]').evaluate((el) => el.click());
    await page.waitForSelector('.filter-row');
    assert.ok(await side.isHidden());
    assert.equal(await page.locator('.dash').count(), 0);
    assert.ok(await page.locator('#btn-week').isVisible());
    await page.locator('.due-list li.swipe').first().click();
    await page.waitForSelector('.sheet-root.open');
    assert.equal(await page.locator('.sheet-root.side').count(), 0);
    assert.ok(await page.locator('.sheet-close').isHidden());
    ok('Schmal bleibt alles wie bisher');

    assert.deepEqual(errors, []);
    console.log('\nALLES OK');
  } catch (err) {
    console.error('FEHLER', err);
    await page.screenshot({ path: 'e2e62-fehler.png' }).catch(() => {});
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
