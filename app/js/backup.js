// Einstellungen sichern und laden: eine JSON-Datei mit allem, was nur auf diesem Gerät gespeichert ist
// (Listenfarben, Sortierung, Startseite, Einkaufslisten, Aussehen, Wischen, Sprache).
// Nicht dabei: Anmeldung, gespeicherter Stand, Warteschlange, Zwischenspeicher. Bilder und Abteilungen der Einkaufsartikel liegen schon in Home Assistant.
// Ablage als Datei oder als Eintrag in der Liste "Merker config" in Home Assistant (in Merker unsichtbar).
import { APP_VERSION } from './version.js';

export const BACKUP_KEYS = [
  'merker.accent',
  'merker.accentCss',
  'merker.appName',
  'merker.compact',
  'merker.homeLayout',
  'merker.lang',
  'merker.lastTarget',
  'merker.listHues',
  'merker.listMarker',
  'merker.listSort',
  'merker.recentSearches',
  'merker.recents',
  'merker.shopColumns',
  'merker.shoppingLists',
  'merker.subDoneLast',
  'merker.swipe',
  'merker.swipeFarDelete',
  'merker.swipeLeft',
  'merker.theme',
];

export function exportSettings() {
  const settings = {};
  for (const key of BACKUP_KEYS) {
    try {
      const value = localStorage.getItem(key);
      if (value !== null) settings[key] = value;
    } catch {
      // Speicher gesperrt: Schlüssel fehlt in der Datei
    }
  }
  return { app: 'merker', version: APP_VERSION, exported: new Date().toISOString(), settings };
}

// Prüft die Datei. Gibt die übernehmbaren Einträge zurück oder null, wenn es keine Merker-Sicherung ist.
export function readBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || data.app !== 'merker' || !data.settings || typeof data.settings !== 'object') return null;
  const entries = Object.entries(data.settings).filter(([key, value]) => BACKUP_KEYS.includes(key) && typeof value === 'string');
  return { exported: typeof data.exported === 'string' ? data.exported : null, entries };
}

// Ersetzt die Einstellungen dieses Geräts durch die aus der Sicherung. Was in der Sicherung fehlt, geht auf die Vorgabe zurück.
export function importSettings(entries) {
  const incoming = new Map(entries);
  for (const key of BACKUP_KEYS) {
    try {
      if (incoming.has(key)) localStorage.setItem(key, incoming.get(key));
      else localStorage.removeItem(key);
    } catch {
      // ignorieren
    }
  }
}

export function backupFileName(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `merker-einstellungen-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
}

// Liste in Home Assistant für Sicherungen. Local To-do macht aus dem Namen "Merker config" die Entität todo.merker_config.
export const CONFIG_LIST_NAME = 'Merker config';
export const isConfigList = (entityId) => /^todo\.merker_config(_\d+)?$/.test(entityId);

// Zeitpunkt der neuesten Sicherung aus der Liste, die dieses Gerät schon kennt (selbst gesichert, geladen oder abgelehnt).
// Nur bei einer neueren fragt Merker beim Start nach.
const SEEN_KEY = 'merker.configSeen';
export function getConfigSeen() {
  try {
    return localStorage.getItem(SEEN_KEY) ?? '';
  } catch {
    return '';
  }
}
export function setConfigSeen(exported) {
  try {
    if (exported && exported > getConfigSeen()) localStorage.setItem(SEEN_KEY, exported);
  } catch {
    // ignorieren
  }
}

// Einträge der Liste: neueste zuerst, nur gültige Sicherungen
export function configBackups(items) {
  return items
    .map((item) => ({ item, backup: readBackup(item.description ?? '') }))
    .filter((entry) => entry.backup && entry.backup.exported)
    .sort((a, b) => (a.backup.exported < b.backup.exported ? 1 : -1));
}

// Kurzes Datum mit Uhrzeit für Sicherungen, zum Beispiel 15.12.2026, 16:26
export function backupDate(iso, locale) {
  const when = new Date(iso);
  return Number.isNaN(when.getTime()) ? String(iso) : when.toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
