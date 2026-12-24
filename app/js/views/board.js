// Ansicht "Nebeneinander" (große Displays): Listen als Spalten, je ein Feld zum schnellen Hinzufügen.
// Aufgaben lassen sich in eine andere Spalte ziehen (verschieben), mit der Maus oder nach kurzem Halten mit dem Finger.
import { h, emptyState } from '../ui.js';
import { t } from '../i18n.js';
import { listPath } from '../router.js';
import { sortByMode, isCompleted } from '../rules.js';
import { hueStyle, getHomeLayout, orderLists, getListSort } from '../settings.js';
import { shownIcon, iconElement } from '../listicons.js';
import { moveWithUndo, moveTargets, canMove, snoozeWithUndo } from '../actions.js';
import { isTemporaryUid } from '../repository.js';
import { attachBoardDrag } from '../boarddrag.js';
import { quickAddField } from '../quickadd.js';
import { itemRow } from './list.js';

let scrollLeft = 0;

export function renderBoard(root, ctx) {
  const { state, router } = ctx;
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
      const movable = canMove(state, list) && !isTemporaryUid(item.uid);
      const row = itemRow(item, list, ctx, now, { boardDrag: movable });
      if (movable) {
        attachBoardDrag(row, {
          canDrop: (id) => moveTargets(ctx.store.get(), list).some((entry) => entry.id === id),
          onDrop: (id) => moveWithUndo(ctx, list, item, { id }).catch(() => {}),
          onHold: list.features.update && list.features.dueDate ? () => snoozeWithUndo(ctx, list, item).catch(() => {}) : null,
          onEnd: ctx.rerender,
        });
      }
      return row;
    });
    const body = state.loaded[list.id] || !list.available
      ? rows.length ? h('ul', { class: 'plain-list items board-items' }, rows) : h('p', { class: 'board-empty' }, list.available ? t('board.empty') : t('home.unavailable'))
      : h('p', { class: 'board-empty' }, t('list.itemsLoading'));

    let add = null;
    if (list.available && list.features.create) {
      const field = quickAddField(ctx, list, 'board', 'board-add');
      add = field.form;
      if (field.input) focusInput = field.input;
    }

    return h('section', { class: 'board-col', style: hueStyle(list.id), 'data-list': list.id }, head, add, body);
  });

  const board = h('div', { class: 'board' }, columns);
  board.addEventListener('scroll', () => (scrollLeft = board.scrollLeft), { passive: true });
  root.append(board);
  board.scrollLeft = scrollLeft;
  focusInput?.focus({ preventScroll: true });
}
