// Feld zum schnellen Hinzufügen (große Displays: oben in der Liste und in jeder Spalte von "Nebeneinander").
// Enter legt die Aufgabe an, das Feld bleibt leer und behält den Fokus. Angefangener Text übersteht das Neuzeichnen.
import { h } from './ui.js';
import { t } from './i18n.js';
import { errorText } from './repository.js';

const drafts = new Map();

// Gibt das Formular zurück und das Feld, falls es nach dem Neuzeichnen den Fokus zurückbekommen soll.
export function quickAddField(ctx, list, key, className) {
  const { repo, toast } = ctx;
  const refocus = `${key}:${list.id}`;
  const input = h('input', { class: 'board-input', type: 'text', autocapitalize: 'none', enterkeyhint: 'enter', placeholder: t('board.add'), 'aria-label': t('board.addIn', { list: list.name }), 'data-refocus': refocus, value: drafts.get(refocus) ?? '' });
  input.addEventListener('input', () => drafts.set(refocus, input.value));
  const form = h('form', { class: className }, input);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const summary = input.value.trim();
    if (!summary) return;
    drafts.delete(refocus);
    input.value = '';
    repo.addItem(list.id, { summary }).catch((err) => {
      toast.show(t('toast.notSaved', { error: errorText(err) }), { error: true });
      drafts.set(refocus, summary);
      ctx.rerender();
    });
  });
  return { form, input: ctx.refocus === refocus ? input : null };
}
