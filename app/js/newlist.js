// "Neue Liste": fragt Name, Farbe, Symbol und Einkaufsliste und legt eine lokale To-do-Liste in Home Assistant an.
import { h, keepKeyboard } from './ui.js';
import { errorText } from './repository.js';
import { listPath } from './router.js';
import { t } from './i18n.js';
import { LIST_HUES, getListHue, setListHue, setShoppingList } from './settings.js';
import { LIST_ICON_NAMES, iconElement } from './listicons.js';

// Erste Farbe, die noch keine Liste hat
function freeHue(lists) {
  const used = new Set(lists.map((list) => getListHue(list.id)));
  return LIST_HUES.find((hue) => !used.has(hue)) ?? LIST_HUES[lists.length % LIST_HUES.length];
}

// Reihe zum Wählen: alle Knöpfe einer Gruppe, gewählt ist der mit aria-pressed="true"
function choiceRow(className, items, onPick) {
  const buttons = items.map(({ value, content, attrs }, index) =>
    h('button', {
      class: className + ' press',
      type: 'button',
      'aria-pressed': String(index === 0),
      ...attrs,
      onclick: (event) => {
        for (const other of buttons) other.setAttribute('aria-pressed', String(other === event.currentTarget));
        onPick(value);
      },
    }, content),
  );
  return buttons;
}

export function openNewList({ store, repo, toast, router }) {
  let closed = false;
  let busy = false;
  history.pushState({ n: (history.state?.n ?? 0) + 1, picker: true }, '', location.href);

  const name = h('input', { class: 'field-input', type: 'text', autocapitalize: 'sentences', enterkeyhint: 'done' });
  const error = h('p', { class: 'form-error', hidden: true });
  let hue = freeHue(store.get().lists);
  let chosenIcon = null;
  const hues = [hue, ...LIST_HUES.filter((value) => value !== hue)];
  const colorRow = h('div', { class: 'newlist-row newlist-colors', role: 'group', 'aria-label': t('listSettings.color') },
    choiceRow('swatch', hues.map((value) => ({ value, attrs: { style: `--lh:${value}`, 'aria-label': t('color.swatch', { value }) } })), (value) => {
      hue = value;
      form.style.setProperty('--lh', value);
    }),
  );
  const iconRow = h('div', { class: 'newlist-row newlist-icons', role: 'group', 'aria-label': t('listSettings.icon') },
    choiceRow('icon-choice', [
      { value: null, content: h('span', { class: 'pick-dot' }), attrs: { 'aria-label': t('listSettings.iconDefault'), title: t('listSettings.iconDefault') } },
      ...LIST_ICON_NAMES.map((value) => ({ value, content: iconElement(value, 'list-icon'), attrs: { 'aria-label': value.replace(/^mdi:/, ''), title: value.replace(/^mdi:/, '') } })),
    ], (value) => { chosenIcon = value; }),
  );
  const shopping = h('input', { type: 'checkbox', role: 'switch', class: 'switch', 'aria-label': t('listSettings.shopping') });
  const shoppingSwitch = h('label', { class: 'switch-row newlist-switch' }, h('span', { class: 'set-switch-text' }, h('span', {}, t('listSettings.shopping')), h('span', { class: 'set-hint' }, t('newList.shoppingHint'))), shopping);
  const save = h('button', { class: 'btn btn-primary btn-compact press', type: 'submit', disabled: true }, t('newList.create'));
  const form = h(
    'form',
    { class: 'sheet newlist-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('newList.title'), style: `--lh:${hue}` },
    // Kopf wie bei "Neue Aufgabe": in der Listenfarbe, Anlegen oben rechts, bleibt beim Scrollen und mit Tastatur sichtbar
    h('div', { class: 'sheet-band' }, h('div', { class: 'sheet-handle' }), h('div', { class: 'sheet-head' }, h('h2', { class: 'sheet-band-name' }, t('newList.title')), save)),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, t('newList.name')), name),
    h('div', { class: 'newlist-group' }, h('span', { class: 'field-label' }, t('listSettings.color')), colorRow),
    h('div', { class: 'newlist-group' }, h('span', { class: 'field-label' }, t('listSettings.icon')), iconRow),
    shoppingSwitch,
    h('p', { class: 'hint newlist-hint' }, t('newList.localHint')),
    error,
  );
  const root = h('div', { class: 'sheet-root' }, h('div', { class: 'sheet-scrim', onclick: () => close() }), form);

  const onPop = () => close(true);
  const onKey = (event) => event.key === 'Escape' && close();
  function close(viaBack = false) {
    if (closed) return;
    closed = true;
    window.removeEventListener('popstate', onPop);
    document.removeEventListener('keydown', onKey);
    root.classList.remove('open');
    setTimeout(() => root.remove(), 250);
    if (!viaBack && history.state?.picker) history.back();
  }

  name.addEventListener('input', () => {
    save.disabled = busy || name.value.trim() === '';
    error.hidden = true;
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = name.value.trim();
    if (!text || busy) return;
    busy = true;
    save.disabled = true;
    save.textContent = t('newList.creating');
    const known = new Set(store.get().lists.map((list) => list.id));
    const choice = { hue, icon: chosenIcon, shopping: shopping.checked };
    try {
      await repo.createList(text);
    } catch (err) {
      busy = false;
      save.disabled = false;
      save.textContent = t('newList.create');
      error.textContent = errorText(err);
      error.hidden = false;
      return;
    }
    close();
    toast.show(t('newList.created', { name: text }));
    // Die neue Liste kommt über das Abo. Sobald sie da ist, wird sie geöffnet.
    // Die Liste kann schon da sein, bevor die Antwort ankommt. Deshalb erst nachsehen, dann abonnieren.
    const open = (state) => {
      const fresh = state.lists.find((list) => !known.has(list.id));
      if (!fresh) return false;
      setListHue(fresh.id, choice.hue);
      if (choice.shopping) setShoppingList(fresh.id, true);
      if (choice.icon) {
        repo.setListIcon(fresh.id, choice.icon).catch((err) => {
          const reason = err?.code === 'unauthorized' ? t('error.adminRequired') : errorText(err);
          toast.show(t('newList.iconFailed', { error: reason }), { error: true });
        });
      }
      setTimeout(() => router.go(listPath(fresh.id)), 300);
      return true;
    };
    if (open(store.get())) return;
    const stop = store.subscribe((state) => {
      if (!open(state)) return;
      stop();
      clearTimeout(timer);
    });
    const timer = setTimeout(stop, 8000);
  });

  // Farbe, Symbol oder Schalter antippen lässt die Tastatur offen
  keepKeyboard(form);
  document.body.append(root);
  window.addEventListener('popstate', onPop);
  document.addEventListener('keydown', onKey);
  requestAnimationFrame(() => root.classList.add('open'));
  name.focus({ preventScroll: true });
}
