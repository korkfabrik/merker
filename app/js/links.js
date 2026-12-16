// Findet Links, E-Mail-Adressen und Telefonnummern in einem Text. Daraus macht der Dialog antippbare Knöpfe.
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const MAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE_RE = /(?<![\w@./-])(?:\+|00)?\d[\d ()/.-]{5,}\d(?![\w@])/g;

const cleanUrl = (raw) => raw.replace(/[.,;:!?)\]}]+$/, '');

function shortUrl(url) {
  const text = url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
  return text.length > 30 ? `${text.slice(0, 29)}…` : text;
}

// Alle Treffer mit Stelle im Text: erst Links, dann E-Mail-Adressen und Telefonnummern außerhalb davon
function linkMatches(text) {
  const found = [];
  const free = (start, end) => !found.some((entry) => start < entry.end && end > entry.start);
  for (const match of text.matchAll(URL_RE)) {
    const url = cleanUrl(match[0]);
    found.push({ start: match.index, end: match.index + url.length, raw: url, link: { kind: 'url', label: shortUrl(url), href: /^www\./i.test(url) ? `https://${url}` : url } });
  }
  for (const match of text.matchAll(MAIL_RE)) {
    const end = match.index + match[0].length;
    if (free(match.index, end)) found.push({ start: match.index, end, raw: match[0], link: { kind: 'mail', label: match[0], href: `mailto:${match[0]}` } });
  }
  for (const match of text.matchAll(PHONE_RE)) {
    const raw = match[0];
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) continue;
    if (!/^(\+|0)/.test(raw)) continue; // Nummern beginnen mit +, 00 oder 0
    if (/^\d{4}-\d{2}-\d{2}/.test(raw) || /^\d{1,2}\.\d{1,2}\./.test(raw)) continue; // Datum
    const end = match.index + raw.length;
    if (free(match.index, end)) found.push({ start: match.index, end, raw, link: { kind: 'tel', label: raw, href: `tel:${raw.replace(/[^\d+]/g, '').replace(/^00/, '+')}` } });
  }
  return found.sort((a, b) => a.start - b.start);
}

// Für die Knöpfe im Dialog: jeder Link einmal, in der Reihenfolge Links, E-Mail, Telefon
export function findLinks(text) {
  const out = [];
  const seen = new Set();
  const order = { url: 0, mail: 1, tel: 2 };
  for (const { link } of linkMatches(String(text ?? '')).sort((a, b) => order[a.link.kind] - order[b.link.kind] || a.start - b.start)) {
    if (seen.has(link.href)) continue;
    seen.add(link.href);
    out.push(link);
  }
  return out;
}

// Für Fließtext (Vorschau in der Liste): Teile ohne Link als { text }, Links als { text, link }. Lange Adressen gekürzt.
export function splitLinks(text) {
  const value = String(text ?? '');
  const parts = [];
  let at = 0;
  for (const entry of linkMatches(value)) {
    if (entry.start > at) parts.push({ text: value.slice(at, entry.start) });
    parts.push({ text: entry.link.kind === 'url' ? entry.link.label : entry.raw, link: entry.link });
    at = entry.end;
  }
  if (at < value.length) parts.push({ text: value.slice(at) });
  return parts;
}

export const LINK_ICONS = { url: '🔗', mail: '✉️', tel: '📞' };
