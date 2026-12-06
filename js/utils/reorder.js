// Drag-to-reorder for a list: the row follows the pointer and its neighbours
// slide apart to open the place where it will land. Works with a mouse (drag
// from anywhere on the row) and on touch screens (press and hold, so that a
// plain swipe still scrolls the list).
//
// makeReorderable(list, { items, onReorder })
//   items:     selector of the draggable rows
//   onReorder: called with the rows in their new order, after a real move
// Calling it again on the same list only refreshes the options.

const MOVE_PX = 6;          // mouse: how far before a press becomes a drag
const HOLD_MS = 320;        // touch: how long to press
const HOLD_SLOP_PX = 8;     // touch: finger may wobble this much while holding
const EDGE_PX = 48;         // autoscroll zone at the top and bottom of the list
const SETTLE_MS = 170;

function scroller(node) {
  for (let p = node; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return document.scrollingElement;
}

export function makeReorderable(list, options) {
  list._reorder = options;
  if (list._reorderBound) return;
  list._reorderBound = true;

  let press = null;   // a pointer is down on a row, not dragging yet
  let drag = null;    // the drag in progress

  const rows = () => [...list.querySelectorAll(list._reorder.items)];

  function begin(row, e) {
    const all = rows();
    const from = all.indexOf(row);
    if (from < 0) return;
    const box = scroller(list);
    drag = {
      row, all, from, to: from, box,
      tops: all.map(r => r.offsetTop),
      startY: e.clientY,
      startScroll: box.scrollTop,
      pointerY: e.clientY,
      pointerId: e.pointerId,
      raf: 0
    };
    all.forEach(r => { if (r !== row) r.classList.add('reorder-shift'); });
    row.classList.add('reorder-dragging');
    list.classList.add('reordering');
    document.body.classList.add('reorder-active');
    try { row.setPointerCapture(e.pointerId); } catch {}
    if (navigator.vibrate) navigator.vibrate(8);
    drag.raf = requestAnimationFrame(tick);
  }

  // where the dragged row is now, and who has to make room
  function layout() {
    const d = drag;
    const dy = d.pointerY - d.startY + (d.box.scrollTop - d.startScroll);
    const maxUp = d.tops[0] - d.tops[d.from];
    const maxDown = d.tops[d.tops.length - 1] - d.tops[d.from];
    const move = Math.max(maxUp, Math.min(maxDown, dy));
    d.row.style.transform = `translateY(${move}px) scale(1.02)`;

    const centre = d.tops[d.from] + d.row.offsetHeight / 2 + move;
    let to = d.from;
    d.all.forEach((r, i) => {
      if (r === d.row) return;
      const mid = d.tops[i] + r.offsetHeight / 2;
      // 1px of slack: the row cannot go past the first or last slot, so its
      // centre only ever *reaches* the middle of the end rows
      if (i > d.from && centre > mid - 1) to = Math.max(to, i);
      if (i < d.from && centre < mid + 1) to = Math.min(to, i);
    });
    d.to = to;
    d.all.forEach((r, i) => {
      if (r === d.row) return;
      let slot = i;
      if (i > d.from && i <= to) slot = i - 1;
      if (i < d.from && i >= to) slot = i + 1;
      r.style.transform = slot === i ? '' : `translateY(${d.tops[slot] - d.tops[i]}px)`;
    });
  }

  // the list was drawn again under the pointer: the rows we hold are gone
  const stale = d => !d.row.isConnected || d.row.parentNode !== list;

  function tick() {
    if (!drag) return;
    if (stale(drag)) { finish(false); return; }
    const r = drag.box.getBoundingClientRect();
    const top = drag.box === document.scrollingElement ? 0 : r.top;
    const bottom = drag.box === document.scrollingElement ? window.innerHeight : r.bottom;
    let speed = 0;
    if (drag.pointerY < top + EDGE_PX) speed = -Math.ceil((top + EDGE_PX - drag.pointerY) / 4);
    else if (drag.pointerY > bottom - EDGE_PX) speed = Math.ceil((drag.pointerY - (bottom - EDGE_PX)) / 4);
    if (speed) drag.box.scrollTop += Math.max(-18, Math.min(18, speed));
    layout();
    drag.raf = requestAnimationFrame(tick);
  }

  function finish(commit) {
    const d = drag;
    if (!d) return;
    drag = null;
    cancelAnimationFrame(d.raf);
    try { d.row.releasePointerCapture(d.pointerId); } catch {}
    // let the row glide into its place, then make the order real
    if (stale(d)) commit = false;
    const to = commit ? d.to : d.from;
    d.row.classList.add('reorder-settle');
    d.row.style.transform = `translateY(${d.tops[to] - d.tops[d.from]}px)`;
    if (!commit) d.all.forEach(r => { r.style.transform = ''; });
    setTimeout(() => {
      d.all.forEach(r => {
        r.classList.remove('reorder-shift', 'reorder-settle', 'reorder-dragging');
        r.style.transform = '';
      });
      list.classList.remove('reordering');
      document.body.classList.remove('reorder-active');
      if (to !== d.from && !stale(d)) {
        const ref = d.all[to > d.from ? to + 1 : to];
        list.insertBefore(d.row, to > d.from ? (ref || null) : ref);
        list._reorder.onReorder(rows());
      }
    }, SETTLE_MS);
    // the click that ends a drag must not play the station
    const stop = e => { e.stopPropagation(); e.preventDefault(); };
    list.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => list.removeEventListener('click', stop, true), 0);
  }

  function clearPress() {
    if (press) clearTimeout(press.timer);
    press = null;
  }

  list.addEventListener('pointerdown', e => {
    if (drag || e.button > 0 || e.target.closest('button, a, input, select')) return;
    const row = e.target.closest(list._reorder.items);
    if (!row || !list.contains(row)) return;
    press = { row, x: e.clientX, y: e.clientY, pointerId: e.pointerId, touch: e.pointerType !== 'mouse' };
    if (press.touch) {
      press.timer = setTimeout(() => {
        const p = press;
        press = null;
        if (p) begin(p.row, { clientY: p.y, pointerId: p.pointerId });
      }, HOLD_MS);
    }
  });

  list.addEventListener('pointermove', e => {
    if (drag) {
      drag.pointerY = e.clientY;
      return;
    }
    if (!press) return;
    const far = Math.hypot(e.clientX - press.x, e.clientY - press.y);
    if (press.touch) {
      if (far > HOLD_SLOP_PX) clearPress();  // it is a scroll
    } else if (far > MOVE_PX) {
      const p = press;
      clearPress();
      begin(p.row, e);
    }
  });

  const up = commit => e => {
    clearPress();
    if (drag && (!e.pointerId || e.pointerId === drag.pointerId)) finish(commit);
  };
  list.addEventListener('pointerup', up(true));
  list.addEventListener('pointercancel', up(false));
  document.addEventListener('keydown', e => {
    if (drag && e.key === 'Escape') { e.stopPropagation(); finish(false); }
  }, true);

  // a finger that is dragging a row must not scroll the page
  list.addEventListener('touchmove', e => { if (drag) e.preventDefault(); }, { passive: false });
  // no text selection or native drag image while holding
  list.addEventListener('dragstart', e => { if (e.target.closest(list._reorder.items)) e.preventDefault(); });
  list.addEventListener('contextmenu', e => { if (drag || press) e.preventDefault(); });
}
