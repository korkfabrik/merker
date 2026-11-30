// Als installierte App kein Zoom (iPad und Android): Viewport mit maximum-scale=1, Zwei-Finger-Geste und Doppeltipp-Zoom aus.
// Im normalen Browser bleibt Zoomen möglich. Der App-Modus wird über display-mode: standalone nachgestellt.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const APP = 'http://localhost:8123/local/merker/index.html';
const ok = (name) => console.log('OK  ', name);

async function state(browser, standalone) {
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 820, height: 1180 } });
  if (standalone) {
    await context.addInitScript(() => {
      const original = window.matchMedia.bind(window);
      window.matchMedia = (query) =>
        /display-mode:\s*standalone/.test(query)
          ? { matches: true, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }
          : original(query);
    });
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP);
  await page.waitForSelector('.list-tile');
  const result = await page.evaluate(() => {
    const gesture = new Event('gesturestart', { cancelable: true, bubbles: true });
    document.body.dispatchEvent(gesture);
    return {
      noZoom: document.documentElement.classList.contains('no-zoom'),
      viewport: document.querySelector('meta[name=viewport]').getAttribute('content'),
      gestureBlocked: gesture.defaultPrevented,
      touchAction: getComputedStyle(document.documentElement).touchAction,
    };
  });
  await context.close();
  assert.deepEqual(errors, []);
  return result;
}

(async () => {
  const browser = await chromium.launch();

  const app = await state(browser, true);
  assert.ok(app.noZoom);
  assert.match(app.viewport, /maximum-scale=1/);
  assert.match(app.viewport, /user-scalable=no/);
  assert.equal(app.gestureBlocked, true, 'Zwei-Finger-Geste nicht abgefangen');
  assert.equal(app.touchAction, 'manipulation');
  ok('Installierte App: kein Zoom (Viewport, Zwei-Finger-Geste, Doppeltipp)');

  const web = await state(browser, false);
  assert.ok(!web.noZoom);
  assert.doesNotMatch(web.viewport, /maximum-scale|user-scalable/);
  assert.equal(web.gestureBlocked, false);
  ok('Im Browser bleibt Zoomen möglich');

  await browser.close();
})().catch((e) => {
  console.log('FEHLER', e);
  process.exit(1);
});
