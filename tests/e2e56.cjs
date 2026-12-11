// Einheitliche Dialoge: Artikel-Menü im Einkauf mit Kopf wie "Neue Aufgabe" (Speichern oben rechts, Tastatur bleibt),
// rote Rückfrage beim Abmelden, Hinweise und Farben in "Darstellung" bündig.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const ok = (name) => console.log('OK  ', name);
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > end) throw new Error('Zeit abgelaufen');
    await new Promise((r) => setTimeout(r, 50));
  }
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ locale: 'de-DE', viewport: { width: 412, height: 860 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(APP);
    await page.waitForSelector('.list-tile');
    await page.evaluate(() => localStorage.setItem('merker.shoppingLists', JSON.stringify(['todo.einkaufsliste'])));
    await page.evaluate(() => { location.hash = '#/liste/todo.einkaufsliste'; });
    await page.locator('.shop-name', { hasText: 'Milch' }).waitFor();

    // 1. Artikel-Menü: Kopf in Listenfarbe, Speichern oben rechts, auch bei wenig Platz sichtbar
    await page.locator('.shop-name', { hasText: 'Milch' }).dispatchEvent('contextmenu');
    await page.waitForSelector('.sheet .shop-note');
    await page.waitForFunction(() => document.querySelector('.sheet').getAnimations().length === 0);
    const head = await page.evaluate(() => {
      const band = document.querySelector('.sheet .sheet-band');
      const save = band?.querySelector('.btn-primary');
      return { band: Boolean(band), name: band?.querySelector('.sheet-band-name')?.textContent, save: save?.textContent, right: save ? innerWidth - save.getBoundingClientRect().right : null, hue: band?.style.getPropertyValue('--lh') };
    });
    assert.equal(head.band, true, 'Kopf fehlt');
    assert.equal(head.name, 'Milch');
    assert.equal(head.save, 'Speichern');
    assert.ok(head.right < 40 && head.hue !== '', JSON.stringify(head));
    assert.equal(await page.locator('.shop-menu-actions .btn-primary').count(), 0, 'Speichern nicht doppelt unten');
    ok('Artikel-Menü: Kopf in Listenfarbe, Speichern oben rechts');

    // 2. Beim Tippen der Notiz eine Menge antippen: Tastatur bleibt im Feld
    await page.locator('.sheet .shop-note').fill('Fettarm');
    await page.locator('.sheet .shop-note').focus();
    await page.locator('.sheet .shop-qty .pick-chip', { hasText: '2×' }).click();
    await until(() => page.evaluate(() => document.activeElement?.classList.contains('shop-note')), 2000).catch(() => { throw new Error('Tastatur würde sich schließen'); });
    assert.match(await page.locator('.sheet .shop-note').inputValue(), /2×/);
    ok('Menge antippen lässt die Tastatur offen');

    await page.locator('.sheet-band .btn-primary').click();
    await until(async () => {
      const items = await (await fetch(`${BASE}/__mock/items?entity=todo.einkaufsliste`)).json();
      return (items.find((i) => i.summary === 'Milch')?.description ?? '').includes('2×');
    });
    ok('Speichern oben übernimmt die Notiz');

    // 3. Abmelden: Rückfrage mit rotem Knopf
    await page.evaluate(() => { location.hash = '#/einstellungen'; });
    await page.locator('.menu-row.is-danger').click();
    const danger = page.locator('.pick-row.pick-danger');
    await danger.waitFor();
    const colors = await danger.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, err: getComputedStyle(document.documentElement).getPropertyValue('--error-container').trim() }));
    assert.ok(colors.err, 'Farbe fehlt');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.pick-row.pick-danger'));
    ok('Abmelden: rote Rückfrage, Abbrechen mit Zurück');

    // 4. Darstellung: Hinweise und Akzentfarben bündig mit dem Inhalt der Karte
    await page.evaluate(() => { location.hash = '#/einstellungen/darstellung'; });
    await page.waitForSelector('.seg-bar');
    const lefts = await page.evaluate(() => {
      const left = (el) => Math.round(el.getBoundingClientRect().left);
      const range = document.createRange();
      const firstSwatch = document.querySelector('.accent-choices .swatch, .color-choices .swatch');
      const notes = [...document.querySelectorAll('.menu-body > .hue-note')].map((n) => { range.selectNodeContents(n); return Math.round(range.getBoundingClientRect().left); });
      return { field: left(document.querySelector('.app-name-field input')), seg: left(document.querySelector('.seg-bar')), swatch: left(firstSwatch), notes };
    });
    assert.ok(lefts.notes.length >= 2, JSON.stringify(lefts));
    for (const n of [...lefts.notes, lefts.swatch, lefts.seg]) assert.ok(Math.abs(n - lefts.field) <= 2, `nicht bündig: ${JSON.stringify(lefts)}`);
    ok('Darstellung: Hinweise und Farben bündig');

    assert.deepEqual(errors, []);
    console.log('\nE2E56 BESTANDEN');
  } catch (err) {
    console.log('FEHLER', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
