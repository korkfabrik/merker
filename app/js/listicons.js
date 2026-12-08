// Symbole für Listen (Material Design Icons wie in Home Assistant). 44 sind eingebaut und stehen zur Auswahl.
// Jedes andere Symbol, das in HA für eine Liste eingestellt ist, holt Merker aus den Symboldateien des HA-Frontends
// (/static/mdi, gleiche Adresse wie Merker) und merkt es sich auf dem Gerät, damit es auch ohne Netz da ist.
// Klappt das nicht (anderer Aufbau in einer neuen HA-Version, kein Netz), bleibt der farbige Punkt.
import { LIST_ICON_PATHS } from './listicon-paths.js';
import { getListMarker } from './settings.js';

export const LIST_ICON_NAMES = Object.keys(LIST_ICON_PATHS);
const CACHE_KEY = 'merker.iconCache';
const SVG_NS = 'http://www.w3.org/2000/svg';

function readCache() {
  try {
    const value = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}
const cache = readCache();
const loading = new Map();
let metadata = null;

const knownPath = (name) => LIST_ICON_PATHS[name] ?? cache[name] ?? null;

// Symbol aus den Dateien des HA-Frontends: iconMetadata.json nennt die Teildateien und ab welchem Namen sie gelten.
async function fetchFromHa(name) {
  if (!/^mdi:[a-z0-9-]+$/.test(name)) return null;
  const bare = name.slice(4);
  metadata ??= fetch('/static/mdi/iconMetadata.json')
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null);
  const meta = await metadata;
  if (!Array.isArray(meta?.parts) || meta.parts.length === 0) return null;
  let file = meta.parts[0].file;
  for (const part of meta.parts) {
    if (part.start !== undefined && bare < part.start) break;
    file = part.file;
  }
  const chunk = await fetch(`/static/mdi/${file}.json`)
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null);
  return typeof chunk?.[bare] === 'string' ? chunk[bare] : null;
}

function loadPath(name) {
  const known = knownPath(name);
  if (known) return Promise.resolve(known);
  if (!loading.has(name)) {
    loading.set(
      name,
      fetchFromHa(name).then((path) => {
        if (path) {
          cache[name] = path;
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
          } catch {
            // ohne Speicher nur bis zum Neustart
          }
        } else {
          loading.delete(name); // später noch einmal versuchen
        }
        return path;
      }),
    );
  }
  return loading.get(name);
}

// Symbol als Element (in der Listenfarbe über currentColor). Noch unbekannt: wird nachgeladen.
// Lässt es sich nicht laden, wird daraus der farbige Punkt (Klasse is-dot).
export function iconElement(name, className = 'list-icon') {
  const el = document.createElement('span');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('fill', 'currentColor');
  svg.append(path);
  el.append(svg);
  const known = knownPath(name);
  if (known) path.setAttribute('d', known);
  else
    loadPath(name).then((loaded) => {
      if (loaded) path.setAttribute('d', loaded);
      else el.classList.add('is-dot');
    });
  return el;
}

// Symbol einer Liste, wenn in den Einstellungen "Symbol" statt "Punkt" gewählt ist und die Liste eins hat
export const shownIcon = (list) => (getListMarker() === 'icon' && list?.icon ? list.icon : null);
