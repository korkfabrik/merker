// Start der App: verdrahtet Store, Repository, Router und Ansichten.
import { HAClient } from './ha-client.js';
import { Store } from './store.js';
import { Repository } from './repository.js';
import { Router, parentPath, listPath, searchPath, listSettingsPath } from './router.js';
import { touchRecentList } from './settings.js';
import { ItemSheet } from './sheet.js';
import { createToast } from './toast.js';
import { h, icon } from './ui.js';
import { renderLists } from './views/lists.js';
import { renderList } from './views/list.js';
import { renderSettings, renderListSettings, renderSettingsPage, settingsPageTitle, applyBackup } from './views/settings.js';
import { configBackups, getConfigSeen, setConfigSeen, backupDate } from './backup.js';
import { openPicker } from './picker.js';
import { renderWeek, resetWeek, weekTitle } from './views/week.js';
import { SearchBar, renderSearch } from './views/search.js';
import { openNewTask } from './newtask.js';
import { applyAccent } from './accent.js';
import { parseLaunch } from './launch.js';
import { listAsText, shareOrCopy } from './share.js';
import { loadSnapshot, saveSnapshot, formatStamp } from './snapshot.js';
import { APP_VERSION } from './version.js';
import { t, lang, translateStatic } from './i18n.js';
import { applyTheme } from './theme.js';
import { applyCompact, getAppName } from './settings.js';
import { watchForUpdates } from './update.js';
import { isShoppingList, hueStyle } from './settings.js';
import { shownIcon, iconElement } from './listicons.js';
import { renderSidebar, isWide, wideQuery } from './sidebar.js';
import { renderBoard } from './views/board.js';
import { ShoppingBar, renderShopping, addShoppingItem, keepAwake } from './views/shopping.js';

applyTheme();
applyCompact();
translateStatic();

// Start über "Teilen an Merker" oder den Kurzbefehl: Parameter lesen, aus der Adresse entfernen, später den Dialog öffnen.
const launch = parseLaunch(location.search);
if (launch) {
  const rest = new URLSearchParams(location.search);
  for (const key of ['neu', 'einkauf', 'title', 'text', 'url']) rest.delete(key);
  const query = rest.toString();
  history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
}
const store = new Store();
const ha = new HAClient();
const repo = new Repository(ha, store);
const router = new Router(() => render());

const $ = (selector) => document.querySelector(selector);
const content = $('#content');
const banner = $('#banner');
const backButton = $('#btn-back');
const settingsButton = $('#btn-settings');
const searchButton = $('#btn-search');
const weekButton = $('#btn-week');
const sortButton = $('#btn-sort');
const shareButton = $('#btn-share');
const viewButton = $('#btn-view');
const fab = $('#fab');
let currentListId = null;
fab.append(icon('plus', 28));
const newTask = () => openNewTask({ state: store.get(), store, repo, toast, listId: currentListId });
fab.addEventListener('click', newTask);
// Große Displays: deutlicher Knopf in der Kopfzeile statt des schwebenden Plus
const newButton = $('#btn-new');
newButton.append(icon('plus', 20), document.createTextNode(t('fab.newTask')));
newButton.addEventListener('click', newTask);
searchButton.append(icon('search', 24));
weekButton.append(icon('calendar', 24));
sortButton.append(icon('sort', 24));
shareButton.append(icon('share', 24));
const sidebar = $('#sidebar');
wideQuery.addEventListener('change', () => render());
const title = $('#view-title');
const topSlot = $('#top-slot');
const bottomSlot = $('#bottom-slot');

const toast = createToast($('#snackbar'));

const sheet = new ItemSheet({ router, repo, toast, store });
const searchBar = new SearchBar({ topSlot, onInput: () => render() });
// Einkaufsliste: Kacheln. Pro Liste lässt sich für diese Sitzung auf die normale Listenansicht umschalten.
const classicView = new Set();
let shopList = null;
// Das Feld wird sofort geleert, damit man gleich den nächsten Artikel tippen kann. Leeren erst nach der Antwort von HA
// hätte bei langsamem Netz das schon weiter Getippte gelöscht. Schlägt das Anlegen fehl, kommt der Text zurück.
const shopAdd = async (text) => {
  if (!shopList) return;
  shoppingBar.clear();
  if (!(await addShoppingItem({ store, repo, toast }, shopList, text))) shoppingBar.restore(text);
};
const shoppingBar = new ShoppingBar({ topSlot, onInput: () => render(), onSubmit: shopAdd });

// Höhe der unteren Leiste, damit die Snackbar darüber sitzt.
new ResizeObserver(() => document.documentElement.style.setProperty('--bottom-ui', `${bottomSlot.offsetHeight}px`)).observe(bottomSlot);

const scrollPositions = new Map();
const doneOpen = { value: false };
const sortMode = { value: false };
const dueExpanded = { value: false };
let lastBase = null; // zuletzt gezeigte Ansicht, die kein Bearbeiten-Dialog ist
let lastKey = null;
let lastListId = null;

function titleFor(route, state) {
  if (route.name === 'list') return state.lists.find((list) => list.id === route.id)?.name ?? t('title.list');
  if (route.name === 'settings') return t('title.settings');
  if (route.name === 'settingsPage') return settingsPageTitle(route.page);
  if (route.name === 'listSettings') return (state.allLists ?? state.lists).find((list) => list.id === route.id)?.name ?? t('title.list');
  if (route.name === 'search' && route.id) return state.lists.find((list) => list.id === route.id)?.name ?? t('title.search');
  if (route.name === 'search') return t('title.search');
  if (route.name === 'week') return weekTitle();
  if (route.name === 'board') return t('side.board');
  return isWide() ? t('side.start') : getAppName(); // große Displays: der App-Name steht schon in der Seitenleiste
}

function bannerFor(state) {
  const stand = state.syncedAt && state.lists.length ? ` ${t('banner.stand', { time: formatStamp(state.syncedAt) })}` : '';
  if (state.error) return { text: state.error, error: true };
  if (state.status === 'connecting') return { text: `${t('banner.connecting')}${state.queued ? ` ${t('banner.queued', { n: state.queued })}` : ''}${stand}` };
  const waiting = state.queued ? ` ${t('banner.queued', { n: state.queued })}` : '';
  if (state.status === 'offline') return { text: `${t('banner.offline')}${waiting}${stand}` };
  if (state.queued) return { text: t('banner.sending', { n: state.queued }) };
  return null;
}

function render() {
  try {
    renderNow();
  } catch (err) {
    console.error(err);
    window.__merkerFatal?.(t('error.render', { error: err?.message ?? err }));
  }
}

function renderNow() {
  if (content.querySelector('.lifting')) return; // während des Ziehens nichts neu zeichnen
  const route = router.current;
  const state = store.get();
  // Der Bearbeiten-Dialog liegt über der Liste, darunter bleibt die Liste sichtbar.
  // Kam man von der Startseite, der Suche oder der Woche, bleibt diese darunter sichtbar.
  const keepBase = route.name === 'item' && ['lists', 'search', 'week', 'board'].includes(lastBase?.name);
  const view = route.name !== 'item' ? route : keepBase ? lastBase : { ...route, name: 'list', path: listPath(route.id) };
  lastBase = view;

  if (lastKey !== null && lastKey !== view.path) scrollPositions.set(lastKey, content.scrollTop);
  const sameView = lastKey === view.path;
  lastKey = view.path;
  if (view.name !== 'list' || lastListId !== view.id) {
    doneOpen.value = false;
    sortMode.value = false;
  }
  lastListId = view.name === 'list' ? view.id : null;

  title.onclick = null;
  title.classList.remove('is-tappable');
  title.removeAttribute('role');
  title.removeAttribute('aria-label');
  title.textContent = titleFor(view, state);
  // Listenansicht: Symbol der Liste in Listenfarbe vor dem Namen (bei Einstellung "Symbol")
  const titleList = view.name === 'list' || (view.name === 'search' && view.id) ? state.lists.find((list) => list.id === view.id) : null;
  const titleIcon = shownIcon(titleList);
  if (titleIcon) {
    const mark = iconElement(titleIcon, 'list-icon title-icon');
    mark.setAttribute('style', hueStyle(titleList.id));
    title.prepend(mark);
  }
  document.title = view.name === 'lists' ? getAppName() : `${title.textContent} · ${getAppName()}`;
  const wide = isWide();
  // Große Displays: Start, Woche und Listen stehen in der Seitenleiste, die Aufgabe hat rechts ihr eigenes Schließen.
  backButton.hidden = parentPath(route) === null || (wide && (['list', 'item', 'week', 'board', 'settings'].includes(route.name) || (route.name === 'search' && !route.id)));
  weekButton.hidden = view.name !== 'lists' || wide;
  renderSidebar(sidebar, { state, store, repo, toast, router, route });
  if (view.name === 'lists') resetWeek();
  const viewList = view.name === 'list' ? state.lists.find((list) => list.id === view.id) : null;
  const shopping = Boolean(viewList && isShoppingList(viewList.id) && !classicView.has(viewList.id));
  shopList = shopping ? viewList : null;
  viewButton.hidden = !(viewList && isShoppingList(viewList.id));
  viewButton.replaceChildren(icon(shopping ? 'lists' : 'grid', 24));
  viewButton.setAttribute('aria-label', shopping ? t('header.listView') : t('header.tileView'));
  // Lupe: auf der Startseite Suche in allen Listen, in einer Liste Suche in dieser (nicht in der Einkaufsansicht, die hat ihr Feld)
  searchButton.hidden = !(view.name === 'lists' || (viewList && !shopping));
  sortButton.hidden = !viewList?.features.move || shopping;
  shareButton.hidden = !viewList;
  // Zahnrad: auf der Startseite alle Einstellungen, in einer Liste deren Einstellungen
  settingsButton.hidden = !(view.name === 'lists' || viewList);
  sortButton.classList.toggle('active', sortMode.value && !sortButton.hidden);
  sortButton.setAttribute('aria-pressed', String(sortMode.value));
  currentListId = view.name === 'list' ? view.id : null;
  // In der Einkaufsansicht kommt Neues über das Feld oben, der Plus-Knopf würde nur Kacheln verdecken
  const canAdd = ['lists', 'list'].includes(view.name) && !shopping && store.get().lists.some((list) => list.available && list.features.create);
  fab.hidden = !canAdd || wide;
  newButton.hidden = !canAdd || !wide;
  if (!shopping) shoppingBar.unmount();
  if (view.name === 'search') {
    const scope = view.id ? state.lists.find((list) => list.id === view.id) : null;
    searchBar.mount(scope ? t('search.placeholderList', { list: scope.name }) : t('search.placeholder'));
  }
  else searchBar.unmount();
  if (shopping) shoppingBar.mount(viewList.id);
  keepAwake(shopping);

  const info = bannerFor(state);
  banner.hidden = !info;
  banner.className = info?.error ? 'banner banner-error' : 'banner';
  banner.replaceChildren(
    ...(info
      ? [info.text, ...(info.error ? [h('button', { class: 'btn-inline', type: 'button', onclick: () => location.reload() }, t('banner.retry'))] : [])]
      : []),
  );

  const previousScroll = sameView ? content.scrollTop : (scrollPositions.get(view.path) ?? 0);
  // Fokus in einem Feld der Ansicht (z. B. Hinzufügen in "Nebeneinander") nach dem Neuzeichnen zurückgeben
  const refocus = document.activeElement?.closest?.('#content [data-refocus]')?.dataset.refocus ?? null;
  content.replaceChildren();
  content.dataset.view = view.name;
  const openUid = route.name === 'item' ? route.uid : null;
  const ctx = { rerender: render, state, store, route: view, router, repo, toast, doneOpen, sortMode, dueExpanded, scroller: content, shopAdd, wide, refocus, openUid };
  if (view.name === 'list') {
    touchRecentList(view.id);
    if (shopping) renderShopping(content, ctx, viewList, shoppingBar.query);
    else renderList(content, ctx);
  } else if (view.name === 'week') {
    renderWeek(content, ctx);
  } else if (view.name === 'board') {
    renderBoard(content, ctx);
  } else if (view.name === 'search') {
    renderSearch(content, ctx, searchBar.query);
  } else if (view.name === 'settings') {
    renderSettings(content, ctx);
  } else if (view.name === 'settingsPage') {
    renderSettingsPage(content, ctx);
  } else if (view.name === 'listSettings') {
    renderListSettings(content, ctx);
  } else {
    renderLists(content, ctx);
  }
  content.scrollTop = previousScroll;

  sheet.sync(route, state, view.name);
}

// Oben nach unten ziehen öffnet die Suche: auf der Startseite über alle Listen, in einer Liste nur in dieser.
const pullHint = $('#pull-hint');
const PULL_LIMIT = 90;
const PULL_TRIGGER = 40;
let pullStart = null;
let pullDistance = 0;
const setPull = (distance) => {
  pullDistance = distance;
  pullHint.style.height = `${distance}px`;
  pullHint.style.opacity = String(Math.min(1, distance / PULL_TRIGGER));
  pullHint.classList.toggle('ready', distance >= PULL_TRIGGER);
  pullHint.dataset.text = distance >= PULL_TRIGGER ? t('search.release') : t('search.pull');
};
// In einer Liste nur in der normalen Ansicht: nicht beim Sortieren, nicht in der Einkaufsansicht
const canPullHere = () => router.current.name === 'lists' || (router.current.name === 'list' && !searchButton.hidden && !sortMode.value);
content.addEventListener(
  'touchstart',
  (event) => {
    const canPull = canPullHere() && content.scrollTop <= 0 && event.touches.length === 1;
    pullStart = canPull ? event.touches[0].clientY : null;
  },
  { passive: true },
);
content.addEventListener(
  'touchmove',
  (event) => {
    if (pullStart === null) return;
    const dy = event.touches[0].clientY - pullStart;
    if (dy <= 0 || content.scrollTop > 0 || content.querySelector('.lifting, .dragging')) return setPull(0);
    // Ganz oben gehört die Geste der App, der Browser soll nicht selbst überscrollen oder neu laden.
    if (event.cancelable) event.preventDefault();
    setPull(Math.min(PULL_LIMIT, dy * 0.6));
  },
  { passive: false },
);
const endPull = () => {
  const triggered = pullDistance >= PULL_TRIGGER;
  pullStart = null;
  setPull(0);
  if (triggered) router.go(searchPath(currentListId));
};
content.addEventListener('touchend', endPull, { passive: true });
content.addEventListener('touchcancel', endPull, { passive: true });

// Tastatur am PC: / öffnet die Suche (Startseite alle Listen, in einer Liste diese), n eine neue Aufgabe auf der Startseite. Nicht beim Tippen.
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '') || document.querySelector('.sheet-root')) return;
  if (event.key === '/' && !searchButton.hidden) {
    event.preventDefault();
    router.go(searchPath(currentListId));
    return;
  }
  if (router.current.name !== 'lists') return;
  if (event.key === 'n' && (!fab.hidden || !newButton.hidden)) {
    event.preventDefault();
    newTask();
  }
});

backButton.addEventListener('click', () => router.up());
settingsButton.addEventListener('click', () => router.go(router.current.name === 'list' ? listSettingsPath(router.current.id) : '/einstellungen'));
searchButton.addEventListener('click', () => router.go(searchPath(currentListId)));
weekButton.addEventListener('click', () => router.go('/woche'));
// Liste teilen: offene Einträge als Text über das Android-Teilen-Menü, sonst in die Zwischenablage.
shareButton.addEventListener('click', async () => {
  const route = router.current;
  const list = store.get().lists.find((entry) => entry.id === route.id);
  if (!list) return;
  const text = listAsText(list, store.get().items[list.id] ?? []);
  if (!text) return toast.show(t('share.nothingOpen'));
  await shareOrCopy({ title: list.name, text, toast, copiedText: t('share.listCopied') });
});
viewButton.addEventListener('click', () => {
  const id = router.current.id;
  if (classicView.has(id)) classicView.delete(id);
  else classicView.add(id);
  render();
});
sortButton.addEventListener('click', () => {
  sortMode.value = !sortMode.value;
  render();
});
store.subscribe(render);
// Wartende Änderungen, die Home Assistant beim Senden abgelehnt hat (zum Beispiel Eintrag inzwischen gelöscht)
let lastFailed = 0;
store.subscribe((state) => {
  const failed = state.syncFailed ?? 0;
  if (failed > lastFailed) toast.show(t('toast.syncFailed', { n: failed - lastFailed }), { error: true });
  lastFailed = failed;
});
router.start();
// Wartet, bis kein Dialog und kein Auswahlfenster mehr offen ist
function noOpenDialog() {
  const free = () => !document.querySelector('.sheet-root');
  return new Promise((resolve) => {
    if (free()) return resolve();
    const watch = new MutationObserver(() => {
      if (!free()) return;
      watch.disconnect();
      resolve();
    });
    watch.observe(document.body, { childList: true, subtree: true });
  });
}

// Gibt es in Home Assistant eine neuere Sicherung der Einstellungen (Liste "Merker config"), einmal fragen, ob sie übernommen werden soll.
{
  const stop = store.subscribe(async (state) => {
    if (!state.listsSynced || state.status !== 'online') return;
    stop();
    if (!state.configListId) return;
    // Nur Sicherungen des angemeldeten HA-Benutzers
    let newest;
    let user;
    try {
      user = await repo.currentUser();
      if (!user) return;
      newest = configBackups(await repo.configItems(), user.id)[0];
    } catch {
      return;
    }
    if (!newest || newest.backup.exported <= getConfigSeen(user.id)) return;
    // Nicht in einen offenen Dialog fahren (zum Beispiel "Neue Aufgabe" über den Kurzbefehl): Übernehmen startet neu, Getipptes wäre weg
    await noOpenDialog();
    const when = backupDate(newest.backup.exported, lang);
    const answer = await openPicker(t('backup.startTitle'), (close) => [
      h('button', { class: 'pick-row press', type: 'button', onclick: () => close('apply', false) }, h('span', { class: 'pick-name' }, t('backup.startApply')), h('span', { class: 'pick-count' }, t('settings.importFrom', { date: when }))),
      h('button', { class: 'pick-row press', type: 'button', onclick: () => close('skip', false) }, h('span', { class: 'pick-name' }, t('backup.startSkip')), h('span', { class: 'pick-count' }, t('backup.startSkipHint'))),
    ]);
    // Auch Wegwischen zählt als Nein: dieselbe Sicherung fragt nicht noch einmal
    if (answer === 'apply') applyBackup(newest.backup);
    else setConfigSeen(user.id, newest.backup.exported);
  });
}

// Einstellungen liegen im Browser-Speicher. Dauerhaft anfragen, damit der Browser ihn bei wenig Platz nicht von selbst räumt.
navigator.storage?.persist?.().catch(() => {});

if (launch) {
  const openLaunch = () => {
    if (store.get().lists.length === 0) return false;
    // Kurzbefehl "Einkaufsliste": erste als Einkaufsliste markierte Liste öffnen (ohne Markierung bleibt die Startseite)
    if (launch.shop) {
      const target = store.get().lists.find((list) => isShoppingList(list.id));
      if (target) router.go(listPath(target.id));
      return true;
    }
    openNewTask({ state: store.get(), store, repo, toast, initial: launch.initial });
    return true;
  };
  if (!openLaunch()) {
    const stop = store.subscribe(() => {
      if (openLaunch()) stop();
    });
  }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('sw.js', { updateViaCache: 'none' })
    .then(watchForUpdates)
    .catch((err) => console.warn('Service Worker nicht aktiv', err));
}

window.__merkerVersion = APP_VERSION;
window.__merkerReady = true;
window.dispatchEvent(new Event('merker-ready'));

// Gespeicherten Stand sofort zeigen, damit die App auch ohne Verbindung etwas anzeigt.
const snapshot = loadSnapshot();
if (snapshot) {
  repo.restore(snapshot);
  render();
}

// Live-Stand merken, sobald alle Listen geladen sind. Mit Verzögerung, damit Serien von Änderungen nur einmal speichern.
let saveTimer = null;
let lastSaved = null;
const persist = () => {
  clearTimeout(saveTimer);
  saveTimer = null;
  lastSaved = saveSnapshot(store.get()) ?? lastSaved;
};
store.subscribe((state) => {
  if (state.status !== 'online') {
    if (lastSaved && state.syncedAt !== lastSaved) store.set({ syncedAt: lastSaved });
    return;
  }
  if (state.fromCache || saveTimer) return;
  saveTimer = setTimeout(persist, 800);
});
window.addEventListener('pagehide', () => {
  if (saveTimer) persist();
});

// Schlägt schon die Anmeldung fehl (zum Beispiel Token abgelaufen und kein Netz), mit gespeichertem Stand weiter versuchen.
function startRepo() {
  repo.start().catch((err) => {
    console.error(err);
    if (store.get().fromCache) {
      store.set({ status: 'offline' });
      setTimeout(startRepo, 10000);
      return;
    }
    const detail = typeof err === 'number' ? t('error.code', { code: err }) : (err?.message ?? String(err));
    store.set({ error: t('error.connection', { detail }) });
  });
}
startRepo();
