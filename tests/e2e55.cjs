// Neue Liste: Farbe, Symbol und Einkaufsliste gleich beim Anlegen wählen. Symbol-Zeile in den Einstellungen bündig.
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
    await page.evaluate(() => { location.hash = '#/einstellungen/darstellung'; });
    await page.locator('.seg-bar[aria-label="Kennzeichen der Listen"] .seg-btn', { hasText: 'Symbol' }).click();
    await page.evaluate(() => { location.hash = '#/'; });
    await page.waitForSelector('.list-tile-new');

    // 1. Dialog: Farbe, Symbol, Einkaufsliste
    await page.locator('.list-tile-new').click();
    await page.waitForSelector('.newlist-sheet .newlist-icons');
    assert.ok(await page.locator('.newlist-colors .swatch').count() >= 6, 'Farben');
    assert.ok(await page.locator('.newlist-icons .icon-choice').count() > 40, 'Symbole');
    assert.equal(await page.locator('.newlist-icons .icon-choice[aria-pressed="true"] .pick-dot').count(), 1, 'Standard: Punkt');
    const used = await page.evaluate(() => [...document.querySelectorAll('.list-tile:not(.list-tile-new)')].map((e) => getComputedStyle(e).getPropertyValue('--lh').trim()));
    const first = await page.locator('.newlist-colors .swatch').first().evaluate((e) => getComputedStyle(e).getPropertyValue('--lh').trim());
    assert.ok(!used.includes(first), `vorgewählt ist eine freie Farbe: ${first} ${used}`);
    ok('Dialog zeigt Farbe (freie vorgewählt), Symbol und Einkaufsliste');

    // Anlegen oben rechts im Kopf, bleibt auch bei wenig Platz (offene Tastatur) sichtbar
    await page.setViewportSize({ width: 412, height: 420 });
    await page.locator('.newlist-sheet').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await page.waitForFunction(() => document.querySelector('.newlist-sheet').getAnimations().length === 0);
    const pos = await page.evaluate(() => {
      const btn = document.querySelector('.newlist-sheet button[type="submit"]');
      const r = btn.getBoundingClientRect();
      return { inBand: Boolean(btn.closest('.sheet-band')), top: r.top, bottom: r.bottom, right: innerWidth - r.right, vh: innerHeight };
    });
    assert.ok(pos.inBand && pos.top >= 0 && pos.bottom <= pos.vh && pos.right < 40, `Anlegen nicht oben rechts sichtbar: ${JSON.stringify(pos)}`);
    await page.setViewportSize({ width: 412, height: 860 });
    ok('Anlegen oben rechts, auch nach Scrollen bei wenig Platz sichtbar');

    await page.fill('.newlist-sheet .field-input', 'Garten');
    // Beim Tippen Farbe, Symbol und Schalter wählen: Fokus (Tastatur) bleibt im Namen
    const nameFocused = () => page.evaluate(() => document.activeElement?.classList.contains('field-input'));
    for (const sel of ['.newlist-colors .swatch >> nth=1', '.newlist-icons .icon-choice >> nth=2', '.newlist-switch']) {
      await page.locator('.newlist-sheet .field-input').focus();
      await page.locator(sel).click();
      await until(nameFocused, 2000).catch(() => { throw new Error(`Tastatur würde sich schließen: ${sel}`); });
    }
    await page.locator('.newlist-switch').click();
    assert.ok(!(await page.locator('.newlist-switch input').isChecked()), 'Schalter wieder aus');
    ok('Farbe, Symbol und Schalter lassen die Tastatur offen');
    const swatch = page.locator('.newlist-colors .swatch').nth(3);
    const hue = Number(await swatch.evaluate((e) => getComputedStyle(e).getPropertyValue('--lh').trim()));
    await swatch.click();
    const sheetHue = await page.locator('.newlist-sheet').evaluate((e) => e.style.getPropertyValue('--lh'));
    assert.equal(Number(sheetHue), hue, 'Dialog übernimmt die Farbe');
    await page.locator('.newlist-icons .icon-choice[title="flower"]').click();
    await page.locator('.newlist-switch').click();
    assert.ok(await page.locator('.newlist-switch input').isChecked());
    await page.locator('.newlist-sheet button[type="submit"]').click();
    await page.waitForURL(/#\/liste\/todo\.garten$/);
    ok('Liste angelegt und geöffnet');

    const saved = await page.evaluate(() => ({ hues: JSON.parse(localStorage.getItem('merker.listHues')), shop: JSON.parse(localStorage.getItem('merker.shoppingLists')) }));
    assert.equal(saved.hues['todo.garten'], hue, 'Farbe gespeichert');
    assert.ok(saved.shop.includes('todo.garten'), 'als Einkaufsliste markiert');
    const calls = await until(async () => {
      const all = await (await fetch(`${BASE}/__mock/calls`)).json();
      return all.find((c) => c.service === 'update' && c.data.entity_id === 'todo.garten') ?? null;
    });
    assert.equal(calls.data.icon, 'mdi:flower', 'Symbol in HA');
    await page.waitForFunction(() => document.querySelector('#fab').hidden && !document.querySelector('#btn-view').hidden);
    ok('Farbe, Einkaufsliste und Symbol übernommen');

    // Listenansicht: Symbol in Listenfarbe vor dem Namen oben
    await page.waitForFunction(() => document.querySelector('#view-title .title-icon path')?.getAttribute('d'));
    const head = await page.evaluate(() => {
      const el = document.querySelector('#view-title .title-icon');
      return { hue: Number(getComputedStyle(el).getPropertyValue('--lh').trim()), first: el === document.querySelector('#view-title').firstChild, text: document.querySelector('#view-title').textContent };
    });
    assert.deepEqual(head, { hue, first: true, text: 'Garten' });
    ok('Listenansicht: farbiges Symbol vor dem Namen');

    // 2. Kachel auf der Startseite
    await page.evaluate(() => { location.hash = '#/'; });
    const tile = page.locator('.list-tile', { hasText: 'Garten' });
    await tile.locator('.tile-icon').waitFor();
    assert.equal(Number(await tile.evaluate((e) => getComputedStyle(e).getPropertyValue('--lh').trim())), hue);
    ok('Kachel mit Symbol und gewählter Farbe');

    // 3. Ohne Administrator: Liste entsteht, Meldung zum Symbol
    await fetch(`${BASE}/__mock/not-admin`, { method: 'POST' });
    await page.locator('.list-tile-new').click();
    await page.waitForSelector('.newlist-sheet .newlist-icons');
    await page.fill('.newlist-sheet .field-input', 'Keller');
    await page.locator('.newlist-icons .icon-choice[title="flower"]').click();
    await page.locator('.newlist-sheet button[type="submit"]').click();
    await page.waitForURL(/#\/liste\/todo\.keller$/);
    await page.waitForFunction(() => /Symbol nicht gespeichert/.test(document.querySelector('.snackbar')?.textContent ?? ''));
    ok('Ohne Administrator-Rechte: Liste da, Hinweis zum Symbol');

    // 4. Einstellungen der Liste: Symbol-Zeile bündig mit dem Titel, Pfeil rechts
    await page.evaluate(() => { location.hash = '#/einstellungen/todo.haushalt'; });
    await page.waitForSelector('.icon-pick');
    const m = await page.evaluate(() => {
      const row = document.querySelector('.icon-pick');
      const card = row.closest('.settings-group');
      const range = document.createRange();
      range.selectNodeContents(card.querySelector('.static-title'));
      const first = row.querySelector('.icon-current').firstElementChild.getBoundingClientRect();
      const chevron = row.querySelector('.set-chevron').getBoundingClientRect();
      const c = card.getBoundingClientRect();
      return { first: first.left, title: range.getBoundingClientRect().left, chevronGap: c.right - chevron.right };
    });
    assert.ok(Math.abs(m.first - m.title) <= 2, `Symbol bündig mit Titel: ${JSON.stringify(m)}`);
    assert.ok(m.chevronGap <= 24, `Pfeil rechts: ${JSON.stringify(m)}`);
    ok('Einstellungen: Symbol-Zeile bündig, Pfeil rechts');

    assert.deepEqual(errors, []);
    console.log('\nE2E55 BESTANDEN');
  } catch (err) {
    console.log('FEHLER', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
