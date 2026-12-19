// Sichern: Einstellungen als Datei und in der Liste "Merker config" in Home Assistant.
// Die Liste bleibt in Merker unsichtbar. Ein anderes Gerät fragt beim Start, ob es eine neuere Sicherung übernehmen soll.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const BASE = 'http://localhost:8123';
const APP = `${BASE}/local/merker/index.html`;
const ok = (n) => console.log('OK  ', n);

const MINE = {
  'merker.listHues': JSON.stringify({ 'todo.einkaufsliste': 100 }),
  'merker.shoppingLists': JSON.stringify(['todo.einkaufsliste']),
  'merker.listSort': JSON.stringify({ 'todo.einkaufsliste': 'alpha' }),
  'merker.theme': 'dark',
  'merker.recents': JSON.stringify(['todo.einkaufsliste']),
};
const readMine = (page) => page.evaluate((keys) => Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])), Object.keys(MINE));

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merker-backup-'));
  try {
    await page.goto(APP);
    await page.waitForSelector('.list-tile');
    await page.evaluate((values) => { for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value); }, MINE);
    await page.evaluate(() => { location.hash = '#/einstellungen'; });
    await page.locator('.menu-row', { hasText: 'Sichern' }).click();
    await page.waitForURL(/#\/einstellungen\/sichern$/);
    assert.equal(await page.locator('#view-title').innerText(), 'Sichern');
    ok('Eigene Seite "Sichern" in den Einstellungen');

    // 1. Datei speichern
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.menu-row', { hasText: 'Datei speichern' }).click()]);
    assert.match(download.suggestedFilename(), /^merker-einstellungen-\d{4}-\d{2}-\d{2}\.json$/);
    const file = path.join(dir, download.suggestedFilename());
    await download.saveAs(file);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(data.app, 'merker');
    for (const [key, value] of Object.entries(MINE)) assert.equal(data.settings[key], value, key);
    assert.ok(!('merker.tokens' in data.settings), 'Anmeldung darf nicht in die Datei');
    assert.ok(!('merker.snapshot' in data.settings), 'Gespeicherter Stand gehört nicht in die Sicherung');
    ok('Datei enthält alle Einstellungen des Geräts, ohne Anmeldung');

    // 2. Fremde Datei wird abgelehnt
    const bad = path.join(dir, 'kaputt.json');
    fs.writeFileSync(bad, '{"hallo": 1}');
    let chooser = page.waitForEvent('filechooser');
    await page.locator('.menu-row', { hasText: 'Datei laden' }).click();
    await (await chooser).setFiles(bad);
    await page.waitForSelector('.snackbar:not([hidden]):has-text("Keine Merker-Sicherung")');
    ok('Fremde Datei wird abgelehnt');

    // 3. Datei laden ersetzt die Einstellungen, Anmeldung bleibt
    await page.evaluate((keys) => { for (const key of keys) localStorage.removeItem(key); localStorage.setItem('merker.compact', 'true'); }, Object.keys(MINE));
    chooser = page.waitForEvent('filechooser');
    await page.locator('.menu-row', { hasText: 'Datei laden' }).click();
    await (await chooser).setFiles(file);
    const apply = page.locator('.pick-row', { hasText: 'Laden und neu starten' });
    await apply.waitFor();
    assert.match(await apply.innerText(), /Sicherung vom \d{2}\.\d{2}\.\d{4}/);
    await Promise.all([page.waitForEvent('load'), apply.click()]);
    await page.waitForSelector('.menu-row');
    assert.deepEqual(await readMine(page), MINE);
    assert.equal(await page.evaluate(() => localStorage.getItem('merker.compact')), null, 'nicht Gesichertes geht auf die Vorgabe zurück');
    assert.ok(await page.evaluate(() => Boolean(localStorage.getItem('merker.tokens'))), 'Anmeldung bleibt');
    ok('Datei laden stellt die Einstellungen wieder her');

    // 4. Liste "Merker config" anlegen: sichert gleich, bleibt in Merker unsichtbar
    await page.locator('.menu-row', { hasText: 'Merker config' }).click();
    await page.waitForSelector('.menu-row:has-text("Jetzt sichern")', { timeout: 15000 });
    await page.waitForFunction(() => /Letzte Sicherung: \d{2}\.\d{2}\.\d{4}/.test(document.querySelector('.menu-row .menu-summary')?.textContent ?? ''));
    const stored = await (await fetch(`${BASE}/__mock/items?entity=todo.merker_config`)).json();
    assert.equal(stored.length, 1);
    assert.equal(JSON.parse(stored[0].description).settings['merker.theme'], 'dark');
    await page.evaluate(() => { location.hash = '#/'; });
    await page.waitForSelector('.list-tile');
    const tiles = await page.locator('.list-tile').allInnerTexts();
    assert.ok(!tiles.some((text) => /merker config/i.test(text)), JSON.stringify(tiles));
    await page.evaluate(() => { location.hash = '#/einstellungen/listen'; });
    await page.waitForSelector('.home-row');
    assert.ok(!(await page.locator('.home-row').allInnerTexts()).some((text) => /merker config/i.test(text)));
    await page.evaluate(() => { location.hash = '#/suche'; });
    await page.locator('.searchbar input').fill('Einstellungen');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('#content').getByText('Einstellungen vom').count(), 0, 'Sicherung taucht in der Suche auf');
    ok('Liste "Merker config" angelegt, gesichert und in Merker unsichtbar');

    // 5. Neues Gerät: fragt beim Start, Übernehmen stellt alles her
    const other = await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 900 } });
    const fresh = await other.newPage();
    fresh.on('pageerror', (e) => errors.push(e.message));
    await fresh.goto(APP);
    await fresh.waitForSelector('.list-tile');
    const take = fresh.locator('.pick-row:has(.pick-name:text-is("Übernehmen"))');
    await take.waitFor({ timeout: 10000 });
    assert.equal(await fresh.getByText('Gesicherte Einstellungen gefunden').count(), 1);
    await Promise.all([fresh.waitForEvent('load'), take.click()]);
    await fresh.waitForSelector('.list-tile');
    assert.deepEqual(await readMine(fresh), MINE);
    await fresh.waitForTimeout(1500);
    assert.equal(await fresh.locator('.pick-row').count(), 0, 'fragt nach dem Übernehmen nicht noch einmal');
    ok('Neues Gerät fragt beim Start und übernimmt die Sicherung');

    // 6. Wer nicht übernimmt, wird für dieselbe Sicherung nicht noch einmal gefragt. Das sichernde Gerät selbst auch nicht.
    const third = await (await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 900 } })).newPage();
    await third.goto(APP);
    await third.waitForSelector('.list-tile');
    await third.locator('.pick-row', { hasText: 'Nicht übernehmen' }).click();
    await third.reload();
    await third.waitForSelector('.list-tile');
    await third.waitForTimeout(1500);
    assert.equal(await third.locator('.pick-row').count(), 0);
    assert.equal(await third.evaluate(() => localStorage.getItem('merker.theme')), null);
    await page.goto(APP);
    await page.waitForSelector('.list-tile');
    await page.waitForTimeout(1500);
    assert.equal(await page.locator('.pick-row').count(), 0);
    ok('Abgelehnte und eigene Sicherungen fragen nicht erneut');

    // 6b. Start über den Kurzbefehl "Neue Aufgabe": die Abfrage wartet, bis der Dialog zu ist
    const fourth = await (await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 900 } })).newPage();
    fourth.on('pageerror', (e) => errors.push(e.message));
    await fourth.goto(APP);
    await fourth.waitForSelector('.pick-row');
    await fourth.goto(`${APP}?neu=1`);
    await fourth.waitForSelector('#new-title');
    await fourth.fill('#new-title', 'Entwurf');
    await fourth.waitForTimeout(2000);
    assert.equal(await fourth.locator('.pick-row').count(), 0, 'Abfrage fährt in den offenen Dialog');
    await fourth.keyboard.press('Escape');
    await fourth.waitForSelector('.pick-row:has(.pick-name:text-is("Übernehmen"))');
    ok('Abfrage wartet, bis "Neue Aufgabe" geschlossen ist');

    // 7. Anderer HA-Benutzer: sieht die Sicherung nicht, wird beim Start nicht gefragt und sichert getrennt
    const items = await (await fetch(`${BASE}/__mock/items?entity=todo.merker_config`)).json();
    assert.match(items[0].summary, /^Einstellungen von Test, \d{2}\.\d{2}\.\d{4}/);
    assert.equal(JSON.parse(items[0].description).user.id, 'u1');
    await fetch(`${BASE}/__mock/user?id=u2&name=Anna`, { method: 'POST' });
    const anna = await (await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 900 } })).newPage();
    anna.on('pageerror', (e) => errors.push(e.message));
    await anna.goto(APP);
    await anna.waitForSelector('.list-tile');
    await anna.waitForTimeout(1500);
    assert.equal(await anna.locator('.pick-row').count(), 0, 'Anna wird nach der Sicherung von Test gefragt');
    await anna.evaluate(() => { location.hash = '#/einstellungen/sichern'; });
    await anna.waitForFunction(() => document.querySelector('.menu-row .menu-summary')?.textContent === 'Noch keine Sicherung');
    await anna.evaluate(() => localStorage.setItem('merker.theme', 'light'));
    await anna.locator('.menu-row', { hasText: 'Jetzt sichern' }).click();
    await anna.waitForFunction(() => /Letzte Sicherung/.test(document.querySelector('.menu-row .menu-summary')?.textContent ?? ''));
    await anna.locator('.menu-row', { hasText: 'Sicherung laden' }).click();
    await anna.waitForSelector('.pick-row');
    assert.equal(await anna.locator('.pick-row').count(), 1, 'Anna sieht nur ihre eigene Sicherung');
    const both = await (await fetch(`${BASE}/__mock/items?entity=todo.merker_config`)).json();
    assert.deepEqual(both.map((item) => JSON.parse(item.description).user.name).sort(), ['Anna', 'Test']);
    ok('Jeder HA-Benutzer hat seine eigenen Sicherungen');

    // 8. Ohne Verbindung: kein "Liste anlegen" und kein "Noch keine Sicherung", nur der Hinweis
    await context.setOffline(true);
    await page.reload();
    await page.waitForSelector('.list-tile');
    await page.evaluate(() => { location.hash = '#/einstellungen/sichern'; });
    await page.waitForSelector('.menu-row');
    const offlineTitles = await page.locator('.menu-title').allInnerTexts();
    assert.deepEqual(offlineTitles, ['Jetzt sichern', 'Datei speichern', 'Datei laden']);
    assert.equal(await page.locator('.menu-row', { hasText: 'Jetzt sichern' }).locator('.menu-summary').innerText(), 'Nur mit Verbindung');
    await context.setOffline(false);
    ok('Ohne Verbindung nur der Hinweis');

    assert.deepEqual(errors, []);
  } catch (err) {
    console.error('FEHLER', err);
    process.exitCode = 1;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await browser.close();
  }
})();
