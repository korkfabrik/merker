// Ziehen zwischen den Spalten von "Nebeneinander": mit der Maus sofort, mit dem Finger nach kurzem Halten.
// Finger: Halten hebt die Aufgabe an. Ziehen verschiebt sie, Loslassen ohne Bewegung ruft onHold (Datum wählen).
// Schnelles Wischen und Scrollen vor dem Anheben bleiben, wie sie sind.
const HOLD_MS = 400;
const MOVE_DISTANCE = 10; // Pixel, ab denen Halten als Ziehen (oder vorher als Wischen, Scrollen) zählt
const EDGE = 60; // Abstand zum Rand, ab dem die Spalten waagerecht mitscrollen
const SPEED = 10;

const columnAt = (board, x) =>
  [...board.querySelectorAll('.board-col')].find((column) => {
    const rect = column.getBoundingClientRect();
    return x >= rect.left && x <= rect.right;
  });

// Nach dem Loslassen folgt noch ein Klick. Er träfe die neu gezeichnete Zeile oder das gerade geöffnete Fenster.
function swallowClick() {
  const swallow = (event) => {
    event.stopPropagation();
    event.preventDefault();
    stop();
  };
  const stop = () => window.removeEventListener('click', swallow, true);
  window.addEventListener('click', swallow, true);
  setTimeout(stop, 400);
}

// options: { canDrop(listId), onDrop(listId), onHold?, onEnd }
export function attachBoardDrag(row, { canDrop, onDrop, onHold, onEnd }) {
  let timer = null;
  let start = null; // { id, x, y } solange ein Finger auf der Zeile liegt
  let lifted = false;
  let touchedAt = 0;

  const mark = (column) => {
    const board = row.closest('.board');
    for (const el of board?.querySelectorAll('.board-drop') ?? []) if (el !== column) el.classList.remove('board-drop');
    column?.classList.add('board-drop');
  };

  // Maus: Ziehen des Browsers. Nur bei der Maus einschalten, sonst startet es auf dem iPad beim Halten.
  row.addEventListener('pointerdown', (event) => (row.draggable = event.pointerType === 'mouse'), true);
  row.addEventListener('dragstart', (event) => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', row.querySelector('.item-title')?.textContent ?? '');
    row.classList.add('lifting', 'board-dragging'); // "lifting": während des Ziehens zeichnet die App nichts neu
    const board = row.closest('.board');
    const target = (e) => {
      const column = e.target.closest?.('.board-col');
      return column && canDrop(column.dataset.list) ? column : null;
    };
    const over = (e) => {
      const column = target(e);
      mark(column);
      if (!column) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    };
    const drop = (e) => {
      const column = target(e);
      if (!column) return;
      e.preventDefault();
      end();
      onDrop(column.dataset.list);
    };
    const end = () => {
      board.removeEventListener('dragover', over);
      board.removeEventListener('drop', drop);
      window.removeEventListener('dragend', end, true);
      mark(null);
      row.classList.remove('lifting', 'board-dragging');
      onEnd(); // inzwischen Geändertes nachzeichnen
    };
    board.addEventListener('dragover', over);
    board.addEventListener('drop', drop);
    window.addEventListener('dragend', end, true);
  });

  const lift = () => {
    timer = null;
    lifted = true;
    const { id, x: startX, y: startY } = start;
    const board = row.closest('.board');
    const rect = row.getBoundingClientRect();
    const ghost = row.cloneNode(true);
    ghost.classList.add('board-ghost');
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    document.body.append(ghost);
    row.classList.add('lifting', 'board-dragging');
    try {
      navigator.vibrate?.(15);
    } catch {
      // ignorieren
    }
    let x = startX;
    let y = startY;
    let moved = false;
    let frame = 0;
    const loop = () => {
      const box = board.getBoundingClientRect();
      if (moved && x < box.left + EDGE) board.scrollLeft -= SPEED;
      else if (moved && x > box.right - EDGE) board.scrollLeft += SPEED;
      const column = moved ? columnAt(board, x) : null;
      mark(column && canDrop(column.dataset.list) ? column : null);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    const move = (event) => {
      if (event.pointerId !== id) return;
      event.stopPropagation(); // sonst wischt die Zeile mit
      x = event.clientX;
      y = event.clientY;
      if (Math.hypot(x - startX, y - startY) > MOVE_DISTANCE) moved = true;
      ghost.style.transform = `translate(${x - startX}px, ${y - startY}px) scale(1.03)`;
    };
    const finish = (event) => {
      if (event.pointerId !== id) return;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', finish, true);
      const column = moved ? columnAt(board, x) : null;
      mark(null);
      ghost.remove();
      row.classList.remove('lifting', 'board-dragging');
      lifted = false;
      start = null;
      touchedAt = Date.now();
      swallowClick();
      onEnd();
      if (event.type === 'pointercancel') return;
      if (!moved) onHold?.();
      else if (column && canDrop(column.dataset.list)) onDrop(column.dataset.list);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
  };

  const cancel = () => {
    clearTimeout(timer);
    timer = null;
    if (!lifted) start = null;
  };
  row.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    cancel();
    touchedAt = Date.now();
    start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    timer = setTimeout(lift, HOLD_MS);
  });
  row.addEventListener('pointermove', (event) => {
    if (timer && Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_DISTANCE) cancel();
  });
  row.addEventListener('pointerup', cancel);
  row.addEventListener('pointercancel', cancel);
  // Angehoben: der Browser darf nicht scrollen, sonst bricht er die Geste ab
  row.addEventListener('touchmove', (event) => lifted && event.cancelable && event.preventDefault(), { passive: false });
  // Langes Drücken löst auf Android zusätzlich "contextmenu" aus: das gehört hier zum Anheben, nicht zur Datumsauswahl
  row.addEventListener(
    'contextmenu',
    (event) => {
      if (!start && Date.now() - touchedAt > 800) return; // Rechtsklick mit der Maus
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
}
