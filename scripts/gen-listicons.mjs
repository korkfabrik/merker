// Erzeugt app/js/listicon-paths.js: die Symbole zur Auswahl für Listen (aus @mdi/js, wie in Home Assistant).
// Aufruf: node scripts/gen-listicons.mjs   (nach Änderung der Liste unten)
import fs from 'node:fs';
import * as mdi from '@mdi/js';

const NAMES = [
  'clipboard-list', 'format-list-checks', 'cart', 'basket', 'food-apple', 'silverware-fork-knife', 'home', 'sofa', 'broom',
  'washing-machine', 'wrench', 'hammer-screwdriver', 'toolbox', 'car', 'bike', 'flower', 'sprout', 'tree', 'paw',
  'baby-carriage', 'school', 'briefcase', 'laptop', 'email', 'phone', 'calendar', 'gift', 'party-popper', 'airplane',
  'bag-suitcase', 'medical-bag', 'pill', 'heart-pulse', 'dumbbell', 'book-open-variant', 'music', 'gamepad-variant', 'cash',
  'piggy-bank', 'file-document', 'lightbulb', 'star', 'account-group', 'flash',
];
const key = (name) => 'mdi' + name.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join('');
const entries = NAMES.map((name) => {
  const path = mdi[key(name)];
  if (!path) throw new Error(`Symbol fehlt: ${name}`);
  return `  'mdi:${name}': '${path}',`;
});
const out = `// Erzeugt von scripts/gen-listicons.mjs aus @mdi/js (Material Design Icons, Apache License 2.0). Nicht von Hand ändern.
// Symbole zur Auswahl für Listen, in dieser Reihenfolge angezeigt.
export const LIST_ICON_PATHS = {
${entries.join('\n')}
};
`;
fs.writeFileSync(new URL('../app/js/listicon-paths.js', import.meta.url), out);
console.log(`${NAMES.length} Symbole geschrieben`);
