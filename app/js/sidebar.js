// Große Displays (iPad quer, PC): Seitenleiste links mit Start, Woche, Suche, Nebeneinander und allen Listen.
// Auf schmalen Displays ist sie per CSS ausgeblendet.
import { h, icon } from './ui.js';
import { t } from './i18n.js';
import { listPath } from './router.js';
import { hueStyle, getHomeLayout, orderLists, getAppName } from './settings.js';
import { isOverdue, isCompleted } from './rules.js';
import { shownIcon, iconElement } from './listicons.js';
import { openNewList } from './newlist.js';

export const wideQuery = matchMedia('(min-width: 900px)');
export const isWide = () => wideQuery.matches;

const HOME = 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z';
const BOARD = 'M3 5v14h5V5zm7 0v14h4V5zm6 0v14h5V5z';
const SVG_NS = 'http://www.w3.org/2000/svg';
const pathIcon = (d) => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
};

export function renderSidebar(root, ctx) {
  const { state, router, route } = ctx;
  const now = new Date();
  const overdue = state.lists.reduce((sum, list) => sum + (state.items[list.id] ?? []).filter((item) => !isCompleted(item) && isOverdue(item, now)).length, 0);
  const activeList = ['list', 'item', 'listSettings'].includes(route.name) || (route.name === 'search' && route.id) ? route.id : null;
  const nav = (key, symbol, label, path, active, extra = null) =>
    h('button', { class: 'side-nav press', type: 'button', 'data-nav': key, 'aria-current': active ? 'page' : null, onclick: () => router.go(path) }, symbol, h('span', { class: 'side-label' }, label), extra);

  const layout = getHomeLayout();
  const lists = orderLists(state.lists, layout)
    .filter((list) => !layout.hidden.includes(list.id))
    .map((list) => {
      const symbol = shownIcon(list);
      const mark = symbol ? iconElement(symbol, 'list-icon side-icon') : h('span', { class: 'side-dot' });
      const count = list.available ? h('span', { class: 'side-count' }, String(list.open)) : null;
      const button = nav('list', mark, list.name, listPath(list.id), activeList === list.id, count);
      button.setAttribute('style', hueStyle(list.id));
      button.dataset.list = list.id;
      return button;
    });

  root.replaceChildren(
    h('div', { class: 'side-brand' }, getAppName()),
    nav('start', pathIcon(HOME), t('side.start'), '/', route.name === 'lists', overdue ? h('span', { class: 'side-badge', 'aria-label': t('home.overdueCount', { n: overdue }) }, String(overdue)) : null),
    nav('week', icon('calendar', 22), t('header.week'), '/woche', route.name === 'week'),
    nav('search', icon('search', 22), t('title.search'), '/suche', route.name === 'search' && !route.id),
    nav('board', pathIcon(BOARD), t('side.board'), '/nebeneinander', route.name === 'board'),
    h('div', { class: 'side-section' }, t('home.lists')),
    h('div', { class: 'side-lists' }, lists, h('button', { class: 'side-nav side-new press', type: 'button', onclick: () => openNewList(ctx) }, icon('plus', 22), h('span', { class: 'side-label' }, t('side.newList')))),
    nav('settings', icon('settings', 22), t('title.settings'), '/einstellungen', ['settings', 'settingsPage'].includes(route.name)),
  );
}
