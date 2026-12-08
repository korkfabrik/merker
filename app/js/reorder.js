// Sortieren per Ziehen am Griff. Die Zeile folgt dem Finger, die anderen rücken nach.
// Beim Loslassen meldet onMove(uid, previousUid), wo der Eintrag jetzt steht (previousUid = null: ganz oben).
const EDGE = 70; // Pixel am Rand, ab denen die Liste mitscrollt
const SPEED = 9;

export function attachReorder(list, scroller, onMove) {
  list.addEventListener('pointerdown', (event) => {
    const handle = event.target.closest('.drag-handle');
    if (!handle || !event.isPrimary) return;
    const row = handle.closest('li[data-uid]');
    if (!row || row.parentElement !== list) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    // scroller darf auch eine Funktion sein (Element erst beim Ziehen bekannt, zum Beispiel im Dialog)
    const scrollBox = typeof scroller === 'function' ? scroller() : scroller;

    const startOrder = [...list.children];
    const startIndex = startOrder.indexOf(row);
    let pointerY = event.clientY;
    let startY = event.clientY;
    let translate = 0;
    let naturalStart = row.getBoundingClientRect().top;
    let frame = 0;
    row.classList.add('lifting');

    const recapture = () => {
      try {
        if (!handle.hasPointerCapture(event.pointerId)) handle.setPointerCapture(event.pointerId);
      } catch {
        // Finger schon weg: nichts zu tun
      }
    };

    const update = () => {
      const naturalTop = row.getBoundingClientRect().top - translate;
      // Die Zeile bleibt unter dem Finger (Bildschirmposition). Scrollt die Liste am Rand mit, ändert das daran nichts.
      const wanted = naturalStart + (pointerY - startY);
      translate = wanted - naturalTop;
      row.style.transform = `translateY(${translate}px)`;
      const rect = row.getBoundingClientRect();
      const center = rect.top + rect.height / 2;
      const prev = row.previousElementSibling;
      const next = row.nextElementSibling;
      if (prev) {
        const r = prev.getBoundingClientRect();
        if (center < r.top + r.height / 2) {
          list.insertBefore(row, prev);
          recapture();
          return update();
        }
      }
      if (next) {
        const r = next.getBoundingClientRect();
        if (center > r.top + r.height / 2) {
          list.insertBefore(row, next.nextSibling);
          recapture();
          return update();
        }
      }
    };

    const loop = () => {
      const box = scrollBox.getBoundingClientRect();
      if (pointerY < box.top + EDGE) scrollBox.scrollTop -= SPEED;
      else if (pointerY > box.bottom - EDGE) scrollBox.scrollTop += SPEED;
      update();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    // Bewegung und Loslassen am ganzen Fenster verfolgen, nicht nur am Griff: Jedes Umsortieren verschiebt die Zeile im DOM,
    // dabei verliert der Griff die Pointer-Capture. Danach kämen die Ereignisse nur noch an, solange der Finger genau auf dem
    // Griff liegt, und die Zeile bliebe bei einem Richtungswechsel stehen und spränge dann.
    const pointerId = event.pointerId;
    const move = (e) => {
      if (e.pointerId !== pointerId) return;
      pointerY = e.clientY;
    };
    const end = (e) => {
      if (e.pointerId !== pointerId) return;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (handle.hasPointerCapture?.(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      row.classList.remove('lifting');
      row.style.transform = '';
      if (e.type === 'pointercancel') {
        startOrder.forEach((node) => list.append(node));
        return;
      }
      const index = [...list.children].indexOf(row);
      if (index === startIndex) return;
      onMove(row.dataset.uid, row.previousElementSibling?.dataset.uid ?? null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });
}
