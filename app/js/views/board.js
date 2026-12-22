// Ansicht "Nebeneinander" (große Displays): Listen als Spalten, je ein Feld zum schnellen Hinzufügen.
// Mit der Maus lassen sich Aufgaben in eine andere Spalte ziehen (verschieben).
import { h, emptyState } from '../ui.js';
import { t } from '../i18n.js';
import { listPath } from '../router.js';
import { sortByMode, isCompleted } from '../rules.js';
import { hueStyle, getHomeLayout, orderLists, getListSort } from '../settings.js';
import { shownIcon, iconElement } from '../listicons.js';
import { moveWithUndo, moveTargets } from '../actions.js';
import { errorText } from '../repository.js';
import { itemRow } from './list.js';

const drafts = new Map(); // angefangener Text je Spalte, übersteht das Neuzeichnen
let scrollLeft = 0;
let dragging = null; // { list, item } während des Ziehens
const finePointer = matchMedia('(pointer: fine)');

export function renderBoard(root, ctx) {
  const { state, router, repo, toast } = ctx;
  const layout = getHomeLayout();
  const lists = orderLists(state.lists, layout).filter((list) => !layout.hidden.includes(list.id));
  if (lists.length === 0) {
    root.append(emptyState(state.status === 'online' ? t('home.noLists') : t('home.listsLoading')));
    return;
  }
  const now = new Date();
  let focusInput = null;
  const columns = lists.map((list) => {
    const open = (state.items[list.id] ?? []).filter((item) => !isCompleted(item));
    const items = sortByMode(open, getListSort(list.id));
    const symbol = shownIcon(list);
    const head = h(
      'button',
      { class: 'board-head press', type: 'button', onclick: () => router.go(listPath(list.id)) },
      symbol ? iconElement(symbol, 'list-icon board-icon') : h('span', { class: 'side-dot' }),
      h('span', { class: 'board-name' }, list.name),
      h('span', { class: 'board-count' }, String(open.length)),
    );
    const rows = items.map((item) => {
      const row = itemRow(item, list, ctx, now);
      if (finePointer.matches && list.features.remove && !String(item.uid).startsWith('tmp-')) {
        row.draggable = true;
        row.addEventListener('dragstart', (event) => {
          dragging = { list, item };
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', item.summary);
          row.classList.add('board-dragging');
        });
        row.addEventListener('dragend', () => {
          dragging = null;
          row.classList.remove('board-dragging');
          root.querySelectorAll('.board-drop').forEach((el) => el.classList.remove('board-drop'));
        });
      }
      return row;
    });
    const body = state.loaded[list.id] || !list.available
      ? rows.length ? h('ul', { class: 'plain-list items board-items' }, rows) : h('p', { class: 'board-empty' }, list.available ? t('board.empty') : t('home.unavailable'))
      : h('p', { class: 'board-empty' }, t('list.itemsLoading'));

    let add = null;
    if (list.available && list.features.create) {
      const input = h('input', { class: 'board-input', type: 'text', autocapitalize: 'none', enterkeyhint: 'enter', placeholder: t('board.add'), 'aria-label': t('board.addIn', { list: list.name }), 'data-refocus': `board:${list.id}`, value: drafts.get(list.id) ?? '' });
      input.addEventListener('input', () => drafts.set(list.id, input.value));
      add = h('form', { class: 'board-add' }, input);
      add.addEventListener('submit', (event) => {
        event.preventDefault();
        const summary = input.value.trim();
        if (!summary) return;
        drafts.delete(list.id);
        input.value = '';
        repo.addItem(list.id, { summary }).catch((err) => {
          toast.show(t('toast.notSaved', { error: errorText(err) }), { error: true });
          drafts.set(list.id, summary);
          ctx.rerender();
        });
      });
      if (ctx.refocus === `board:${list.id}`) focusInput = input;
    }

    const column = h('section', { class: 'board-col', style: hueStyle(list.id), 'data-list': list.id }, head, add, body);
    const canDrop = () => dragging && dragging.list.id !== list.id && moveTargets(state, dragging.list).some((entry) => entry.id === list.id);
    column.addEventListener('dragover', (event) => {
      if (!canDrop()) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      column.classList.add('board-drop');
    });
    column.addEventListener('dragleave', (event) => {
      if (!column.contains(event.relatedTarget)) column.classList.remove('board-drop');
    });
    column.addEventListener('drop', (event) => {
      if (!canDrop()) return;
      event.preventDefault();
      column.classList.remove('board-drop');
      const { list: from, item } = dragging;
      dragging = null;
      moveWithUndo(ctx, from, item, list).catch(() => {});
    });
    return column;
  });

  const board = h('div', { class: 'board' }, columns);
  board.addEventListener('scroll', () => (scrollLeft = board.scrollLeft), { passive: true });
  root.append(board);
  board.scrollLeft = scrollLeft;
  focusInput?.focus({ preventScroll: true });
}
