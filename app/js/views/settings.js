// Einstellungen und Diagnose. Stufe 0: zeigt je Liste, welche Funktionen Home Assistant meldet.
import { h } from '../ui.js';
import { listSettingsPath } from '../router.js';
import { FEATURE_LABELS } from '../rules.js';
import { APP_VERSION } from '../version.js';
import { getAppName, setAppName, DEFAULT_APP_NAME, getSubDoneLast, setSubDoneLast, getCompact, setCompact, getSwipe, setSwipe, SWIPE_ACTIONS, hueStyle, LIST_HUES, getListHue, setListHue, getListSort, setListSort, getHomeLayout, setHomeLayout, orderLists, isShoppingList, setShoppingList, getShopColumns, setShopColumns } from '../settings.js';
import { attachReorder } from '../reorder.js';
import { icon } from '../ui.js';
import { SORT_MODES } from '../rules.js';
import { ACCENTS, getAccent, setAccent, hexToHue, hueToHex } from '../accent.js';
import { t, lang, LANGUAGES, getLanguageSetting, setLanguageSetting } from '../i18n.js';
import { openPicker, pickChoice } from '../picker.js';
import { shownIcon, iconElement, LIST_ICON_NAMES } from '../listicons.js';
import { getListMarker, setListMarker } from '../settings.js';
import { errorText } from '../repository.js';
import { THEMES, getTheme, setTheme } from '../theme.js';
import { exportSettings, readBackup, importSettings, backupFileName, configBackups, setConfigSeen, backupDate as formatBackupDate } from '../backup.js';

const STATUS_TEXT = {
  connecting: t('settings.status.connecting'),
  online: t('settings.status.online'),
  offline: t('settings.status.offline'),
};

async function reloadFresh() {
  try {
    // Nur Merker selbst aufräumen: unter derselben Adresse laufen auch das HA-Frontend und andere Apps.
    if (navigator.onLine === false) return location.reload(); // ohne Netz nichts löschen, sonst startet die App offline nicht mehr
    const scope = new URL('./', location.href).href;
    const registrations = await navigator.serviceWorker?.getRegistrations?.();
    await Promise.all((registrations ?? []).filter((registration) => registration.scope === scope).map((registration) => registration.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('merker-')).map((key) => caches.delete(key)));
    // Neuen Service Worker anmelden und warten, bis er alle Dateien frisch geholt hat (am HTTP-Cache vorbei).
    if (navigator.serviceWorker) {
      const registration = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
      const worker = registration.installing ?? registration.waiting ?? registration.active;
      if (worker && worker.state !== 'activated') {
        await Promise.race([
          new Promise((resolve) => worker.addEventListener('statechange', () => worker.state === 'activated' && resolve())),
          new Promise((resolve) => setTimeout(resolve, 15000)),
        ]);
      }
    }
  } catch {
    // Neu laden reicht auch ohne Aufräumen.
  }
  location.reload();
}

// Aufgeklappte Gruppen bleiben beim Neuzeichnen offen, solange die App läuft.
const OPEN = new Set();

function group(id, title, hint, ...children) {
  return h(
    'details',
    { class: `settings-group ${id}-group`, open: OPEN.has(id) ? '' : null, ontoggle: (event) => (event.target.open ? OPEN.add(id) : OPEN.delete(id)) },
    h('summary', {}, h('span', { class: 'group-title' }, title), hint ? h('span', { class: 'group-hint' }, hint) : null),
    h('div', { class: 'group-body' }, children),
  );
}

// Feste, nicht klappbare Karte (Verbindung oben, Aktionen unten).
// Abschnitt wie auf den anderen Einstellungsseiten: Überschrift über der Karte
function card(title, ...children) {
  return h('section', { class: 'settings-section' }, h('h2', { class: 'section-title' }, title), h('div', { class: 'menu-group menu-body' }, children));
}

// Eigene Farbe: Schieberegler für den Farbton, Anzeige und Eingabe des Hexcodes.
// Übernommen wird der Farbton. Sättigung und Helligkeit legt die App fest, damit alles in Hell und Dunkel lesbar bleibt.
function huePanel(hue, onChange) {
  let current = Math.round(hue);
  const preview = h('span', { class: 'hue-preview' });
  const slider = h('input', { type: 'range', min: '0', max: '360', step: '1', class: 'hue-slider', 'aria-label': t('color.hue') });
  const hexInput = h('input', { type: 'text', class: 'hex-input', maxlength: '7', spellcheck: 'false', autocapitalize: 'off', 'aria-label': t('color.hex'), inputmode: 'text' });
  const show = (value, from) => {
    current = value;
    preview.style.setProperty('--lh', value);
    if (from !== 'slider') slider.value = String(value);
    if (from !== 'hex') hexInput.value = hueToHex(value);
    hexInput.classList.remove('invalid');
  };
  slider.addEventListener('input', () => {
    show(Number(slider.value), 'slider');
    onChange(current);
  });
  hexInput.addEventListener('input', () => {
    const text = hexInput.value.trim();
    if (/^#?[0-9a-f]{6}$/i.test(text)) {
      show(hexToHue(text), 'hex');
      onChange(current);
    } else hexInput.classList.toggle('invalid', text.length >= 6);
  });
  hexInput.addEventListener('blur', () => show(current));
  show(current);
  const el = h('div', { class: 'hue-panel', hidden: true }, h('div', { class: 'hue-row' }, preview, slider), h('div', { class: 'hue-row' }, h('label', { for: undefined }, t('color.hex')), hexInput), h('p', { class: 'hue-note' }, t('color.note')));
  el.show = show;
  return el;
}

// Farbauswahl in einer Zeile: feste Farben, ganz rechts die eigene Farbe (öffnet Schieberegler und Hexcode).
// items: [{ value, label, display }], current: gewählter Wert (Zahl oder null).
function colorChoices({ items, current, onSelect, label, className = '' }) {
  const isPreset = items.some((item) => item.value === current);
  let customHue = typeof current === 'number' ? current : 215;
  const buttons = items.map((item) =>
    h('button', {
      class: 'swatch',
      type: 'button',
      style: `--lh:${item.display ?? item.value}`,
      title: item.label ?? null,
      'aria-label': item.label ?? t('color.swatch', { value: item.value }),
      'aria-pressed': String(current === item.value),
      onclick: () => {
        panel.hidden = true;
        onSelect(item.value);
      },
    }),
  );
  const panel = huePanel(customHue, (hue) => {
    customHue = hue;
    custom.style.setProperty('--lh', hue);
    custom.classList.add('is-set');
    onSelect(hue);
    mark(buttons.length);
  });
  const custom = h('button', {
    class: 'swatch swatch-custom' + (isPreset ? ' ' : ' is-set'),
    type: 'button',
    title: t('color.custom'),
    'aria-label': t('color.custom'),
    style: isPreset ? null : `--lh:${current}`,
    'aria-pressed': String(!isPreset),
    onclick: () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) {
        custom.style.setProperty('--lh', customHue);
        custom.classList.add('is-set');
        onSelect(customHue);
        mark(buttons.length);
      }
    },
  });
  const all = [...buttons, custom];
  function mark(index) {
    all.forEach((el, i) => el.setAttribute('aria-pressed', String(i === index)));
  }
  buttons.forEach((button, i) => button.addEventListener('click', () => mark(i)));
  return h('div', { class: 'color-choices ' + className }, h('div', { class: 'swatch-row', role: 'group', 'aria-label': label }, all), panel);
}

const allListsOf = (state) => (state.allLists?.length ? state.allLists : state.lists);

// Kurzinfo je Liste für die Übersicht
function listHint(list, layout) {
  const parts = [];
  if (layout.pinned.includes(list.id)) parts.push(t('settings.hint.pinned'));
  if (layout.hidden.includes(list.id)) parts.push(t('settings.hint.hidden'));
  if (layout.disabled.includes(list.id)) parts.push(t('settings.hint.disabled'));
  return parts.join(', ');
}

// Schalter: erledigte Unteraufgaben ans Ende
function subDoneSwitch() {
  const input = h('input', { type: 'checkbox', role: 'switch', class: 'switch', 'aria-label': t('settings.subDoneLast') });
  input.checked = getSubDoneLast();
  input.addEventListener('change', () => setSubDoneLast(input.checked));
  return h('label', { class: 'switch-row set-switch' }, h('span', { class: 'set-switch-text' }, h('span', {}, t('settings.subDoneLast')), h('span', { class: 'set-hint' }, t('settings.subDoneLastHint'))), input);
}

// Schalter: kompakte Ansicht
function compactSwitch() {
  const input = h('input', { type: 'checkbox', role: 'switch', class: 'switch', 'aria-label': t('settings.compact') });
  input.checked = getCompact();
  input.addEventListener('change', () => setCompact(input.checked));
  return h('label', { class: 'switch-row set-switch' }, h('span', { class: 'set-switch-text' }, h('span', {}, t('settings.compact')), h('span', { class: 'set-hint' }, t('settings.compactHint'))), input);
}

// Kacheln pro Reihe in der Einkaufsansicht
function shopColumnButtons() {
  const current = getShopColumns();
  const buttons = [3, 4].map((value) =>
    h('button', {
      class: 'seg-btn press',
      type: 'button',
      'aria-pressed': String(value === current),
      onclick: (event) => {
        setShopColumns(value);
        for (const other of buttons) other.setAttribute('aria-pressed', String(other === event.currentTarget));
      },
    }, String(value)),
  );
  return h('div', { class: 'seg-bar', role: 'group', 'aria-label': t('settings.shopColumns') }, buttons);
}

// Wischgesten: Name und Erklärung je Aktion
const swipeActionName = (action) =>
  ({
    done: t('swipe.done'),
    date: t('swipe.date'),
    later: t('swipe.later'),
    tomorrow: t('swipe.tomorrow'),
    move: t('swipe.move'),
    prio: t('swipe.prio'),
    delete: t('swipe.delete'),
    none: t('swipe.none'),
  })[action];
const swipeActionHint = (action) =>
  ({
    date: t('swipe.dateHint'),
    later: t('swipe.laterHint'),
    tomorrow: t('swipe.tomorrowHint'),
    move: t('swipe.moveHint'),
    prio: t('swipe.prioHint'),
  })[action] ?? '';

// Zeile für eine Wischgeste (kurz oder weit). Antippen öffnet die Auswahl von unten.
function swipeRow(slot, rerender) {
  const far = slot.startsWith('far');
  const title = { right: t('swipe.slot.right'), farRight: t('swipe.slot.farRight'), left: t('swipe.slot.left'), farLeft: t('swipe.slot.farLeft') }[slot];
  const current = getSwipe()[slot];
  return h(
    'button',
    {
      class: 'set-row swipe-pick press',
      type: 'button',
      'aria-label': `${title}: ${swipeActionName(current)}`,
      onclick: async () => {
        const now = getSwipe()[slot];
        const picked = await openPicker(title, (close) =>
          SWIPE_ACTIONS.map((action) =>
            h(
              'button',
              { class: 'pick-row press', type: 'button', 'aria-pressed': String(action === now), onclick: () => close(action, false) },
              h('span', { class: 'pick-text' }, h('span', { class: 'pick-name' }, swipeActionName(action)), swipeActionHint(action) ? h('span', { class: 'pick-hint' }, swipeActionHint(action)) : null),
              h('span', { class: 'pick-count pick-check' }, action === now ? '✓' : ''),
            ),
          ),
        );
        if (!picked || picked === now) return;
        setSwipe(slot, picked);
        rerender();
      },
    },
    h('span', { class: 'set-text' }, h('span', { class: 'diag-name' }, far ? t('swipe.far') : t('swipe.short')), h('span', { class: 'set-hint' }, far ? t('swipe.farHint') : t('swipe.shortHint'))),
    h('span', { class: 'swipe-value' }, swipeActionName(current)),
    h('span', { class: 'set-chevron', 'aria-hidden': 'true' }, icon('chevron', 24)),
  );
}

// Erscheinungsbild: drei Knöpfe nebeneinander (Gerät, Hell, Dunkel)
function themeButtons() {
  const current = getTheme();
  const labels = { auto: t('settings.theme.auto'), light: t('settings.theme.light'), dark: t('settings.theme.dark') };
  const buttons = THEMES.map((value) =>
    h('button', {
      class: 'seg-btn press',
      type: 'button',
      'aria-pressed': String(value === current),
      onclick: (event) => {
        setTheme(value);
        for (const other of buttons) other.setAttribute('aria-pressed', String(other === event.currentTarget));
      },
    }, labels[value]),
  );
  return h('div', { class: 'seg-bar', role: 'group', 'aria-label': t('settings.theme') }, buttons);
}

// Kennzeichen der Listen: Punkt oder Symbol
function listMarkerButtons() {
  const current = getListMarker();
  const labels = { dot: t('settings.listMarker.dot'), icon: t('settings.listMarker.icon') };
  const buttons = ['dot', 'icon'].map((value) =>
    h('button', {
      class: 'seg-btn press',
      type: 'button',
      'aria-pressed': String(value === current),
      onclick: (event) => {
        setListMarker(value);
        for (const other of buttons) other.setAttribute('aria-pressed', String(other === event.currentTarget));
      },
    }, labels[value]),
  );
  return h('div', { class: 'seg-bar', role: 'group', 'aria-label': t('settings.listMarker') }, buttons);
}

// Symbol einer Liste wählen. Gespeichert wird es in HA (Entitätsregistrierung), dafür braucht es Administrator-Rechte.
function listIconCard(list, { repo, toast }) {
  const current = h('span', { class: 'icon-current' });
  const show = (name) => current.replaceChildren(name ? iconElement(name, 'list-icon set-icon') : h('span', { class: 'pick-dot' }), h('span', {}, name ? name.replace(/^mdi:/, '') : t('listSettings.iconDefault')));
  show(list.icon);
  const choose = async () => {
    const picked = await openPicker(t('listSettings.iconTitle', { list: list.name }), (close) => [
      h(
        'div',
        { class: 'icon-grid', role: 'group', 'aria-label': t('listSettings.icon'), style: hueStyle(list.id) },
        h('button', { class: 'icon-choice icon-choice-default press', type: 'button', 'aria-pressed': String(!list.icon), onclick: () => close({ icon: null }) }, t('listSettings.iconDefault')),
        LIST_ICON_NAMES.map((name) =>
          h('button', { class: 'icon-choice press', type: 'button', title: name.replace(/^mdi:/, ''), 'aria-label': name.replace(/^mdi:/, ''), 'aria-pressed': String(list.icon === name), onclick: () => close({ icon: name }) }, iconElement(name, 'list-icon')),
        ),
      ),
    ]);
    if (!picked || picked.icon === (list.icon ?? null)) return;
    try {
      await repo.setListIcon(list.id, picked.icon);
    } catch (err) {
      const reason = err?.code === 'unauthorized' ? t('error.adminRequired') : errorText(err);
      toast.show(t('toast.notSaved', { error: reason }), { error: true });
    }
  };
  return card(
    t('listSettings.icon'),
    h('button', { class: 'set-row icon-pick press', type: 'button', onclick: choose, style: hueStyle(list.id) }, current, h('span', { class: 'set-chevron', 'aria-hidden': 'true' }, icon('chevron', 24))),
    h('p', { class: 'hue-note' }, t('listSettings.iconHint')),
    getListMarker() === 'dot' ? h('p', { class: 'hue-note' }, t('listSettings.iconMarkerOff')) : null,
  );
}

// Unterseiten der Einstellungen (Adresse #/einstellungen/<seite>)
export const SETTINGS_PAGES = ['listen', 'darstellung', 'bedienung', 'sprache', 'sichern'];
export const settingsPageTitle = (page) =>
  ({
    listen: t('settings.lists'),
    darstellung: t('settings.appearance'),
    bedienung: t('settings.controls'),
    sprache: t('settings.language'),
    sichern: t('settings.backup'),
  })[page] ?? t('title.settings');

// Große Zeile der Übersicht: Symbol, Titel, aktueller Stand, Pfeil
function menuRow({ iconName, title, summary, onclick, danger = false, action = false }) {
  return h(
    'button',
    { class: 'menu-row press' + (danger ? ' is-danger' : action ? ' is-action' : ''), type: 'button', onclick },
    h('span', { class: 'menu-icon', 'aria-hidden': 'true' }, icon(iconName, 22)),
    h('span', { class: 'menu-text' }, h('span', { class: 'menu-title' }, title), summary ? h('span', { class: 'menu-summary' }, summary) : null),
    danger || action ? null : h('span', { class: 'menu-chevron', 'aria-hidden': 'true' }, icon('chevron', 24)),
  );
}

const languageSummary = () => {
  const setting = getLanguageSetting();
  const name = (code) => LANGUAGES.find(([key]) => key === code)?.[1] ?? code;
  return setting === 'auto' ? `${t('settings.languageAuto')} (${name(lang)})` : name(setting);
};

// Übersicht: Status oben, dann wenige große Zeilen. Jede öffnet eine eigene Seite.
export function renderSettings(root, { state, repo, router }) {
  const layout = getHomeLayout();
  const lists = allListsOf(state);
  const pinned = lists.filter((list) => layout.pinned.includes(list.id)).length;
  const accent = getAccent();
  const accentName = ACCENTS.find((entry) => entry.hue === accent)?.label ?? t('color.custom');
  const themeName = { auto: t('settings.theme.auto'), light: t('settings.theme.light'), dark: t('settings.theme.dark') }[getTheme()];
  const gestures = getSwipe();
  const go = (page) => () => router.go(`/einstellungen/${page}`);

  root.append(
    // Verbindung mit allen Angaben direkt oben
    h(
      'div',
      { class: `settings-status status-${state.status}` },
      h('span', { class: 'status-dot', 'aria-hidden': 'true' }),
      h(
        'dl',
        { class: 'status-facts' },
        h('dt', {}, t('settings.status')),
        h('dd', {}, h('b', {}, STATUS_TEXT[state.status] ?? state.status)),
        h('dt', {}, 'Home Assistant'),
        h('dd', {}, location.origin),
        h('dt', {}, t('settings.version')),
        h('dd', {}, APP_VERSION),
      ),
    ),
    h(
      'div',
      { class: 'menu-group' },
      menuRow({
        iconName: 'lists',
        title: t('settings.lists'),
        summary: [t('settings.listCount', { n: lists.length }), pinned ? t('settings.pinnedCount', { n: pinned }) : null].filter(Boolean).join(' · '),
        onclick: go('listen'),
      }),
      menuRow({
        iconName: 'palette',
        title: t('settings.appearance'),
        summary: [getAppName(), accentName, themeName, getCompact() ? t('settings.compactShort') : null].filter(Boolean).join(' · '),
        onclick: go('darstellung'),
      }),
      menuRow({ iconName: 'touch', title: t('settings.controls'), summary: t('settings.swipeSummary', { right: swipeActionName(gestures.right), left: swipeActionName(gestures.left) }), onclick: go('bedienung') }),
      menuRow({ iconName: 'language', title: t('settings.language'), summary: languageSummary(), onclick: go('sprache') }),
      menuRow({ iconName: 'download', title: t('settings.backup'), summary: t('settings.backupSummary'), onclick: go('sichern') }),
    ),
    h(
      'div',
      { class: 'menu-group' },
      // Cache leeren: sofort, ohne Rückfrage
      menuRow({ iconName: 'refresh', title: t('settings.reloadShort'), summary: t('settings.reloadHint'), action: true, onclick: reloadFresh }),
      menuRow({
        iconName: 'logout',
        title: t('settings.logout'),
        summary: t('settings.logoutHint'),
        danger: true,
        onclick: async () => {
          // Rückfrage mit rotem Knopf wie die Zeile selbst
          const sure = await openPicker(t('settings.logoutConfirm'), (close) => [
            h('button', { class: 'pick-row pick-danger press', type: 'button', onclick: () => close('logout', false) }, h('span', { class: 'pick-name' }, t('settings.logout')), h('span', { class: 'pick-count' }, t('settings.logoutHint'))),
          ]);
          if (sure !== 'logout') return;
          await repo.logout();
          location.reload();
        },
      }),
    ),
  );
}

function downloadBackup(toast) {
  const name = backupFileName();
  const blob = new Blob([JSON.stringify(exportSettings(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast?.show(t('settings.exported', { file: name }));
}

function chooseBackup(toast) {
  const input = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    const backup = readBackup(await file.text());
    if (!backup) {
      toast?.show(t('settings.importInvalid'), { error: true });
      return;
    }
    const date = backup.exported ? backupDate(backup.exported) : file.name;
    const sure = await openPicker(t('settings.importConfirm'), (close) => [
      h('button', { class: 'pick-row press', type: 'button', onclick: () => close('import', false) }, h('span', { class: 'pick-name' }, t('settings.importApply')), h('span', { class: 'pick-count' }, t('settings.importFrom', { date }))),
    ]);
    if (sure !== 'import') return;
    applyBackup(backup);
  });
  document.body.append(input);
  input.click();
}

const backupDate = (iso) => formatBackupDate(iso, lang);

// Wie viele Sicherungen in der Liste "Merker config" bleiben (ältere werden beim Sichern entfernt)
const KEEP_BACKUPS = 5;

// Seite "Sichern": in Home Assistant (Liste "Merker config") und als Datei
function renderBackupPage(root, { state, repo, toast, rerender, section }) {
  const online = state.status === 'online';
  const fail = (err) => toast.show(t('toast.notSaved', { error: err?.code === 'unauthorized' ? t('error.adminRequired') : errorText(err) }), { error: true });
  // Sicherungen des angemeldeten HA-Benutzers. Andere Benutzer sehen ihre eigenen.
  const ownBackups = async () => {
    const user = await repo.currentUser();
    if (!user) throw new Error(t('settings.backupOffline'));
    return configBackups(await repo.configItems(), user.id);
  };
  const saveToHa = async () => {
    const user = await repo.currentUser();
    if (!user) throw new Error(t('settings.backupOffline'));
    const data = exportSettings(user);
    await repo.addConfigItem(t('settings.backupItem', { name: user.name, date: backupDate(data.exported) }), JSON.stringify(data, null, 1));
    setConfigSeen(user.id, data.exported);
    // Nur die neuesten dieses Benutzers behalten
    try {
      const old = (await ownBackups()).slice(KEEP_BACKUPS);
      for (const entry of old) await repo.removeConfigItem(entry.item.uid);
    } catch {
      // Aufräumen ist nicht wichtig
    }
    toast.show(t('settings.backupSaved'));
    rerender();
  };
  let haRows;
  if (!online) {
    // Ohne Verbindung ist unbekannt, ob es die Liste gibt und was darin steht
    haRows = [menuRow({ iconName: 'download', title: t('settings.backupNow'), summary: t('settings.backupOffline'), action: true, onclick: () => toast.show(t('settings.backupOffline')) })];
  } else if (state.configListId) {
    const lastSummary = h('span', { class: 'menu-summary' }, '…');
    const saveRow = menuRow({ iconName: 'download', title: t('settings.backupNow'), summary: ' ', action: true, onclick: () => saveToHa().catch(fail) });
    saveRow.querySelector('.menu-summary').replaceWith(lastSummary);
    const loadRow = menuRow({
      iconName: 'upload',
      title: t('settings.backupLoad'),
      summary: t('settings.backupLoadHint'),
      action: true,
      onclick: async () => {
        let backups;
        try {
          backups = await ownBackups();
        } catch (err) {
          fail(err);
          return;
        }
        if (!backups.length) {
          toast.show(t('settings.backupNone'));
          return;
        }
        const chosen = await openPicker(t('settings.backupLoad'), (close) =>
          backups.map((entry) =>
            h(
              'button',
              { class: 'pick-row press', type: 'button', onclick: () => close(entry, false) },
              h('span', { class: 'pick-name' }, backupDate(entry.backup.exported)),
              entry.backup.version ? h('span', { class: 'pick-count' }, `Merker ${entry.backup.version}`) : null,
            ),
          ),
        );
        if (!chosen?.backup) return;
        applyBackup(chosen.backup);
      },
    });
    haRows = [saveRow, loadRow];
    ownBackups()
      .then((backups) => {
        const newest = backups[0];
        lastSummary.textContent = newest ? t('settings.backupLast', { date: backupDate(newest.backup.exported) }) : t('settings.backupNone');
      })
      .catch(() => {
        lastSummary.textContent = '';
      });
  } else {
    haRows = [
      menuRow({
        iconName: 'plus',
        title: t('settings.backupCreate'),
        summary: t('settings.backupCreateHint'),
        action: true,
        onclick: async () => {
          try {
            await repo.createConfigList();
            await saveToHa();
          } catch (err) {
            fail(err);
          }
        },
      }),
    ];
  }
  root.append(
    section(t('settings.backupHa'), ...haRows),
    h('p', { class: 'hue-note page-note' }, t('settings.backupHaHint')),
    section(
      t('settings.backupFile'),
      menuRow({ iconName: 'download', title: t('settings.export'), summary: t('settings.exportHint'), action: true, onclick: () => downloadBackup(toast) }),
      menuRow({ iconName: 'upload', title: t('settings.import'), summary: t('settings.importHint'), action: true, onclick: () => chooseBackup(toast) }),
    ),
  );
}

// Übernimmt eine Sicherung und startet neu
export function applyBackup(backup) {
  importSettings(backup.entries);
  setConfigSeen(backup.user?.id, backup.exported);
  location.reload();
}

// Eine Unterseite der Einstellungen
export function renderSettingsPage(root, { state, repo, toast, router, route, rerender }) {
  const section = (title, ...children) => h('section', { class: 'settings-section' }, title ? h('h2', { class: 'section-title' }, title) : null, h('div', { class: 'menu-group menu-body' }, children));
  if (route.page === 'listen') {
    const layout = getHomeLayout();
    const homeList = h('ul', { class: 'plain-list home-order settings-lists' });
    const saveOrder = () => {
      const next = getHomeLayout();
      next.order = [...homeList.children].map((row) => row.dataset.uid);
      setHomeLayout(next);
    };
    for (const list of orderLists(allListsOf(state), layout)) {
      const hint = listHint(list, layout);
      homeList.append(
        h(
          'li',
          { class: 'home-row', 'data-uid': list.id, style: hueStyle(list.id) },
          h(
            'button',
            { class: 'set-row press', type: 'button', onclick: () => router.go(listSettingsPath(list.id)) },
            h('span', { class: 'set-dot', 'aria-hidden': 'true' }, shownIcon(list) ? iconElement(shownIcon(list), 'list-icon set-icon') : h('span', { class: 'pick-dot' })),
            h('span', { class: 'set-text' }, h('span', { class: 'diag-name' }, list.name), hint ? h('span', { class: 'set-hint' }, hint) : null),
            h('span', { class: 'set-chevron', 'aria-hidden': 'true' }, icon('chevron', 24)),
          ),
          h('span', { class: 'drag-handle', role: 'button', 'aria-label': t('item.dragHandle') }, icon('drag', 24)),
        ),
      );
    }
    attachReorder(homeList, document.querySelector('#content'), () => saveOrder());
    root.append(
      allListsOf(state).length
        ? h('div', { class: 'settings-page-lists' }, homeList, h('p', { class: 'hue-note home-note' }, t('settings.listsHint')))
        : h('p', { class: 'empty' }, t('settings.noLists')),
    );
    return;
  }
  if (route.page === 'sichern') {
    renderBackupPage(root, { state, repo, toast, rerender, section });
    return;
  }
  if (route.page === 'darstellung') {
    root.append(
      section(t('settings.appName'), appNameField(rerender)),
      section(
        t('settings.accent'),
        colorChoices({
          items: ACCENTS.map((entry) => ({ value: entry.hue, label: entry.label, display: entry.hue ?? entry.swatch })),
          current: getAccent(),
          onSelect: (hue) => setAccent(hue),
          label: t('settings.accent'),
          className: 'accent-choices',
        }),
      ),
      section(t('settings.theme'), themeButtons(), compactSwitch()),
      section(t('settings.listMarker'), listMarkerButtons(), h('p', { class: 'hue-note' }, t('settings.listMarkerHint'))),
      section(t('settings.shopColumns'), shopColumnButtons(), h('p', { class: 'hue-note' }, t('settings.shopColumnsHint'))),
    );
    return;
  }
  if (route.page === 'bedienung') {
    root.append(
      section(t('settings.swipeRight'), swipeRow('right', rerender), swipeRow('farRight', rerender)),
      section(t('settings.swipeLeft'), swipeRow('left', rerender), swipeRow('farLeft', rerender)),
      h('p', { class: 'hue-note page-note' }, t('settings.swipeHint')),
      section(t('settings.subtasks'), subDoneSwitch()),
    );
    return;
  }
  if (route.page === 'sprache') {
    // Sprache als Liste zum Antippen, die gewählte mit Haken
    const current = getLanguageSetting();
    root.append(
      h(
        'div',
        { class: 'menu-group choice-list', role: 'radiogroup', 'aria-label': t('settings.language') },
        [['auto', `${t('settings.languageAuto')} (${LANGUAGES.find(([code]) => code === lang)?.[1] ?? lang})`], ...LANGUAGES].map(([code, label]) =>
          h(
            'button',
            {
              class: 'choice-row press',
              type: 'button',
              role: 'radio',
              lang: code === 'auto' ? null : code,
              'aria-checked': String(code === current),
              onclick: () => {
                if (code !== current) setLanguageSetting(code);
              },
            },
            h('span', { class: 'choice-label' }, label),
            h('span', { class: 'choice-check', 'aria-hidden': 'true' }, code === current ? icon('check', 22) : null),
          ),
        ),
      ),
    );
    return;
  }
}

// Name der App: steht oben auf der Startseite und im Fenstertitel
function appNameField(rerender) {
  const input = h('input', { class: 'field-input', type: 'text', maxlength: '30', 'aria-label': t('settings.appName'), placeholder: DEFAULT_APP_NAME, autocapitalize: 'words' });
  input.value = getAppName() === DEFAULT_APP_NAME ? '' : getAppName();
  input.addEventListener('change', () => {
    setAppName(input.value);
    rerender?.();
  });
  return h('div', { class: 'app-name-field' }, input, h('p', { class: 'hue-note' }, t('settings.appNameHint')));
}

// Einstellungen einer einzelnen Liste: Farbe, Sortierung, Startseite, Funktionen.
export function renderListSettings(root, { state, repo, route, toast, rerender }) {
  const list = allListsOf(state).find((entry) => entry.id === route.id);
  if (!list) {
    root.append(h('p', { class: 'empty' }, state.status === 'online' ? t('list.gone') : t('list.loading')));
    return;
  }
  const layout = getHomeLayout();

  const toggle = (key, label, hint) => {
    const input = h('input', { type: 'checkbox', role: 'switch', class: 'switch', 'aria-label': label });
    input.checked = layout[key].includes(list.id);
    input.addEventListener('change', () => {
      const next = getHomeLayout();
      next[key] = input.checked ? [...new Set([...next[key], list.id])] : next[key].filter((id) => id !== list.id);
      setHomeLayout(next);
      if (key === 'disabled') repo.applyLayout();
    });
    return h('label', { class: 'switch-row set-switch' }, h('span', { class: 'set-switch-text' }, h('span', {}, label), h('span', { class: 'set-hint' }, hint)), input);
  };

  const shoppingInput = h('input', { type: 'checkbox', role: 'switch', class: 'switch', 'aria-label': t('listSettings.shopping') });
  shoppingInput.checked = isShoppingList(list.id);
  shoppingInput.addEventListener('change', () => setShoppingList(list.id, shoppingInput.checked));
  const shoppingSwitch = h('label', { class: 'switch-row set-switch' }, h('span', { class: 'set-switch-text' }, h('span', {}, t('listSettings.shopping')), h('span', { class: 'set-hint' }, t('listSettings.shoppingHint'))), shoppingInput);

  // Sortierung: Zeile mit der aktuellen Wahl, Auswahl im Fenster von unten wie in der Liste
  const sortName = h('span', {}, SORT_MODES.find(([key]) => key === getListSort(list.id))?.[1] ?? '');
  const sortRow = h(
    'button',
    {
      class: 'set-row sort-pick press',
      type: 'button',
      'aria-label': t('listSettings.sortLabel', { list: list.name }),
      onclick: async () => {
        const next = await pickChoice(SORT_MODES, getListSort(list.id), t('list.sortTitle'));
        if (!next) return;
        setListSort(list.id, next);
        // Nach dem Schließen des Fensters wird die Seite neu aufgebaut, deshalb neu zeichnen statt nur den Text zu tauschen
        rerender();
      },
    },
    h('span', { class: 'icon-current' }, sortName),
    h('span', { class: 'set-chevron', 'aria-hidden': 'true' }, icon('chevron', 24)),
  );

  root.append(
    card(
      t('listSettings.color'),
      colorChoices({
        items: LIST_HUES.map((hue) => ({ value: hue })),
        current: getListHue(list.id),
        onSelect: (hue) => setListHue(list.id, hue),
        label: t('listSettings.colorLabel', { list: list.name }),
      }),
    ),
    listIconCard(list, { repo, toast }),
    card(t('listSettings.sort'), sortRow),
    card(t('listSettings.view'), shoppingSwitch),
    card(
      t('listSettings.home'),
      toggle('pinned', t('listSettings.pin'), t('listSettings.pinHint')),
      toggle('hidden', t('listSettings.hide'), t('listSettings.hideHint')),
      toggle('disabled', t('listSettings.disable'), t('listSettings.disableHint')),
    ),
    card(
      t('listSettings.features'),
      h('p', { class: 'hue-note' }, t('listSettings.featuresHint')),
      h('span', { class: 'diag-flags' }, FEATURE_LABELS.map(([key, label]) => h('span', { class: 'chip' + (list.features[key] ? ' chip-on' : ' chip-off') }, label))),
      h('p', { class: 'hue-note' }, t('listSettings.flags', { bits: list.featureBits })),
    ),
  );
}
