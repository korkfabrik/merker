// Symbol der Liste statt Punkt: Einstellung unter Darstellung, Symbol aus HA (auch eines, das nicht eingebaut ist,
// wird aus den Symboldateien von HA geholt), Auswahl in den Einstellungen der Liste schreibt in HA, Standard setzt zurück,
// ohne Administrator-Rechte eine Meldung. Listen ohne Symbol behalten den Punkt.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const mdi = require('@mdi/js');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const post = (p) => fetch(`${BASE}${p}`, { method: 'POST' });
const getJson = async (p) => (await fetch(`${BASE}${p}`)).json();
const ok = (name) => console.log('OK  ', name);

(async () => {
  await post('/__mock/set-icon?entity=todo.einkaufsliste&icon=mdi:robot-vacuum');
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ locale: 'de-DE', viewport: { width: 412, height: 860 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const tile = (name) => page.locator('.list-tile', { hasText: name });
  const tilePath = (name) => tile(name).locator('.tile-icon path').getAttribute('d');

  await page.goto(APP);
  await page.waitForSelector('.list-tile');

  // 1. Standard: Punkt, kein Symbol
  assert.equal(await page.locator('.tile-icon').count(), 0);
  ok('Standard: Punkte statt Symbole');

  // 2. Darstellung: "Symbol". Einkaufsliste zeigt das Symbol aus HA (nicht eingebaut, aus den HA-Dateien), Haushalt den Punkt
  await page.evaluate(() => { location.hash = '#/einstellungen/darstellung'; });
  await page.locator('.seg-bar[aria-label="Kennzeichen der Listen"] .seg-btn', { hasText: 'Symbol' }).click();
  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForSelector('.list-tile .tile-icon');
  await page.waitForFunction(() => document.querySelector('.list-tile .tile-icon path')?.getAttribute('d'));
  assert.equal(await tilePath('Einkaufsliste'), mdi.mdiRobotVacuum);
  assert.equal(await tile('Haushalt').locator('.tile-icon').count(), 0);
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('merker.iconCache'))['mdi:robot-vacuum']), 'Symbol nicht auf dem Gerät gemerkt');
  ok('Symbol aus HA (auch nicht eingebautes) statt Punkt, Liste ohne Symbol behält den Punkt');

  // 2b. Einkaufsliste: Wagen rechts auf der Kachel, nicht neben dem Symbol
  await page.evaluate(() => localStorage.setItem('merker.shoppingLists', JSON.stringify(['todo.einkaufsliste'])));
  await page.evaluate(() => { location.hash = '#/einstellungen'; });
  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForSelector('.list-tile .tile-cart');
  const pos = await tile('Einkaufsliste').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cart = el.querySelector('.tile-cart').getBoundingClientRect();
    const sym = el.querySelector('.tile-icon').getBoundingClientRect();
    return { gapToRight: r.right - cart.right, gapToIcon: cart.left - sym.right };
  });
  assert.ok(pos.gapToRight < 30 && pos.gapToIcon > 40, JSON.stringify(pos));
  await page.evaluate(() => localStorage.removeItem('merker.shoppingLists'));
  // Symbol groß links, Name und Anzahl eingerückt rechts daneben
  const layoutA = await tile('Einkaufsliste').evaluate((el) => {
    const sym = el.querySelector('.tile-icon').getBoundingClientRect();
    const name = el.querySelector('.list-tile-name').getBoundingClientRect();
    const count = el.querySelector('.list-tile-count').getBoundingClientRect();
    return { symW: sym.width, nameLeft: name.left - sym.right, countLeft: count.left - sym.right, nameH: name.height, countH: count.height, badge: el.querySelector('.tile-overdue')?.textContent ?? null, badgeGap: el.getBoundingClientRect().right - el.querySelector('.tile-overdue').getBoundingClientRect().right };
  });
  assert.ok(layoutA.symW >= 18 && layoutA.symW <= 26 && layoutA.nameLeft > 4 && layoutA.countLeft > 4, JSON.stringify(layoutA));
  assert.ok(layoutA.nameH < 28 && layoutA.countH < 24, `Name oder Anzahl zweizeilig: ${JSON.stringify(layoutA)}`);
  assert.equal(layoutA.badge, '1', 'Überfälliges als roter Zähler');
  assert.ok(layoutA.badgeGap >= 6 && layoutA.badgeGap <= 16, `Zähler nicht rechtsbündig: ${JSON.stringify(layoutA)}`);
  ok('Einkaufsliste: Wagen rechts, Symbol links, Name und Anzahl einzeilig eingerückt, Überfälliges als Zähler rechtsbündig');

  // 3. Einstellungen der Liste: Symbol wählen schreibt in HA
  await page.evaluate(() => { location.hash = '#/einstellungen/todo.haushalt'; });
  await page.locator('.icon-pick').click();
  await page.waitForSelector('.icon-grid');
  assert.ok((await page.locator('.icon-grid .icon-choice').count()) >= 40);
  await page.locator('.icon-choice[aria-label="cart"]').click();
  await page.waitForFunction(() => !document.querySelector('.sheet-root') && !history.state?.picker);
  await page.waitForFunction(async () => (await (await fetch('/__mock/calls')).json()).some((c) => c.domain === 'entity_registry' && c.data.icon === 'mdi:cart'));
  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForFunction(() => [...document.querySelectorAll('.list-tile')].some((t) => t.textContent.includes('Haushalt') && t.querySelector('.tile-icon')));
  assert.equal(await tilePath('Haushalt'), mdi.mdiCart);
  ok('Symbol in Merker gewählt: in HA gespeichert, Kachel zeigt es');

  // 4. Listenauswahl (Neue Aufgabe) zeigt die Symbole
  await page.locator('#fab').click();
  await page.locator('.band-pick').click();
  await page.waitForSelector('.pick-row');
  assert.ok((await page.locator('.pick-row .pick-icon').count()) >= 2);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelectorAll('.sheet-root').length === 1);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet-root', { state: 'detached' });
  ok('Listenauswahl mit Symbolen');

  // 5. Standard: Symbol entfernt, wieder Punkt
  await page.evaluate(() => { location.hash = '#/einstellungen/todo.haushalt'; });
  await page.locator('.icon-pick').click();
  await page.locator('.icon-choice-default').click();
  await page.waitForFunction(() => !document.querySelector('.sheet-root') && !history.state?.picker);
  await page.waitForFunction(async () => (await (await fetch('/__mock/calls')).json()).some((c) => c.domain === 'entity_registry' && c.data.icon === null));
  await page.evaluate(() => { location.hash = '#/'; });
  await page.waitForFunction(() => [...document.querySelectorAll('.list-tile')].some((t) => t.textContent.includes('Haushalt') && !t.querySelector('.tile-icon')));
  ok('Standard: Symbol entfernt, Punkt wieder da');

  // 6. Ohne Administrator-Rechte: Meldung, nichts geändert
  await post('/__mock/not-admin');
  await page.evaluate(() => { location.hash = '#/einstellungen/todo.haushalt'; });
  await page.locator('.icon-pick').click();
  await page.locator('.icon-choice[aria-label="home"]').click();
  await page.waitForFunction(() => /Administrator/.test(document.querySelector('#snackbar').textContent));
  assert.ok(!(await getJson('/__mock/calls')).some((c) => c.domain === 'entity_registry' && c.data.icon === 'mdi:home'));
  ok('Ohne Administrator-Rechte: Meldung, Symbol bleibt');

  assert.deepEqual(errors, []);
  await browser.close();
})().catch((e) => {
  console.log('FEHLER', e);
  process.exit(1);
});
