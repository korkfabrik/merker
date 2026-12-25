// Sicherheit: Präparierte Links beim Login und Content-Security-Policy.
// Ein zweiter Server auf Port 8124 spielt den Angreifer. Er darf nie gefragt werden.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const BASE = 'http://localhost:8123';
const EVIL = 'http://localhost:8124';
const APP = `${BASE}/local/merker/index.html`;
const ok = (n) => console.log('OK  ', n);
const callback = (state) => `${APP}?auth_callback=1&code=abc&state=${encodeURIComponent(state)}`;
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64');

(async () => {
  const hits = [];
  const evil = http.createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    req.resume();
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ access_token: 'fremd', refresh_token: 'fremd', expires_in: 1800 }));
  });
  await new Promise((resolve) => evil.listen(8124, resolve));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    const tokens = () => page.evaluate(() => JSON.parse(localStorage.getItem('merker.tokens')));
    const logins = [];
    page.on('request', (r) => { if (r.url().includes('/auth/authorize')) logins.push(r.url()); });
    await page.goto(APP);
    await page.waitForSelector('.list-tile');
    assert.equal((await tokens()).hassUrl, BASE);
    logins.length = 0;

    // 1. Der Link nennt einen fremden Server
    await page.goto(callback(encode({ hassUrl: EVIL, clientId: `${BASE}/` })));
    await page.waitForSelector('.list-tile');
    assert.deepEqual(hits, [], 'der fremde Server wurde gefragt');
    assert.equal((await tokens()).hassUrl, BASE);
    assert.equal((await tokens()).access_token, 'tok');
    assert.ok(!page.url().includes('auth_callback'));
    ok('Link mit fremdem Server ändert die Anmeldung nicht');

    // 2. Unlesbarer Link: Die App startet trotzdem, man bleibt angemeldet
    for (const state of ['%%%', Buffer.from('kein json').toString('base64')]) {
      await page.goto(callback(state));
      await page.waitForSelector('.list-tile');
      assert.equal((await tokens()).access_token, 'tok');
    }
    ok('Unlesbarer Link stört den Start nicht');

    // 3. Richtiger Server, aber ein ungültiger Code: kein Abmelden
    await page.route('**/auth/token', (route) => route.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"invalid_request"}' }), { times: 1 });
    await page.goto(callback(encode({ hassUrl: BASE, clientId: `${BASE}/` })));
    await page.waitForSelector('.list-tile');
    assert.equal((await tokens()).access_token, 'tok');
    assert.deepEqual(logins, [], 'kein neuer Login nötig');
    ok('Ungültiger Code meldet nicht ab');

    // 4. Ohne gespeicherte Anmeldung führt der fremde Link zum normalen Login
    await page.evaluate(() => localStorage.removeItem('merker.tokens'));
    await page.goto(callback(encode({ hassUrl: EVIL, clientId: `${BASE}/` })));
    await page.waitForFunction(() => document.querySelector('.list-tile') && !location.search.includes('auth_callback'));
    assert.equal(logins.length, 1);
    assert.ok(logins[0].startsWith(BASE));
    assert.equal((await tokens()).hassUrl, BASE);
    assert.deepEqual(hits, []);
    ok('Ohne Anmeldung geht es zum eigenen Login');

    // 5. Content-Security-Policy: keine eingeschleusten Skripte, keine Verbindung nach außen
    const blocked = await page.evaluate(async (url) => {
      const script = document.createElement('script');
      script.textContent = 'window.__eingeschleust = true';
      document.body.append(script);
      const reached = await fetch(url).then(() => true, () => false);
      return { inline: window.__eingeschleust === true, reached };
    }, `${EVIL}/daten`);
    assert.deepEqual(blocked, { inline: false, reached: false });
    assert.deepEqual(hits, []);
    ok('Content-Security-Policy sperrt fremde Skripte und Server');
  } catch (err) {
    console.log('FEHLER', err.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
    evil.close();
  }
})();
