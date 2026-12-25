// Bearbeiten-Dialog (Bottom Sheet) für einen Eintrag. Eigene Adresse: #/liste/<entity>/<uid>.
// Das Sheet wird nur einmal gebaut. Spätere Änderungen im Store zeichnen es nicht neu, getippter Text bleibt erhalten.
import { h, icon, tabThroughFields, keepTyping, keepKeyboard } from './ui.js';
import { stripPrio, isPrio, withPrio, parseDue, dueValue, withTimeOf, isCompleted, parseChecklist, splitChecklist, joinChecklist, toggleChecklistLine, addChecklistLine, setChecklistText, removeLine, insertLine, moveChecklistLine, moveChecklistLineToEnd, getRecurrence, stripRecurrence, setRecurrence, RECURRENCES, recurrenceLabel } from './rules.js';
import { attachReorder } from './reorder.js';
import { recurrenceButton } from './recurfield.js';
import { attachSwipe } from './swipe.js';
import { quickDates, dateStampButton } from './quickdates.js';
import { itemAsText, shareOrCopy } from './share.js';
import { findLinks, LINK_ICONS } from './links.js';
import { errorText } from './repository.js';
import { hueStyle, getSubDoneLast } from './settings.js';
import { completeWithUndo, deleteWithUndo, moveWithUndo, canMove, duplicateWithUndo } from './actions.js';
import { t } from './i18n.js';
import { isWide, wideQuery } from './sidebar.js';

export class ItemSheet {
  #root = null;
  #key = null;
  #leaving = false;
  #moving = false;
  #missingKey = null;
  #edited = null; // liefert Liste, Aufgabe und Felder des offenen Dialogs
  // Escape schließt nur den obersten Dialog (eine Auswahl darüber schließt sich selbst)
  #onKey = (event) => {
    if (event.key !== 'Escape') return;
    const roots = document.querySelectorAll('.sheet-root');
    if (roots[roots.length - 1] !== this.#root) return;
    this.#leave();
  };

  constructor({ router, repo, toast, store }) {
    this.store = store;
    this.router = router;
    this.repo = repo;
    this.toast = toast;
    wideQuery.addEventListener('change', () => this.#root?.classList.toggle('side', this.#side()));
  }

  // base: Ansicht unter dem Dialog. Aus "Nebeneinander" öffnet die Aufgabe als Fenster in der Mitte, sonst rechts als Spalte.
  #popup = false;
  #side = () => isWide() && !this.#popup;

  sync(route, state, base = null) {
    if (route.name === 'item' && !this.#root) this.#popup = base === 'board';
    if (route.name !== 'item') {
      this.#autosave(state);
      this.#close();
      return;
    }
    const key = `${route.id}\u0000${route.uid}`;
    const list = state.lists.find((entry) => entry.id === route.id);
    if (!list || !state.loaded[route.id]) return; // Daten sind noch nicht da
    const item = (state.items[route.id] ?? []).find((entry) => entry.uid === route.uid);

    if (this.#key === key) {
      // Der Eintrag verschwindet, während das Sheet offen ist (zum Beispiel in HA gelöscht).
      if (!item && !this.#leaving) {
        if (!this.#moving) this.toast.show(t('sheet.goneRemote'));
        this.#leave();
      }
      return;
    }
    this.#autosave(state);
    if (!item || !list.features.update) {
      if (this.#missingKey !== key) {
        this.#missingKey = key;
        this.toast.show(t('sheet.notFound'));
        this.router.up();
      }
      return;
    }
    this.#open(list, item, key);
  }

  #leave() {
    if (this.#leaving) return;
    this.#leaving = true;
    this.router.up();
  }

  #close() {
    if (!this.#root) return;
    document.removeEventListener('keydown', this.#onKey);
    this.#root.remove();
    this.#root = null;
    this.#key = null;
    this.#edited = null;
    this.#leaving = false;
  }

  // Spalte rechts: wechselt man einfach zu einer anderen Aufgabe oder Ansicht, werden Änderungen gespeichert, mit Rückgängig.
  // X, Escape und Löschen gehen über #leave und verwerfen wie bisher. Fenster (Handy, "Nebeneinander") auch.
  #autosave(state) {
    if (!this.#edited || this.#leaving || !this.#root?.classList.contains('side')) return;
    const { list, item, fields } = this.#edited();
    this.#edited = null;
    // Verglichen wird mit dem aktuellen Stand: Unteraufgaben sind schon gespeichert, die Aufgabe kann inzwischen weg sein.
    const current = state.items[list.id]?.find((entry) => entry.uid === item.uid);
    if (!current) return;
    const changes = this.#changes(item, fields, true);
    const same = { summary: current.summary, description: current.description || null, due: dueValue(current.due) };
    const previous = {};
    for (const key of Object.keys(changes)) {
      if (changes[key] === same[key]) delete changes[key];
      else previous[key] = same[key];
    }
    const completed = fields.done ? fields.done.getAttribute('aria-pressed') === 'true' : isCompleted(item);
    const statusChanged = completed !== isCompleted(item) && completed !== isCompleted(current);
    const changed = Object.keys(changes).length > 0;
    if (!changed && !statusChanged) return;
    // Erst nach dem laufenden Zeichnen: Speichern ändert den Stand und zeichnet selbst neu
    queueMicrotask(async () => {
      try {
        const saving = changed ? this.repo.updateItem(list.id, item.uid, changes) : null;
        if (changed && !statusChanged) {
          this.toast.show(t('toast.savedNamed', { name: stripPrio(changes.summary ?? current.summary) }), {
            oneLine: true,
            actionLabel: t('common.undo'),
            onAction: () => this.repo.updateItem(list.id, item.uid, previous).catch((err) => this.toast.show(t('toast.notRestored', { error: errorText(err) }), { error: true })),
          });
        }
        await saving;
        if (statusChanged) await completeWithUndo(this, list, { ...current, ...changes }, completed);
      } catch (err) {
        this.#fail(err);
      }
    });
  }

  #fail(err) {
    this.toast.show(t('toast.notSaved', { error: errorText(err) }), { error: true });
  }

  #open(list, item, key) {
    // Auf großen Displays steht der Dialog als Spalte rechts. Wechselt man von Aufgabe zu Aufgabe, ohne neues Hereinschieben.
    const switching = Boolean(this.#root) && this.#side();
    this.#close();
    this.#key = key;
    this.#missingKey = null;
    this.#leaving = false;
    const { features } = list;
    const originalDue = parseDue(item.due)?.date ?? '';

    // Eigener autocomplete-Wert: Chrome hält "Titel" sonst für die Anrede einer Adresse und bietet Adressen und Passwörter an.
    // autocomplete="off" schaltet auf Android die Wortvorschläge ab, deshalb nicht.
    const title = h('input', { class: 'field-input', name: 'title', id: 'sheet-title', type: 'text', autocapitalize: 'none', value: stripPrio(item.summary), enterkeyhint: 'done', autocomplete: 'merker-task-title' });
    const prio = h('button', { class: 'label-btn prio-toggle press', type: 'button', name: 'prio', 'aria-pressed': String(isPrio(item.summary)), 'aria-label': t('item.prioToggle') }, h('span', { 'aria-hidden': 'true' }, '❗'), t('item.prio'));
    // Wer gerade im Titel oder in der Beschreibung tippt, behält die Tastatur. Sonst öffnet sich keine.
    const backToTyping = keepTyping(prio);
    prio.addEventListener('click', () => {
      prio.setAttribute('aria-pressed', String(prio.getAttribute('aria-pressed') !== 'true'));
      backToTyping();
    });
    const description = features.description
      ? h('textarea', { class: 'field-input', name: 'description', rows: '3' })
      : null;
    // Die Zeile "🔁 …" steht nicht im Textfeld, sondern als Auswahl "Wiederholen". Gespeichert wird sie wieder in der Beschreibung.
    const storedRecurrence = getRecurrence(item.description);
    const withStoredRecurrence = (text) => setRecurrence(text, storedRecurrence);
    // Unteraufgaben stehen ebenfalls nicht im Textfeld, sondern als Kästchen darüber. body hält die ganze Beschreibung
    // (ohne Wiederholung), das Textfeld nur den freien Text. Beim Speichern wird beides wieder zusammengesetzt.
    let body = stripRecurrence(item.description ?? '');
    if (description) description.value = splitChecklist(body).text;
    // Ganze Beschreibung aus Textfeld und Unteraufgaben. Unverändertes Textfeld: body bleibt wie er ist (keine unnötige Änderung).
    const currentDescription = () => (description.value === splitChecklist(body).text ? body : joinChecklist(description.value, splitChecklist(body).checklist));
    if (description) description.id = 'sheet-description';
    const dateStamp = description ? dateStampButton(description) : null;
    const due = features.dueDate ? h('input', { class: 'field-input', name: 'due', type: 'date', value: originalDue }) : null;

    // Unteraufgaben: Kästchen aus den Zeilen "- [ ] ..." der Beschreibung. Antippen speichert sofort.
    const checklistBox = description ? h('div', { class: 'checklist-box' }) : null;
    let subsOpen = false;
    const subButton = description
      ? h(
          'button',
          {
            class: 'label-btn press',
            type: 'button',
            onclick: () => {
              subsOpen = true;
              renderChecklist();
              addInput.focus({ preventScroll: true });
            },
          },
          icon('plus', 16),
          t('sheet.subtaskButton'),
        )
      : null;
    // Neue Unteraufgaben sofort speichern, zusammen mit dem freien Text, wie er gerade im Textfeld steht.
    // redraw = false: die Anzeige ist schon passend geändert (zum Beispiel eine Zeile nach dem Bearbeiten), nicht alles neu zeichnen
    const persistDescription = (next, redraw = true) => {
      const previous = body;
      body = joinChecklist(description.value, splitChecklist(next).checklist);
      if (redraw) renderChecklist();
      const stored = withStoredRecurrence(body).trim() || null;
      this.repo.updateItem(list.id, item.uid, { description: stored }).then(
        () => (item = { ...item, description: stored }),
        (err) => {
          body = previous;
          renderChecklist();
          this.#fail(err);
        },
      );
    };
    const addInput = h('input', { class: 'field-input check-add-input', type: 'text', placeholder: t('sheet.addSubtask'), enterkeyhint: 'enter', 'aria-label': t('sheet.addSubtask') });
    const addNow = () => {
      const text = addInput.value.trim();
      if (!text) return;
      addInput.value = '';
      persistDescription(addChecklistLine(body, text));
      // Neu zeichnen nimmt das Feld kurz aus dem Dialog: Fokus zurück, damit gleich die nächste Unteraufgabe folgen kann
      addInput.focus({ preventScroll: true });
    };
    addInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        addNow();
      }
    });
    // Nach links wischen löscht die Unteraufgabe. Rückgängig setzt dieselbe Zeile an dieselbe Stelle zurück.
    const removeSub = (entry) => {
      const { text, line } = removeLine(body, entry.index);
      persistDescription(text);
      this.toast.show(t('sheet.subtaskDeleted'), {
        actionLabel: t('common.undo'),
        onAction: () => {
          const stored = this.store.get().items[list.id]?.find((candidate) => candidate.uid === item.uid)?.description;
          const next = insertLine(stored != null ? stripRecurrence(stored) : body, entry.index, line);
          if (this.#key === key) persistDescription(next);
          else this.repo.updateItem(list.id, item.uid, { description: withStoredRecurrence(next).trim() || null }).catch((err) => this.#fail(err));
        },
      });
    };
    function renderChecklist() {
      if (!checklistBox) return;
      const { items, total, done } = parseChecklist(body);
      const rows = items.map((entry) => {
        const button = h(
          'button',
          {
            class: 'check-row' + (entry.checked ? ' is-checked' : ''),
            type: 'button',
            role: 'checkbox',
            'aria-checked': String(entry.checked),
            onclick: () => {
              let next = toggleChecklistLine(body, entry.index);
              if (!entry.checked && getSubDoneLast()) next = moveChecklistLineToEnd(next, entry.index);
              persistDescription(next);
            },
          },
          h('span', { class: 'check-box', 'aria-hidden': 'true' }),
          h('span', { class: 'check-text' }, entry.text),
        );
        const line = h('div', { class: 'sub-line' }, button);
        const pencil = h('button', { class: 'sub-edit press', type: 'button', 'aria-label': t('sheet.editSubtask', { text: entry.text }) }, icon('edit', 20));
        pencil.addEventListener('click', () => {
          const input = h('input', { class: 'field-input sub-edit-input', type: 'text', value: entry.text, enterkeyhint: 'done', 'aria-label': t('sheet.subtask') });
          const before = [...line.childNodes];
          let finished = false;
          // Beim Verlassen per Tipp nur diese Zeile zurücksetzen: Neu zeichnen würde den Tipp auf eine andere Unteraufgabe verschlucken
          const finish = (save, redraw = true) => {
            if (finished) return;
            finished = true;
            const text = input.value.trim();
            const changed = save && text && text !== entry.text;
            if (redraw) {
              if (changed) persistDescription(setChecklistText(body, entry.index, text));
              else renderChecklist();
              return;
            }
            if (changed) {
              persistDescription(setChecklistText(body, entry.index, text), false);
              entry.text = text;
              button.querySelector('.check-text').textContent = text;
            }
            line.replaceChildren(...before);
          };
          input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              finish(true);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              finish(false);
            }
          });
          input.addEventListener('blur', () => finish(true, false));
          line.replaceChildren(input);
          input.focus();
          input.select();
        });
        line.append(pencil);
        // Griff zum Umsortieren, ab zwei Unteraufgaben
        // Links, damit Wischen nach links von rechts aus nicht auf dem Griff startet
        if (total > 1) line.prepend(h('span', { class: 'drag-handle sub-handle', role: 'button', 'aria-label': t('sheet.reorderSubtask', { text: entry.text }) }, icon('drag', 22)));
        const wrap = h('li', { class: 'swipe sub-swipe', 'data-uid': String(entry.index) }, line);
        attachSwipe(wrap, line, { onLeft: () => removeSub(entry) });
        return wrap;
      });
      const subList = h('ul', { class: 'plain-list sub-list' }, rows);
      attachReorder(subList, () => checklistBox.closest('.sheet'), (uid, previousUid) =>
        persistDescription(moveChecklistLine(body, Number(uid), previousUid === null ? null : Number(previousUid))),
      );
      // Ohne Unteraufgaben bleibt der Bereich zu, bis "+ Unteraufgabe" angetippt wird
      checklistBox.hidden = total === 0 && !subsOpen;
      if (subButton) subButton.hidden = !checklistBox.hidden;
      checklistBox.replaceChildren(
        h('span', { class: 'field-label' }, total ? t('sheet.subtasksCount', { done, total }) : t('sheet.subtasks')),
        subList,
        h('div', { class: 'check-add' }, addInput, h('button', { class: 'btn press', type: 'button', onclick: addNow }, t('sheet.addSubtaskButton'))),
      );
    }
    renderChecklist();

    // Links, Adressen und Nummern aus Titel und Beschreibung als antippbare Knöpfe.
    const linkBox = h('div', { class: 'link-chips', role: 'group', 'aria-label': t('sheet.links'), hidden: true });
    const renderLinks = () => {
      const found = findLinks(`${title.value}\n${description ? currentDescription() : ''}`);
      linkBox.replaceChildren(
        ...found.map((entry) =>
          h(
            'a',
            { class: 'link-chip press', href: entry.href, ...(entry.kind === 'url' ? { target: '_blank', rel: 'noopener noreferrer' } : {}) },
            h('span', { 'aria-hidden': 'true' }, LINK_ICONS[entry.kind]),
            entry.label,
          ),
        ),
      );
      linkBox.hidden = found.length === 0;
    };
    renderLinks();
    title.addEventListener('input', renderLinks);
    description?.addEventListener('input', renderLinks);

    const save = h('button', { class: 'btn btn-primary btn-compact press', type: 'submit' }, t('sheet.save'));
    // Wiederholen nur mit Datum und Beschreibung (die Wiederholung steht in der Beschreibung)
    const recurrence = description && due ? recurrenceButton(storedRecurrence) : null;
    // Oben links der Abhak-Kreis wie in der Liste, rechts Speichern. Der Kreis schaltet nur um, erst Speichern übernimmt ihn.
    // Unten links Löschen, rechts Verschieben, Duplizieren, Teilen.
    const done = features.update
      ? h('button', {
          class: 'sheet-check press',
          type: 'button',
          'aria-label': t('item.markDone'),
          title: t('item.markDone'),
          'aria-pressed': String(isCompleted(item)),
          onclick: () => done.setAttribute('aria-pressed', String(done.getAttribute('aria-pressed') !== 'true')),
        })
      : null;
    const right = [];
    if (canMove(this.store.get(), list)) {
      right.push(h('button', { class: 'btn btn-icon press', type: 'button', 'aria-label': t('sheet.move'), title: t('sheet.move'), onclick: () => this.#move(list, item) }, icon('move', 22)));
    }
    if (features.create) {
      right.push(h('button', { class: 'btn btn-icon press', type: 'button', 'aria-label': t('sheet.duplicate'), title: t('sheet.duplicate'), onclick: () => this.#duplicate(list, item) }, icon('copy', 22)));
    }
    right.push(h('button', { class: 'btn btn-icon press', type: 'button', 'aria-label': t('sheet.share'), title: t('sheet.share'), onclick: () => shareOrCopy({ title: item.summary, text: itemAsText(item), toast: this.toast, copiedText: t('share.itemCopied') }) }, icon('share', 22)));
    const actions = [];
    if (features.remove) {
      actions.push(h('button', { class: 'btn btn-icon btn-danger press', type: 'button', 'aria-label': t('sheet.delete'), title: t('sheet.delete'), onclick: () => this.#delete(list, item) }, icon('trash', 22)));
    }
    actions.push(h('div', { class: 'sheet-actions-right' }, right));

    const form = h(
      'form',
      { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('sheet.title'), tabindex: '-1' },
      // Kopf in der Listenfarbe: Griff, Listenname, Speichern
      h(
        'div',
        { class: 'sheet-band', style: hueStyle(list.id) },
        h('div', { class: 'sheet-handle' }),
        h('div', { class: 'sheet-head sheet-head-edit' }, done, h('span', { class: 'sheet-band-name' }, list.name), save, h('button', { class: 'icon-btn sheet-close', type: 'button', 'aria-label': t('common.close'), onclick: () => this.#leave() }, icon('close', 22))),
      ),
      // Gleiche Reihenfolge wie bei einer neuen Aufgabe: Titel, Fälligkeit, Unteraufgaben, Beschreibung
      h('div', { class: 'field' }, h('div', { class: 'label-row' }, h('label', { class: 'field-label', for: 'sheet-title' }, t('item.title')), prio), title),
      due
        ? h(
            'div',
            { class: 'field' },
            h('div', { class: 'label-row' }, h('label', { class: 'field-label', for: 'sheet-due' }, t('item.due')), recurrence?.button ?? null),
            h('div', { class: 'date-row' }, Object.assign(due, { id: 'sheet-due' }), h('span', { class: 'date-icon', 'aria-hidden': 'true' }, icon('calendar', 22))),
            quickDates(due),
          )
        : null,
      checklistBox,
      description
        ? h(
            'div',
            { class: 'field' },
            h('div', { class: 'label-row' }, h('label', { class: 'field-label', for: 'sheet-description' }, t('item.description')), h('span', { class: 'label-btns' }, subButton, dateStamp)),
            description,
          )
        : null,
      linkBox,
      h('div', { class: 'sheet-actions sheet-actions-bar' }, actions),
    );

    title.addEventListener('input', () => (save.disabled = title.value.trim() === ''));
    const fields = { title, prio, description, descriptionText: description ? currentDescription : null, due, originalDue, recurrence: recurrence?.state ?? null, done };
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#save(list, item, fields);
    });
    // Eine getippte, noch nicht hinzugefügte Unteraufgabe geht beim automatischen Speichern mit
    const withTypedSub = () => (addInput.value.trim() ? addChecklistLine(currentDescription(), addInput.value.trim()) : currentDescription());
    this.#edited = () => ({ list, item, fields: { ...fields, descriptionText: description ? withTypedSub : null } });

    const scrim = h('div', { class: 'sheet-scrim', onclick: () => this.#leave() });
    this.#root = h('div', { class: 'sheet-root item-sheet' + (this.#side() ? ' side' : '') + (switching ? ' open instant' : '') }, scrim, form);
    tabThroughFields(form, () => [title, due, addInput, description]);
    keepKeyboard(form);
    document.body.append(this.#root);
    document.addEventListener('keydown', this.#onKey);
    requestAnimationFrame(() => this.#root?.classList.add('open'));
    form.focus({ preventScroll: true });
  }

  // Speichern: erst die Felder, dann ein geänderter Erledigt-Status (Wiederholung und Erledigt-Datum rechnen mit dem neuen Stand).
  #save(list, item, fields) {
    const changes = this.#changes(item, fields);
    if (!changes) return;
    const completed = fields.done ? fields.done.getAttribute('aria-pressed') === 'true' : isCompleted(item);
    const statusChanged = completed !== isCompleted(item);
    this.#leave();
    if (Object.keys(changes).length === 0 && !statusChanged) return;
    (async () => {
      if (Object.keys(changes).length) await this.repo.updateItem(list.id, item.uid, changes);
      if (statusChanged) await completeWithUndo(this, list, { ...item, ...changes }, completed);
    })().catch((err) => this.#fail(err));
  }

  // Was sich im Dialog geändert hat. null, wenn der Titel leer ist (keepTitle: dann bleibt der alte Titel).
  #changes(item, fields, keepTitle = false) {
    const text = fields.title.value.trim() || (keepTitle ? stripPrio(item.summary) : '');
    if (!text) return null;
    const summary = fields.prio.getAttribute('aria-pressed') === 'true' ? withPrio(text) : stripPrio(text) || text;
    const changes = {};
    if (summary !== item.summary) changes.summary = summary;
    if (fields.description) {
      const recurrence = fields.recurrence ? fields.recurrence.value || null : getRecurrence(item.description);
      const next = setRecurrence(fields.descriptionText(), recurrence).trim() || null;
      if (next !== (item.description || null)) changes.description = next;
    }
    if (fields.due) {
      const next = fields.due.value || '';
      if (next !== fields.originalDue) changes.due = withTimeOf(next, item.due) || null; // Uhrzeit der bisherigen Fälligkeit bleibt
    }
    return changes;
  }

  // Kopie anlegen (bei mehreren Listen mit Auswahl), danach schließt der Dialog.
  #duplicate(list, item) {
    duplicateWithUndo(this, list, item)
      .then((done) => done && this.#root && this.#leave())
      .catch(() => {});
  }

  #move(list, item) {
    // Erst die Liste wählen lassen, der Dialog bleibt dabei offen. Erst danach schließen.
    this.#moving = true;
    moveWithUndo(this, list, item)
      .then(() => this.#root && this.#leave()) // der Dialog schließt sich meist schon selbst, weil der Eintrag fehlt
      .catch(() => {})
      .finally(() => (this.#moving = false));
  }

  #delete(list, item) {
    this.#leave();
    deleteWithUndo(this, list, item).catch(() => {});
  }
}
