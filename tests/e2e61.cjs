// Links, E-Mail-Adressen und Telefonnummern in der Beschreibung sind in der Liste antippbar.
// Der Tipp auf den Link öffnet nur den Link, ein Tipp daneben weiter die Aufgabe.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const ok = (n) => console.log('OK  ', n);

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    const desc = 'Siehe https://www.example.org/rezepte/123/lasagne.html oder 0171 2345678\nZweite Zeile';
    await fetch(`${BASE}/__mock/add-item?entity=todo.haushalt&summary=${encodeURIComponent('Rezept testen')}&desc=${encodeURIComponent(desc)}`, { method: 'POST' });
    await page.goto(APP);
    await page.waitForSelector('.list-tile');
    await page.evaluate(() => { location.hash = '#/liste/todo.haushalt'; });
    const row = page.locator('li.swipe', { hasText: 'Rezept testen' });
    await row.waitFor();

    // 1. Links in der Vorschau
    const links = row.locator('.item-desc-text a.desc-link');
    assert.equal(await links.count(), 2);
    assert.equal(await links.nth(0).getAttribute('href'), 'https://www.example.org/rezepte/123/lasagne.html');
    assert.equal(await links.nth(0).getAttribute('target'), '_blank');
    assert.equal(await links.nth(0).innerText(), 'example.org/rezepte/123/lasag…');
    assert.equal(await links.nth(1).getAttribute('href'), 'tel:01712345678');
    assert.match(await row.locator('.item-desc-text').innerText(), /^Siehe example\.org.* oder 0171 2345678 …$/);
    ok('Link und Telefonnummer in der Beschreibung sind Links');

    // 2. Tipp auf den Link öffnet ihn in einem neuen Tab, die Aufgabe bleibt zu
    await context.route('https://www.example.org/**', (route) => route.fulfill({ status: 200, body: 'ok' }));
    const [popup] = await Promise.all([context.waitForEvent('page'), links.nth(0).click()]);
    assert.match(popup.url(), /example\.org\/rezepte\/123\/lasagne\.html/);
    await popup.close();
    await page.waitForTimeout(300);
    assert.match(page.url(), /#\/liste\/todo\.haushalt$/, 'Tipp auf den Link hat die Aufgabe geöffnet');
    assert.equal(await page.locator('#sheet-title').count(), 0);
    ok('Tipp auf den Link öffnet nur den Link');

    // 3. Tipp auf den Titel öffnet weiter die Aufgabe
    await row.locator('.item-title').click();
    await page.waitForSelector('#sheet-title');
    ok('Tipp daneben öffnet die Aufgabe');

    assert.deepEqual(errors, []);
  } catch (err) {
    console.error('FEHLER', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
