# Merker aus GitHub nach Home Assistant holen

Einmal einrichten. Danach meldet HA jeden neuen Commit auf `main` aufs Handy und holt die neueste Version nach `/config/www/merker`, sobald du auf "Installieren" tippst. Die App zeigt dann von selbst "Version … verfügbar" mit "Neu laden".

Du brauchst Zugriff auf die Dateien in `/config`, zum Beispiel mit dem Add-on "File editor" oder "Studio Code Server". Das Repository muss öffentlich sein (sonst siehe "Privates Repository" unten).

## 1. Skript ablegen

Im Ordner `/config` einen Ordner `scripts` anlegen (falls noch nicht da). Darin die Datei `merker_update.sh` anlegen und den Inhalt von `ha/merker_update.sh` aus diesem Repository hineinkopieren (auf GitHub die Datei öffnen, "Raw", alles kopieren). Dieses Skript aktualisiert sich nicht selbst. Ändert es sich hier, die Datei in HA noch einmal ersetzen. Oben steht `REPO="korkfabrik/merker"`. Bei einem anderen Repository-Namen dort anpassen.

Der Ordner `/config/www` wird beim ersten Lauf angelegt, falls es ihn noch nicht gibt.

## 2. configuration.yaml

In `/config/configuration.yaml` ergänzen. `shell_command:` steht ganz links, die Zeile darunter mit zwei Leerzeichen. Gibt es `shell_command:` schon, nur die zweite Zeile darunter setzen:

```yaml
shell_command:
  merker_update: "sh /config/scripts/merker_update.sh"
```

Danach Entwicklerwerkzeuge → YAML → "Konfiguration prüfen", dann "Neu starten". Neu laden reicht nicht.

Test: Entwicklerwerkzeuge → Aktionen → `shell_command.merker_update` → "Aktion ausführen". Die Antwort muss `returncode: 0` und `stdout: Merker x.y.z installiert` enthalten.

## 3. Skript "Merker aktualisieren"

Einstellungen → Automatisierungen & Szenen → Reiter **Skripte** (nicht Automatisierungen) → "Skript hinzufügen" → "Neues Skript erstellen" → ⋮ → "In YAML bearbeiten", alles ersetzen durch:

```yaml
alias: Merker aktualisieren
mode: single
sequence:
  - action: shell_command.merker_update
    response_variable: result
    continue_on_error: true
  - action: notify.mobile_app_DEIN_HANDY
    data:
      title: Merker
      message: >-
        {% if result is defined and result.returncode == 0 %}✅ {{ result.stdout }}
        {% else %}⚠️ Update fehlgeschlagen: {{ (result.stderr or result.stdout) if result is defined else 'keine Antwort' }}{% endif %}
```

`DEIN_HANDY` durch den Namen deines Handys ersetzen (Entwicklerwerkzeuge → Aktionen, Suche nach `mobile_app`). Ohne Nachricht den zweiten Schritt (`notify…`) löschen.

Speichern. Die Entität heißt `script.merker_aktualisieren` und lässt sich als Knopf aufs Dashboard legen.

## 4. GitHub-Integration

Einstellungen → Geräte & Dienste → "Integration hinzufügen" → **GitHub**. Den angezeigten Code unter `github.com/login/device` eingeben. Danach bei der Integration "Konfigurieren" und `korkfabrik/merker` als Repository auswählen.

Es entsteht ein Gerät "korkfabrik/merker" mit dem Sensor "Letzter Commit" (zeigt die Nachricht des letzten Commits auf `main`). Seine Entitäts-ID steht nach Antippen unter dem Zahnrad.

## 5. Automation: neue Version melden

Reiter **Automatisierungen** → Neue Automation → ⋮ → "In YAML bearbeiten". `entity_id` durch die ID aus Schritt 4 ersetzen und `DEIN_HANDY` durch den Namen deines Handys ersetzen (Entwicklerwerkzeuge → Aktionen, Suche nach `mobile_app`):

```yaml
alias: "Merker: neue Version melden"
description: Meldet neue Commits auf main. Installiert wird erst nach Tipp auf "Installieren".
triggers:
  - trigger: state
    id: neu
    entity_id: sensor.DEINE_ENTITAETS_ID
    attribute: sha
  - trigger: event
    id: installieren
    event_type: mobile_app_notification_action
    event_data:
      action: MERKER_INSTALLIEREN
conditions: []
actions:
  - choose:
      - conditions:
          - condition: trigger
            id: neu
          - condition: template
            value_template: >-
              {{ trigger.from_state is not none and trigger.to_state is not none
                 and trigger.from_state.state not in ['unknown', 'unavailable']
                 and trigger.to_state.state not in ['unknown', 'unavailable'] }}
        sequence:
          - action: notify.mobile_app_DEIN_HANDY
            data:
              title: Merker
              message: "Neuer Stand auf GitHub: {{ trigger.to_state.state | truncate(120) }}"
              data:
                tag: merker_update
                actions:
                  - action: MERKER_INSTALLIEREN
                    title: Installieren
                  - action: URI
                    title: Ansehen
                    uri: https://github.com/korkfabrik/merker/commits/main
      - conditions:
          - condition: trigger
            id: installieren
        sequence:
          - action: script.merker_aktualisieren
mode: queued
```

Die Nachricht hat zwei Knöpfe: "Ansehen" öffnet die Änderungen auf GitHub, "Installieren" startet das Skript aus Schritt 3. Ohne Tipp ändert sich nichts. Installiert wird immer der neueste Stand von `main`.

Warum nicht von selbst: Die App läuft unter der Adresse deines Home Assistant und hat dort deine Anmeldung. Käme jemand an das GitHub-Konto, landete fremder Code sonst ohne dein Zutun in deinem Home Assistant.

Gibt es noch die alte Automation "Merker bei neuem Commit aktualisieren", dort das ganze YAML durch dieses hier ersetzen. Sonst installiert sie weiter von selbst.

Hat der Sensor kein Attribut `sha`, die Zeile `attribute: sha` löschen. Dann löst eine neue Commit-Nachricht aus.

Die Integration fragt GitHub regelmäßig ab. Die Nachricht kommt deshalb einige Minuten nach dem Push. Ob die Automation gelaufen ist: Automation öffnen → ⋮ → "Traces".

## Privates Repository

Ist das Repository privat, braucht das Skript einen Token mit Leserecht: GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token. Repository access: nur dieses Repository. Permissions: Contents = Read-only. Den Token als einzige Zeile in `/config/.merker_github_token` schreiben. Die GitHub-Integration sieht ein privates Repository nicht. Dann statt Schritt 4 und 5 das Skript von Hand starten.

## Fehler

- "Version passt nicht": Auf `main` stimmen die Nummern in `version.js` und `sw.js` nicht überein. Die installierte App bleibt, wie sie war.
- "Not a valid option at sequence": YAML eines Skripts im Automations-Editor eingefügt. Reiter **Skripte** nehmen.
- "Not a valid icon": Zeile `icon:` löschen oder ein Symbol im visuellen Editor wählen.
- `shell_command.merker_update` fehlt bei den Aktionen: Neustart nach Schritt 2 vergessen oder Einrückung in `configuration.yaml` falsch.
- `curl: (22) ... 404`: Repository privat und kein gültiger Token, oder `REPO` falsch geschrieben.

## Zurück zur vorigen Version

Die vorige Version liegt nach jedem Update unter `/config/merker_backup`. Läuft das Skript noch einmal, ohne dass es etwas Neues gibt, meldet es "ist schon installiert" und lässt die Sicherung in Ruhe. Zurück: Ordner `/config/www/merker` löschen und `/config/merker_backup` dorthin umbenennen.
