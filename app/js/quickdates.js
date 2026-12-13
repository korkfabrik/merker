// Schnellwahl für Fälligkeiten in einer Zeile zum Wischen: Keine, Heute, Morgen, in 1 bis 3 Wochen, Monaten und Jahren.
// Setzt das Datumsfeld und meldet die Änderung. quickDay liefert außerdem die Tage für das Datumsfenster (Wischen, langes Drücken).
import { h, icon, keepTyping } from './ui.js';
import { t, locale } from './i18n.js';
import { formatDay } from './rules.js';

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function quickDay(kind, base = new Date()) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  if (kind === 'morgen') d.setDate(d.getDate() + 1);
  if (kind === 'woche') d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7)); // nächster Montag
  if (kind === 'wochenende') d.setDate(d.getDate() + (((6 - d.getDay()) % 7) || 7)); // nächster Samstag (heute Samstag: in einer Woche)
  if (kind === 'none') return '';
  return iso(d);
}

// In n Wochen ('w'), Monaten ('m') oder Jahren ('y') ab heute. Gibt es den Tag im Zielmonat nicht, gilt dessen letzter Tag
// (31. Januar plus 1 Monat = 28. oder 29. Februar).
export function quickIn(n, unit, base = new Date()) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  if (unit === 'w') {
    d.setDate(d.getDate() + 7 * n);
    return iso(d);
  }
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + (unit === 'y' ? 12 * n : n));
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return iso(d);
}

// Die Schnellwahl als Liste: Keine, Heute, Morgen, 1 bis 3 Wochen, Monate, Jahre.
// value() liefert das Datum (JJJJ-MM-TT, leer = kein Datum), title den Tag zum Anzeigen. Für Dialog und Wisch-Fenster.
export function quickOptions() {
  const later = (n, unit, label) => ({ label, value: () => quickIn(n, unit), title: formatDay(quickIn(n, unit)) });
  return [
    { label: t('quick.none'), value: () => '', title: t('quick.noneHint') },
    { label: t('quick.today'), value: () => quickDay('heute'), title: formatDay(quickDay('heute')) },
    { label: t('quick.tomorrow'), value: () => quickDay('morgen'), title: formatDay(quickDay('morgen')) },
    ...[1, 2, 3].map((n) => later(n, 'w', t('quick.weeks', { n }))),
    ...[1, 2, 3].map((n) => later(n, 'm', t('quick.months', { n }))),
    ...[1, 2, 3].map((n) => later(n, 'y', t('quick.years', { n }))),
  ];
}

// Gewähltes Datum in der Schnellwahl zeigen: genau passender Knopf in der Akzentfarbe (is-current, auch "Keine" ohne Datum).
// Passt keiner genau, bekommt der zeitlich nächste einen gestrichelten Rahmen (is-near). value: JJJJ-MM-TT oder leer.
export function nearestQuick(values, value) {
  if (!value) return { exact: values.indexOf('') };
  const exact = values.indexOf(value);
  if (exact >= 0) return { exact };
  const at = (v) => new Date(`${v}T12:00:00`).getTime();
  let near = -1;
  values.forEach((v, i) => {
    if (v && (near < 0 || Math.abs(at(v) - at(value)) < Math.abs(at(values[near]) - at(value)))) near = i;
  });
  return { exact: -1, near };
}

export function markQuick(buttons, values, value) {
  const { exact, near } = nearestQuick(values, value);
  buttons.forEach((button, i) => {
    button.classList.toggle('is-current', i === exact);
    button.classList.toggle('is-near', i === near);
    button.setAttribute('aria-pressed', String(i === exact));
  });
  // Markierten Knopf in die sichtbare Zeile holen (die Zeile scrollt seitlich)
  const marked = buttons[exact >= 0 ? exact : near];
  const row = marked?.parentElement;
  if (row && row.scrollWidth > row.clientWidth) {
    row.scrollLeft = Math.max(0, marked.offsetLeft - row.offsetLeft - (row.clientWidth - marked.offsetWidth) / 2);
  }
}

export function quickDates(input) {
  const options = quickOptions();
  const values = options.map((option) => option.value());
  const set = (value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  // Wer gerade im Titel oder in der Beschreibung tippt, behält die Tastatur: Das Feld bekommt den Fokus zurück.
  const group = h('div', { class: 'quick-dates', role: 'group', 'aria-label': t('quick.label') });
  const backToTyping = keepTyping(group);
  const buttons = options.map((option) =>
    h('button', {
      class: 'quick-chip press',
      type: 'button',
      title: option.title,
      onclick: (event) => {
        set(option.value());
        backToTyping(event.currentTarget);
      },
    }, option.label),
  );
  group.append(...buttons);
  const mark = () => markQuick(buttons, values, (input.value || '').slice(0, 10));
  input.addEventListener('input', mark);
  input.addEventListener('change', mark);
  // Erst markieren, wenn die Zeile im Dialog steht (für das seitliche Scrollen zum markierten Knopf)
  requestAnimationFrame(mark);
  return group;
}

// Kleiner Knopf an der Beschreibung (Neue Aufgabe und Bearbeiten): heutiges Datum (TT.MM.JJJJ) als Anfang der ersten Zeile.
// Nach dem Datum ein Leerzeichen, dort steht der Cursor zum Weiterschreiben. Vorhandener Text folgt in der nächsten Zeile.
export function dateStampButton(description) {
  return h(
    'button',
    {
      class: 'label-btn press',
      type: 'button',
      title: t('sheet.insertDate'),
      'aria-label': t('sheet.insertDate'),
      onclick: () => {
        const stamp = new Date().toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
        const rest = description.value.replace(/^\n+/, '');
        description.value = `${stamp} ${rest ? `\n${rest}` : ''}`;
        description.dispatchEvent(new Event('input', { bubbles: true }));
        description.focus({ preventScroll: true });
        description.setSelectionRange(stamp.length + 1, stamp.length + 1);
        description.scrollTop = 0;
      },
    },
    icon('calendar', 16),
    t('sheet.insertDateShort'),
  );
}
