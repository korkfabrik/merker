// Zahnrad in der Liste öffnet die Listeneinstellungen. Titel ohne automatische Großschreibung.
// Unteraufgaben bei "Neue Aufgabe": Stift zum Ändern, Griff zum Umsortieren, X zum Entfernen.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const ok = (n) => console.log('OK  ', n);
const calls = async () => (await fetch(`${BASE}/__mock/calls`)).json();

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ locale: 'de-DE', viewport: { width: 390, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(APP);
    await page.waitForSelector('.list-tile');
    await page.evaluate(() => { location.hash = '#/liste/todo.einkaufsliste'; });
    await page.waitForSelector('li.swipe');

    // 1. Zahnrad in der Liste führt in die Einstellungen dieser Liste, Zurück wieder in die Liste
    await page.locator('#btn-settings').click();
    await page.waitForURL(/#\/einstellungen\/todo\.einkaufsliste$/);
    await page.locator('#btn-back').click();
    await page.waitForURL(/#\/liste\/todo\.einkaufsliste$/);
    await page.waitForSelector('li.swipe');
    ok('Zahnrad in der Liste öffnet die Listeneinstellungen');

    // 2. Titel ohne automatische Großschreibung
    await page.locator('#fab').click();
    await page.waitForSelector('#new-title');
    assert.equal(await page.locator('#new-title').getAttribute('autocapitalize'), 'none');
    ok('Titel neue Aufgabe ohne Großschreibung');

    // 3. Unteraufgaben: ändern, umsortieren, entfernen
    await page.fill('#new-title', 'Umzug');
    await page.locator('.sheet .label-btn', { hasText: 'Unteraufgabe' }).click();
    for (const s of ['A', 'B', 'Cx', 'D']) {
      await page.fill('.sheet .check-add-input', s);
      await page.keyboard.press('Enter');
    }
    await page.locator('.new-sub', { hasText: 'Cx' }).locator('.sub-edit').first().click();
    await page.fill('.sub-edit-input', 'C');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.new-sub-text:text-is("C")');
    ok('Unteraufgabe mit dem Stift geändert');
    assert.equal(await page.locator('.sheet .check-add-input').getAttribute('enterkeyhint'), 'enter');
    assert.ok(await page.evaluate(() => document.activeElement?.classList.contains('check-add-input')), 'Fokus nach Enter verloren');
    ok('Neue Aufgabe: nach Enter weiter im Feld für Unteraufgaben');

    const hC = await page.locator('.sub-swipe', { hasText: 'C' }).locator('.sub-handle').boundingBox();
    const rA = await page.locator('.sub-swipe', { hasText: 'A' }).boundingBox();
    await page.mouse.move(hC.x + hC.width / 2, hC.y + hC.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(hC.x + hC.width / 2, hC.y + hC.height / 2 - ((hC.y - rA.y + 10) * i) / 12);
    await page.mouse.up();
    await page.waitForFunction(() => [...document.querySelectorAll('.new-sub-text')].map((e) => e.textContent).join() === 'C,A,B,D');
    ok('Unteraufgabe per Griff nach oben gezogen');

    await page.locator('.new-sub', { hasText: 'D' }).locator('button[aria-label="Entfernen: D"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.new-sub').length === 3);
    ok('X entfernt die Unteraufgabe');

    // Während eine Unteraufgabe bearbeitet wird, wirkt ein Tipp auf das X einer anderen sofort
    await page.fill('.sheet .check-add-input', 'E');
    await page.keyboard.press('Enter');
    await page.locator('.new-sub', { hasText: 'A' }).locator('.sub-edit').first().click();
    await page.waitForSelector('.sub-edit-input');
    await page.locator('button[aria-label="Entfernen: E"]').click();
    await page.waitForFunction(() => [...document.querySelectorAll('.new-sub-text')].map((e) => e.textContent).join() === 'C,A,B');
    assert.equal(await page.locator('.sub-edit-input').count(), 0);
    ok('X wirkt auch, während eine andere Unteraufgabe bearbeitet wird');

    const n = (await calls()).length;
    await page.locator('.sheet button[type=submit]').click();
    let add;
    for (let i = 0; i < 50 && !add; i++) {
      add = (await calls()).slice(n).find((c) => c.service === 'add_item');
      if (!add) await page.waitForTimeout(100);
    }
    assert.equal(add.data.description, '- [ ] C\n- [ ] A\n- [ ] B');
    ok('Reihenfolge und Änderung kommen in HA an');

    // 4. Titel beim Bearbeiten ebenfalls ohne Großschreibung
    await page.waitForSelector('.sheet', { state: 'detached' });
    await page.locator('li.swipe', { hasText: 'Umzug' }).click();
    await page.waitForSelector('#sheet-title');
    assert.equal(await page.locator('#sheet-title').getAttribute('autocapitalize'), 'none');
    ok('Titel beim Bearbeiten ohne Großschreibung');

    // 4b. Nach Enter bleibt man im Feld für die nächste Unteraufgabe, die Taste heißt "Enter" statt "Fertig" (Android schließt sonst die Tastatur)
    assert.equal(await page.locator('.sheet .check-add-input').getAttribute('enterkeyhint'), 'enter');
    await page.fill('.sheet .check-add-input', 'E');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.check-text:text-is("E")');
    await page.waitForTimeout(400);
    assert.ok(await page.evaluate(() => document.activeElement?.classList.contains('check-add-input')), 'Fokus nach Enter verloren');
    await page.keyboard.type('F');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.check-text:text-is("F")');
    ok('Bearbeiten: nach Enter gleich die nächste Unteraufgabe tippen');

    // 4c. Beim Bearbeiten: Stift offen, dann Tipp auf eine andere Unteraufgabe. Der Tipp wirkt, die Änderung bleibt.
    await page.waitForTimeout(400);
    await page.locator('.sub-swipe', { hasText: 'C' }).first().locator('.sub-edit').click();
    await page.waitForSelector('.sub-edit-input');
    await page.fill('.sub-edit-input', 'C neu');
    await page.locator('.check-row', { hasText: 'A' }).click();
    await page.waitForFunction(() => document.querySelector('.check-row.is-checked')?.textContent.includes('A'));
    assert.equal(await page.locator('.sub-edit-input').count(), 0);
    await page.waitForSelector('.check-text:text-is("C neu")');
    let stored = '';
    for (let i = 0; i < 50; i++) {
      stored = (await (await fetch(`${BASE}/__mock/items?entity=todo.einkaufsliste`)).json()).find((item) => item.summary === 'Umzug')?.description ?? '';
      if (stored.includes('C neu') && stored.includes('- [x] A')) break;
      await page.waitForTimeout(100);
    }
    assert.match(stored, /- \[ \] C neu/);
    assert.match(stored, /- \[x\] A/);
    ok('Bearbeiten: Tipp auf andere Unteraufgabe wirkt, während eine per Stift offen ist');

    // 5. Einkaufsansicht im breiten Fenster: Kacheln bleiben etwa so groß wie auf dem Handy
    await page.keyboard.press('Escape');
    await page.waitForSelector('.sheet', { state: 'detached' });
    await page.setViewportSize({ width: 900, height: 700 });
    await page.evaluate(() => localStorage.setItem('merker.shoppingLists', JSON.stringify(['todo.einkaufsliste'])));
    await page.reload();
    await page.waitForSelector('.shop-tile');
    const width = await page.locator('.shop-tile').first().evaluate((e) => e.getBoundingClientRect().width);
    assert.ok(width < 160, `Kachel ${width}px breit`);
    ok('Einkaufskacheln im breiten Fenster nicht riesig');

    assert.deepEqual(errors, []);
  } catch (err) {
    console.error('FEHLER', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
