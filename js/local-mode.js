// Explorer UI for the "My music" mode: root folders, sub-folder navigation and
// custom playlists, rendered into the shared #playlist list.
import * as lib from './local-library.js';
import { listShares, getShare, shareKey, stopShare, stopSharesOf } from './p2p/share.js';
import { shareFlow, closeShareSheet, confirmStopAll } from './p2p/share-ui.js';
import * as remote from './p2p/remote.js';
import { setTip } from './utils/tip.js';
import { parseMagnet, formatSize } from './p2p/webtorrent.js';

const svg = d => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  listener: svg('<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><path d="M4 15a2 2 0 0 1 2-2h1v7H6a2 2 0 0 1-2-2zM20 15a2 2 0 0 0-2-2h-1v7h1a2 2 0 0 0 2-2z"/>'),
  folder: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  note: svg('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
  list: svg('<path d="M4 6h12M4 12h12M4 18h8M18 15v6M15 18h6"/>'),
  playlist: svg('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  play: svg('<path d="M7 4l13 8-13 8z" fill="currentColor"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
  up: svg('<path d="M6 15l6-6 6 6"/>'),
  down: svg('<path d="M6 9l6 6 6-6"/>'),
  heart: svg('<path d="M12 20.5s-7.5-4.6-9.2-9.2C1.6 8 3.4 5 6.6 5c1.9 0 3.5 1 5.4 3 1.9-2 3.5-3 5.4-3 3.2 0 5 3 3.8 6.3-1.7 4.6-9.2 9.2-9.2 9.2z"/>'),
  heartFill: svg('<path fill="currentColor" d="M12 20.5s-7.5-4.6-9.2-9.2C1.6 8 3.4 5 6.6 5c1.9 0 3.5 1 5.4 3 1.9-2 3.5-3 5.4-3 3.2 0 5 3 3.8 6.3-1.7 4.6-9.2 9.2-9.2 9.2z"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  // sharing: a folder with radio waves going out of it
  share: svg('<path d="M2 11a2 2 0 0 1 2-2h2.500l1.500 2H13a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/><path d="M15 5.500A3.500 3.500 0 0 1 18.500 9"/><path d="M15 2a7 7 0 0 1 7 7"/>'),
  stop: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  link: svg('<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>')
};

let ctx = null;
let view = { kind: 'home' };
let query = '';
let searchIndex = null; // rootId -> Promise of the root's folder/file listing
let renderToken = 0;
let activeLi = null;
let popEl = null;
let durationObserver = null;
let durationQueue = [];
let durationActive = 0;
const DURATION_CONCURRENCY = 2;

const audio = () => document.getElementById('audioPlayer');

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

function matches(text) {
  return !query || text.toLowerCase().includes(query);
}

function setView(next, { reveal = false } = {}) {
  closeShareSheet();
  view = next;
  query = '';
  searchIndex = null;
  const input = document.getElementById('searchInput');
  if (input) input.value = '';
  const clear = document.getElementById('clearSearch');
  if (clear) clear.style.display = 'none';
  lib.saveLastView(view);
  render(true, reveal);
}

// ---- small UI helpers -------------------------------------------------

export function toast(msg) {
  document.querySelectorAll('.local-toast').forEach(t => t.remove());
  const t = el('div', 'local-toast');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 4000);
}

function closePopover() {
  if (popEl) popEl.remove();
  popEl = null;
  document.removeEventListener('mousedown', onOutside, true);
}

function onOutside(e) {
  if (popEl && !popEl.contains(e.target)) closePopover();
}

function openPopover(anchor, build) {
  closePopover();
  popEl = el('div', 'local-pop');
  build(popEl);
  document.body.appendChild(popEl);
  const r = anchor.getBoundingClientRect();
  const w = popEl.offsetWidth;
  const h = popEl.offsetHeight;
  popEl.style.left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + 'px';
  popEl.style.top = (r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
  setTimeout(() => document.addEventListener('mousedown', onOutside, true), 0);
}

function askName(anchor, { title, value = '', ok = 'Save' }) {
  return new Promise(resolve => {
    openPopover(anchor, pop => {
      pop.appendChild(el('div', 'local-pop-title', title));
      const input = el('input', 'local-pop-input');
      input.type = 'text';
      input.value = value;
      input.maxLength = 60;
      const btn = el('button', 'local-pop-btn');
      btn.textContent = ok;
      const done = v => { closePopover(); resolve(v); };
      btn.onclick = () => done(input.value.trim() || null);
      input.onkeydown = e => {
        if (e.key === 'Enter') btn.click();
        if (e.key === 'Escape') done(null);
      };
      pop.append(input, btn);
      setTimeout(() => { input.focus(); input.select(); }, 0);
    });
  });
}

// Pick (or create) a playlist, then add the tracks produced by getTracks().
function pickPlaylist(anchor, getTracks) {
  openPopover(anchor, pop => {
    pop.appendChild(el('div', 'local-pop-title', 'Add to playlist'));
    const add = async (id, name) => {
      closePopover();
      try {
        const tracks = await getTracks();
        const n = lib.addTracks(id, tracks);
        toast(n ? `Added ${n} track${n > 1 ? 's' : ''} to “${name}”` : `Already in “${name}”`);
        if (view.kind === 'playlist' || view.kind === 'home') render();
      } catch {
        toast('Could not read this folder');
      }
    };
    for (const pl of lib.loadPlaylists()) {
      const b = el('button', 'local-pop-item');
      b.textContent = `${pl.name} (${pl.tracks.length})`;
      b.onclick = () => add(pl.id, pl.name);
      pop.appendChild(b);
    }
    pop.appendChild(el('div', 'local-pop-sep'));
    const input = el('input', 'local-pop-input');
    input.type = 'text';
    input.placeholder = 'New playlist name';
    input.maxLength = 60;
    const create = el('button', 'local-pop-btn');
    create.textContent = 'Create & add';
    create.onclick = () => {
      const pl = lib.createPlaylist(input.value.trim() || 'New playlist');
      add(pl.id, pl.name);
    };
    input.onkeydown = e => { if (e.key === 'Enter') create.click(); };
    pop.append(input, create);
  });
}

// ---- rows -------------------------------------------------------------

// A deleting button asks inside its own row, like the Favorites list does: with a
// mouse the row turns red and its name becomes the question while the pointer is
// on the button, and one click deletes. Without hover (touch, keyboard) the first
// press only shows the question and the second one deletes.
function askInRow(b, question, fn) {
  const canHover = window.matchMedia('(hover: hover)').matches;
  const row = () => b.closest('li');
  const arm = () => {
    const li = row();
    if (!li) return;
    li.classList.add('arm-delete');
    const name = li.querySelector('.title-ellipsis');
    if (name) name.dataset.ask = question;
    b.dataset.armed = '1';
  };
  const disarm = () => {
    row()?.classList.remove('arm-delete');
    delete b.dataset.armed;
  };
  if (canHover) {
    b.addEventListener('mouseenter', arm);
    b.addEventListener('mouseleave', disarm);
  }
  b.addEventListener('blur', disarm);
  b.onclick = e => {
    e.stopPropagation();
    if (!b.dataset.armed) {
      arm();
      // a tap anywhere else takes the question back
      document.addEventListener('pointerdown', ev => { if (!b.contains(ev.target)) disarm(); }, { capture: true, once: true });
      return;
    }
    disarm();
    fn(b, e);
  };
}

function actionBtn(icon, title, fn, question) {
  const b = el('button', 'local-act', icon);
  b.type = 'button';
  setTip(b, title);
  b.onclick = e => {
    e.stopPropagation();
    fn(b, e);
  };
  if (question) askInRow(b, question, fn);
  return b;
}

function row({ icon, label, sub, onClick, actions = [], cls = '' }) {
  const li = el('li', `local-mode local-row ${cls}`);
  li.appendChild(el('div', 'progress'));
  const ic = el('span', 'local-ico', icon);
  const name = el('span', 'title-ellipsis');
  name.textContent = label;
  li.append(ic, name);
  if (sub) {
    const s = el('span', 'local-sub');
    s.textContent = sub;
    li.appendChild(s);
  }
  const acts = el('span', 'local-acts');
  actions.forEach(a => acts.appendChild(actionBtn(...a)));
  li.appendChild(acts);
  if (onClick) li.onclick = onClick;
  return li;
}

// In-app replacement for window.confirm().
export function confirmDialog({ title, text, okLabel = 'OK', danger = true }) {
  return new Promise(resolve => {
    document.querySelector('.local-help.confirm')?.remove();
    const overlay = el('div', 'local-help confirm');
    const box = el('div', 'local-help-box');
    const h = el('h3', 'local-help-title');
    h.textContent = title;
    const p = el('p', 'local-help-text');
    p.textContent = text;
    const row = el('div', 'local-confirm-row');
    const cancel = el('button', 'local-pop-item');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    const ok = el('button', 'local-pop-btn' + (danger ? ' danger' : ''));
    ok.type = 'button';
    ok.textContent = okLabel;
    const done = v => {
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onKey = e => {
      if (e.key === 'Escape') { e.stopPropagation(); done(false); }
      if (e.key === 'Enter') { e.stopPropagation(); done(true); }
    };
    cancel.onclick = () => done(false);
    ok.onclick = () => done(true);
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) done(false); });
    document.addEventListener('keydown', onKey, true);
    row.append(cancel, ok);
    box.append(h, p, row);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    ok.focus();
  });
}

function sectionRow(text) {
  const li = el('li', 'local-section');
  li.textContent = text;
  return li;
}

function dropZoneRow(first) {
  const li = el('li', 'local-drop');
  li.innerHTML = `<span class="local-drop-text"></span><span class="local-pill-kind">${ICON.folder}</span><span class="local-drop-plus">${ICON.plus}</span>`;
  li.querySelector('.local-drop-text').textContent = first
    ? 'Drop a music folder or click to choose'
    : 'Drop another folder or click to add';
  li.onclick = addFolderFromPicker;
  return li;
}

async function addFolder(getRoot) {
  try {
    const { root, existed } = await getRoot();
    toast(existed ? `“${root.name}” is already in the library` : `Added “${root.name}”`);
    setView({ kind: 'dir', rootId: root.id, path: [] });
  } catch (err) {
    console.warn('Add folder:', err && err.name, err && err.message);
    if (err && err.name !== 'AbortError') {
      console.warn('Add folder failed:', err);
      toast(`Could not open that folder (${err.name || 'error'})`);
    }
  }
}

function addFolderFromPicker() {
  return addFolder(() => lib.addRoot());
}

function onDragOver(e) {
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  ctx.scroller.classList.add('drag-over');
}

function onDragLeave(e) {
  if (e.target === ctx.scroller || !ctx.scroller.contains(e.relatedTarget)) {
    ctx.scroller.classList.remove('drag-over');
  }
}

function onDrop(e) {
  e.preventDefault();
  ctx.scroller.classList.remove('drag-over');
  // Handles must be requested synchronously, before the event ends.
  const pending = [...e.dataTransfer.items]
    .filter(i => i.kind === 'file' && i.getAsFileSystemHandle)
    .map(i => i.getAsFileSystemHandle());
  Promise.all(pending).then(async handles => {
    const dirs = handles.filter(h => h && h.kind === 'directory');
    if (!dirs.length) { toast('Drop a folder, not files'); return; }
    for (const h of dirs) await addFolder(() => lib.addRootFromHandle(h));
  });
}

function noticeRow(text, onClick) {
  const li = el('li', 'local-notice' + (onClick ? ' clickable' : ''));
  li.textContent = text;
  if (onClick) li.onclick = onClick;
  return li;
}

function crumbsRow(parts, actions = []) {
  const li = el('li', 'local-crumbs');
  const trail = el('span', 'local-trail');
  parts.forEach((p, i) => {
    if (i) trail.appendChild(el('span', 'local-sep', '›'));
    const a = el('button', 'local-crumb' + (p.onClick ? '' : ' current'));
    a.type = 'button';
    a.textContent = p.label;
    if (p.onClick) a.onclick = p.onClick;
    trail.appendChild(a);
  });
  const acts = el('span', 'local-acts always');
  actions.forEach(a => acts.appendChild(actionBtn(...a)));
  li.append(trail, acts);
  return li;
}

function trackRow(st, index, queueFn, extraActions = []) {
  const li = row({
    icon: ICON.note,
    label: st.title,
    cls: 'local-track',
    actions: [
      [lib.isFavorite(st) ? ICON.heartFill : ICON.heart, 'Favorite', b => {
        const on = lib.toggleFavorite({ rootId: st.rootId, path: st.path });
        b.innerHTML = on ? ICON.heartFill : ICON.heart;
        b.classList.toggle('fav-on', on);
        toast(on ? 'Added to favorites' : 'Removed from favorites');
      }],
      [ICON.plus, 'Add to playlist', b => pickPlaylist(b, async () => [{ rootId: st.rootId, path: st.path }])],
      ...extraActions
    ],
    onClick: e => {
      if (st.url === window.currentStationUrl && audio().duration) {
        // Clicking the active row seeks.
        const r = li.getBoundingClientRect();
        audio().currentTime = ((e.clientX - r.left) / r.width) * audio().duration;
        return;
      }
      const { stations, start } = queueFn(index);
      ctx.playQueue(stations, start);
    }
  });
  li.dataset.url = st.url;
  li._station = st;
  li.appendChild(el('span', 'local-dur'));
  if (st.url === window.currentStationUrl) li.classList.add('active');
  if (remote.isRemoteId(st.rootId)) {
    li.classList.add('p2p');
    li._probed = !lib.notHereYet(st);
    li.classList.toggle('p2p-missing', !li._probed);
  }
  if (lib.isFavorite(st)) li.querySelector('.local-act[aria-label="Favorite"]')?.classList.add('fav-on');
  return li;
}

// ---- durations (lazy, only rows that scroll into view) -------------------

function pumpDurations() {
  while (durationActive < DURATION_CONCURRENCY && durationQueue.length) {
    const li = durationQueue.shift();
    if (!li.isConnected) continue;
    durationActive++;
    (async () => {
      const seconds = await lib.getDuration(li._station).catch(() => null);
      const meta = await lib.getMeta(li._station).catch(() => null);
      return [seconds, meta];
    })().then(([seconds, meta]) => {
      const cell = li.querySelector('.local-dur');
      if (cell && seconds) cell.textContent = lib.formatDuration(seconds);
      updateAlbumTotal();
      // the list shows what the tags say, not the file name
      const name = li.querySelector('.title-ellipsis');
      if (name && meta) name.textContent = meta.title;
    }).finally(() => {
      durationActive--;
      pumpDurations();
    });
  }
}

function watchDurations() {
  if (durationObserver) durationObserver.disconnect();
  durationQueue = [];
  if (!ctx) return;
  durationObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      durationObserver.unobserve(entry.target);
      durationQueue.push(entry.target);
    }
    pumpDurations();
  }, { root: ctx.scroller, rootMargin: '200px' });
  ctx.list.querySelectorAll('li.local-track').forEach(li => durationObserver.observe(li));
}

// ---- peer-to-peer sharing ---------------------------------------------

// Only music from this computer can be shared: a received track would have to be downloaded first.
const ownOnly = (root, action) => (root.remote ? [] : [action]);

async function shareFolder(root, path) {
  if (!(await lib.hasAccess(root)) && !(await lib.requestAccess(root))) return;
  return shareFlow({
    label: path.length ? path[path.length - 1] : root.name,
    source: { type: 'dir', rootId: root.id, path }
  });
}

const hasOwnTracks = tracks => tracks.some(t => !remote.isRemoteId(t.rootId));

async function shareList(label, source, tracks) {
  if (!hasOwnTracks(tracks)) { toast('Only music from this computer can be shared'); return; }
  for (const id of new Set(tracks.map(t => t.rootId))) {
    const root = await lib.getRoot(id);
    if (root && !(await lib.hasAccess(root))) await lib.requestAccess(root);
  }
  return shareFlow({ label, source });
}

function sharePlaylist(id) {
  const pl = lib.getPlaylist(id);
  if (!pl || !pl.tracks.length) { toast('Playlist is empty'); return; }
  return shareList(pl.name, { type: 'playlist', id: pl.id }, pl.tracks);
}

function shareFavorites() {
  const favs = lib.loadFavorites();
  if (!favs.length) { toast('No favorites yet'); return; }
  return shareList('Favorites', { type: 'favorites' }, favs);
}

// A small mark on a folder or playlist that is being shared.
function markShared(li, source) {
  const share = getShare(shareKey(source));
  if (!share) return li;
  const badge = el('span', 'local-shared-badge' + (share.status === 'active' ? ' on' : ''), ICON.share);
  setTip(badge, share.status === 'active' ? 'Shared' : 'Sharing is paused');
  li.querySelector('.title-ellipsis').after(badge);
  return li;
}

// The sub line of a sharing row: a status text, or the number of listeners with a headphones icon.
function paintShareSub(sub, share) {
  let text = '';
  let peers = 0;
  let active = false;
  if (share.status === 'starting') text = share.progress ? `preparing ${Math.floor(share.progress * 100)}%` : 'preparing…';
  else if (share.status === 'paused') text = 'paused · click to resume';
  else if (share.status === 'error') text = 'could not start · click to retry';
  else {
    peers = share.peers;
    active = true;
  }
  const tail = share.status === 'active' && share.linkChanged ? 'new link' : '';
  const key = `${text}|${active}|${peers}|${tail}`;
  if (sub.dataset.key === key) return; // repainted every second: only on a change
  sub.dataset.key = key;
  sub.textContent = '';
  if (active) {
    const who = el('span', 'local-peers' + (peers ? '' : ' none'), `${ICON.listener}<span class="local-peers-n">${peers}</span>`);
    who.title = peers ? `${peers} listener${peers === 1 ? '' : 's'}` : 'Waiting for a listener';
    who.setAttribute('role', 'img');
    who.setAttribute('aria-label', who.title);
    sub.appendChild(who);
  } else {
    sub.append(text);
  }
  if (tail) sub.append(` · ${tail}`);
}

function openShare(key) {
  const share = getShare(key);
  if (!share) return;
  return shareFlow({ label: share.label, source: share.source });
}

function sharingHead(withStop = true) {
  const li = el('li', 'local-section local-section-sharing');
  li.appendChild(el('span', '', 'Sharing'));
  if (!withStop) return li;
  const b = el('button', 'local-stop-all');
  b.type = 'button';
  b.textContent = 'Stop all';
  b.onclick = () => confirmStopAll();
  li.appendChild(b);
  return li;
}

// A folder picked or dropped here is added to the library and shared right away.
async function addAndShare(getRoot) {
  try {
    const { root, existed } = await getRoot();
    if (!existed) toast(`Added “${root.name}”`);
    if (view.kind === 'home') await render();
    await shareFolder(root, []);
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    console.warn('Share a folder:', err);
    toast(`Could not open that folder (${(err && err.name) || 'error'})`);
  }
}

function shareZoneRow(first) {
  const li = el('li', 'local-drop local-share-drop');
  li.innerHTML = `<span class="local-drop-text"></span><span class="local-pill-kind">${ICON.share}</span><span class="local-drop-plus">${ICON.plus}</span>`;
  li.querySelector('.local-drop-text').textContent = first
    ? 'Drop a folder or click to share it'
    : 'Drop another folder or click to share';
  li.onclick = () => addAndShare(() => lib.addRoot());
  // dropping here shares; the list around must not take the same drop as "add a folder"
  const isFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  li.addEventListener('dragover', e => {
    if (!isFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    li.classList.add('over');
  });
  li.addEventListener('dragleave', e => {
    if (!li.contains(e.relatedTarget)) li.classList.remove('over');
  });
  li.addEventListener('drop', e => {
    e.preventDefault();
    e.stopPropagation();
    li.classList.remove('over');
    ctx.scroller.classList.remove('drag-over');
    // handles must be requested synchronously, before the event ends
    const pending = [...e.dataTransfer.items]
      .filter(i => i.kind === 'file' && i.getAsFileSystemHandle)
      .map(i => i.getAsFileSystemHandle());
    Promise.all(pending).then(handles => {
      const dir = handles.find(h => h && h.kind === 'directory');
      if (!dir) { toast('Drop a folder, not files'); return; }
      addAndShare(() => lib.addRootFromHandle(dir));
    });
  });
  return li;
}

function sharingRows() {
  const shares = listShares();
  const canAdd = lib.isLocalSupported();
  if (!shares.length && !canAdd) return null;
  const rows = [];
  for (const share of shares) {
    const li = row({
      icon: ICON.share,
      label: share.label,
      sub: ' ',
      cls: 'local-big',
      onClick: () => openShare(share.key),
      actions: [
        share.status === 'active'
          ? [ICON.link, 'Link and QR code', () => openShare(share.key)]
          : [ICON.play, 'Resume sharing', () => openShare(share.key)],
        [ICON.stop, 'Stop sharing', () => stopShare(share.key)]
      ]
    });
    li.dataset.share = share.key;
    paintShareSub(li.querySelector('.local-sub'), share);
    li.dataset.status = share.status;
    rows.push(li);
  }
  return { head: sharingHead(shares.length > 0), items: rows, footer: canAdd ? [shareZoneRow(!shares.length)] : [] };
}

// ---- libraries opened by a magnet link ---------------------------------

// The field keeps its element (and what is typed in it) across redraws.
let magnetLi = null;

function magnetRow() {
  if (magnetLi) return magnetLi;
  magnetLi = el('li', 'local-magnet');
  const input = el('input', 'local-magnet-input');
  input.type = 'text';
  input.placeholder = 'Paste a magnet link to listen';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Magnet link');
  const add = el('button', 'local-magnet-btn', ICON.plus);
  add.type = 'button';
  setTip(add, 'Add shared library');
  const submit = () => {
    if (!input.value.trim()) { input.focus(); return; }
    if (addShared(input.value)) input.value = '';
  };
  add.onclick = submit;
  input.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Enter') submit();
  };
  // a pasted link is added right away
  input.onpaste = () => setTimeout(() => { if (parseMagnet(input.value)) submit(); }, 0);
  magnetLi.append(input, el('span', 'local-pill-kind', ICON.link), add);
  return magnetLi;
}

// Returns true when the text was a magnet link and the library is now listed.
export function addShared(text) {
  const parsed = parseMagnet(text);
  if (!parsed) { toast('That does not look like a magnet link'); return false; }
  try {
    // a new library simply appears in the list; only a repeat needs saying
    const { root, existed } = remote.addRemote(parsed);
    if (existed) toast(`“${root.name}” is already in the library`);
  } catch (err) {
    toast(err.message);
    return false;
  }
  if (view.kind === 'home') render();
  else setView({ kind: 'home' });
  return true;
}

// The state is a mark after the track count: a lit dot when online, icons otherwise.
const REMOTE_ICON = {
  online: { hint: 'Online', icon: '' },
  connecting: { hint: 'Connecting…', // the four parts light up one after another (css/local.css)
    icon: svg('<path class="w1" d="M12 19.5h.01"/><path class="w2" d="M8.5 16a5 5 0 0 1 7 0"/><path class="w3" d="M5 12.5a10 10 0 0 1 14 0"/><path class="w4" d="M2 9a15 15 0 0 1 20 0"/>') },
  offline: { hint: 'Offline · click to look again', icon: svg('<path d="M5 12.5a10 10 0 0 1 5.2-2.7"/><path d="M19 12.5a10 10 0 0 0-2-1.5"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/><path d="M2 9a15 15 0 0 1 4.2-2.7"/><path d="M22 9a15 15 0 0 0-11.3-3.8"/><path d="M3 3l18 18"/>') }
};

function paintRemoteStatus(sub, s) {
  const count = s.tracks ? `${s.tracks} track${s.tracks === 1 ? '' : 's'}` : '';
  const mark = REMOTE_ICON[s.state];
  let text = s.error || '';
  // while a track is downloading, its speed stands next to the count
  if (mark) text = [count, s.state === 'online' && s.speed > 1000 ? `${formatSize(s.speed)}/s` : ''].filter(Boolean).join(' · ');
  // repaint only on a change: it runs every second, under the pointer too
  const key = `${s.state}|${text}`;
  if (sub.dataset.key === key) return;
  sub.dataset.key = key;
  sub.textContent = text;
  if (!mark) return;
  const icon = el('span', 'local-net', mark.icon);
  setTip(icon, mark.hint);
  icon.setAttribute('role', 'img');
  sub.appendChild(icon);
}

function remoteRootRow(first) {
  // the name and file list arrive later, from the sharing device
  let root = first;
  const li = row({
    icon: ICON.link,
    label: root.name,
    cls: 'local-big local-remote',
    sub: ' ',
    onClick: () => {
      const s = remote.status(root.id);
      const down = s.state === 'offline' || s.state === 'error';
      if (down) remote.retry(root.id).catch(() => {});
      if (!s.tracks) {
        // the row itself already says "connecting…" after a retry
        if (!down) toast('Still looking for the sharing device');
        return;
      }
      setView({ kind: 'dir', rootId: root.id, path: [] });
    },
    actions: [
      [ICON.play, 'Play folder', () => playFolder(root, [])],
      [ICON.list, 'Add folder to playlist', b => pickPlaylist(b, () => lib.walkTracks(root, []))],
      [ICON.trash, 'Remove shared library', async () => {
        await lib.removeRoot(root.id);
        render();
      }, 'Remove library?']
    ]
  });
  li.dataset.remote = root.id;
  li._paint = () => {
    root = remote.remoteRoots().find(r => r.id === root.id) || root;
    const s = remote.status(root.id);
    li.dataset.state = s.state;
    paintRemoteStatus(li.querySelector('.local-sub'), s);
    const name = li.querySelector('.title-ellipsis');
    if (name.textContent !== root.name) name.textContent = root.name;
  };
  li._paint();
  return li;
}

// Download state of a shared track on screen.
function paintRemoteTrack(li) {
  const st = li._station;
  const done = remote.progress(st.rootId, st.path);
  const loading = done < 1 && remote.isDownloading(st.rootId, st.path);
  li.classList.toggle('p2p-loading', loading);
  li.classList.toggle('p2p-missing', done < 1 && !loading && !li._probed);
  const cell = li.querySelector('.local-dur');
  if (!cell) return;
  if (loading) {
    cell.textContent = `${Math.floor(done * 100)}%`;
  } else if (done === 1 && !li._probed) {
    // arrived: now its length and tags can be read
    li._probed = true;
    cell.textContent = '';
    durationQueue.push(li);
    pumpDurations();
  }
}

// Status updates of shared libraries (once a second): repaint in place, redraw
// the folder on screen only when its file list has just arrived.
let remoteSeen = '';
function onRemoteChanged() {
  if (!ctx) return;
  const known = remote.remoteRoots().map(r => `${r.id}:${remote.status(r.id).tracks}`).join();
  if (known !== remoteSeen) {
    remoteSeen = known;
    if (view.kind === 'dir' && remote.isRemoteId(view.rootId)) render();
  }
  ctx.list.querySelectorAll('li[data-remote]').forEach(li => li._paint());
  ctx.list.querySelectorAll('li.local-track.p2p').forEach(paintRemoteTrack);
}

// A listener came or went: update the counters in place, redraw when a share
// appeared, disappeared or changed its state (the marks on folders follow it).
let sharesSeen = '';
const sharesState = () => listShares().map(s => `${s.key}:${s.status}`).join('|');
function onSharesChanged() {
  if (!ctx || query) return;
  if (sharesState() !== sharesSeen) { render(); return; }
  ctx.list.querySelectorAll('li[data-share]').forEach(li => {
    const share = getShare(li.dataset.share);
    const sub = li.querySelector('.local-sub');
    if (share && sub) paintShareSub(sub, share);
  });
}

// ---- views ------------------------------------------------------------

// A section of the library home: a fixed title, a list that scrolls inside the section when it is long,
// and the "add" rows underneath that stay in view.
function group(head, items, footer = []) {
  const g = el('div', 'local-group');
  const body = el('div', 'local-group-body');
  body.append(...items);
  g.append(head, body);
  if (footer.length) {
    const foot = el('div', 'local-group-foot');
    foot.append(...footer);
    g.appendChild(foot);
  }
  return g;
}

async function homeRows() {
  const folderItems = [];
  const folderFoot = [];
  const roots = await lib.listRoots();
  const canAdd = lib.isLocalSupported();
  const hasDisk = roots.some(r => !r.remote);
  if (canAdd && !roots.length) folderFoot.push(dropZoneRow(true));
  const shownRoots = roots.filter(r => matches(r.name));
  for (const root of shownRoots) {
    if (root.remote) {
      remote.connect(root.id).catch(() => {});
      folderItems.push(remoteRootRow(root));
      continue;
    }
    const granted = await lib.hasAccess(root);
    folderItems.push(markShared(row({
      icon: granted ? ICON.folder : ICON.lock,
      label: root.name,
      cls: 'local-big',
      sub: granted ? '' : 'click to allow access',
      onClick: async () => {
        if (!granted && !(await lib.requestAccess(root))) return;
        setView({ kind: 'dir', rootId: root.id, path: [] });
      },
      actions: [
        [ICON.play, 'Play folder', () => playFolder(root, [])],
        [ICON.list, 'Add folder to playlist', b => pickPlaylist(b, () => lib.walkTracks(root, []))],
        [ICON.share, 'Share folder', () => shareFolder(root, [])],
        [ICON.trash, 'Remove folder from library', async () => {
          await stopSharesOf({ rootId: root.id });
          await lib.removeRoot(root.id);
          render();
        }, 'Remove folder?']
      ]
    }), { type: 'dir', rootId: root.id, path: [] }));
  }

  // With folders present, the compact drop zone sits under the last folder.
  if (canAdd && roots.length) folderFoot.push(dropZoneRow(!hasDisk));
  if (!canAdd && window.innerWidth > 768) {
    folderFoot.push(noticeRow('This browser cannot open folders from your computer. Click to see how to fix it.', showUnsupportedDialog));
  }
  if (!query) folderFoot.push(magnetRow());

  const listItems = [];
  const favs = lib.loadFavorites();
  if (matches('favorites')) {
    listItems.push(markShared(row({
      icon: ICON.heartFill,
      label: 'Favorites',
      sub: `${favs.length} track${favs.length === 1 ? '' : 's'}`,
      cls: 'local-fav-row local-big',
      onClick: () => setView({ kind: 'favorites' }),
      actions: [
        [ICON.play, 'Play favorites', () => playFavorites()],
        [ICON.share, 'Share favorites', () => shareFavorites()]
      ]
    }), { type: 'favorites' }));
  }
  const playlists = lib.loadPlaylists().filter(p => matches(p.name));
  for (const pl of playlists) {
    listItems.push(markShared(row({
      icon: ICON.playlist,
      label: pl.name,
      cls: 'local-big',
      sub: `${pl.tracks.length} track${pl.tracks.length === 1 ? '' : 's'}`,
      onClick: () => setView({ kind: 'playlist', id: pl.id }),
      actions: [
        [ICON.play, 'Play playlist', () => playPlaylist(pl.id)],
        [ICON.share, 'Share playlist', () => sharePlaylist(pl.id)],
        [ICON.edit, 'Rename', async b => {
          const name = await askName(b, { title: 'Rename playlist', value: pl.name });
          if (name) { lib.renamePlaylist(pl.id, name); render(); }
        }],
        [ICON.trash, 'Delete playlist', async () => {
          await stopSharesOf({ playlistId: pl.id });
          lib.deletePlaylist(pl.id);
          render();
        }, 'Delete playlist?']
      ]
    }), { type: 'playlist', id: pl.id }));
  }
  const newRow = row({
    icon: ICON.list,
    label: 'New playlist',
    cls: 'local-new',
    onClick: async () => {
      const name = await askName(newRow, { title: 'New playlist', ok: 'Create' });
      if (name) { const pl = lib.createPlaylist(name); setView({ kind: 'playlist', id: pl.id }); }
    }
  });
  const rows = [
    group(sectionRow('Folders'), folderItems, folderFoot),
    group(sectionRow('Playlists'), listItems, [newRow])
  ];
  const sharing = query ? null : sharingRows();
  if (sharing) {
    rows.push(group(sharing.head, sharing.items, sharing.footer));
  }
  return rows;
}

async function dirRows() {
  const root = await lib.getRoot(view.rootId);
  if (!root) { view = { kind: 'home' }; return homeRows(); }

  const crumbs = [{ label: 'Library', onClick: () => setView({ kind: 'home' }) }];
  crumbs.push({ label: root.name, onClick: view.path.length ? () => setView({ kind: 'dir', rootId: root.id, path: [] }) : null });
  view.path.forEach((p, i) => {
    const last = i === view.path.length - 1;
    crumbs.push({ label: p, onClick: last ? null : () => setView({ kind: 'dir', rootId: root.id, path: view.path.slice(0, i + 1) }) });
  });
  const head = crumbsRow(crumbs, [
    [ICON.play, 'Play this folder (incl. subfolders)', () => playFolder(root, view.path)],
    [ICON.list, 'Add this folder to playlist', b => pickPlaylist(b, () => lib.walkTracks(root, view.path))],
    ...ownOnly(root, [ICON.share, 'Share this folder', () => shareFolder(root, view.path)])
  ]);
  if (root.remote) remote.connect(root.id).catch(() => {});

  if (!(await lib.hasAccess(root))) {
    return [head, noticeRow('Browser access to this folder expired. Click to allow it again.', async () => {
      if (await lib.requestAccess(root)) render();
    })];
  }

  let listing;
  try {
    listing = await lib.listDir(root, view.path);
  } catch {
    return [head, noticeRow('This folder is no longer available.', () => setView({ kind: 'home' }))];
  }

  const rows = [head];
  // "Images", "Art", "Scans"... that hold only pictures are not folders to browse: their
  // pictures go into the gallery below the tracks
  const pictures = listing.images.map(n => [n]);
  const browsable = [];
  for (const d of listing.dirs) {
    if (!ART_DIR.test(d)) { browsable.push(d); continue; }
    try {
      const inner = await lib.listDir(root, [...view.path, d]);
      if (inner.images.length && !inner.files.length && !inner.dirs.length) {
        inner.images.forEach(n => pictures.push([d, n]));
        continue;
      }
    } catch (_) {}
    browsable.push(d);
  }
  const dirs = browsable.filter(matches);
  const files = listing.files.filter(matches);
  for (const d of dirs) {
    const path = [...view.path, d];
    rows.push(markShared(row({
      icon: ICON.folder,
      label: d,
      onClick: () => setView({ kind: 'dir', rootId: root.id, path }),
      actions: [
        [ICON.play, 'Play folder', () => playFolder(root, path)],
        [ICON.list, 'Add folder to playlist', b => pickPlaylist(b, () => lib.walkTracks(root, path))],
        ...ownOnly(root, [ICON.share, 'Share folder', () => shareFolder(root, path)])
      ]
    }), { type: 'dir', rootId: root.id, path }));
  }
  const stations = files.map(f => lib.makeStation({ rootId: root.id, path: [...view.path, f] }, root.name));
  stations.forEach((st, i) => rows.push(trackRow(st, i, () => ({ stations, start: i }))));
  if (!dirs.length && !files.length) {
    rows.push(noticeRow(query ? 'Nothing found.' : 'No audio files or subfolders here.'));
  }
  if (!query && pictures.length) rows.splice(1, 0, albumHeadRow(root, view.path, pictures, listing));
  return rows;
}

// ---- pictures found in the folder (album art, scans), shown below the tracks ----

const ART_DIR = /^(images?|imgs?|pictures?|pics?|photos?|art|artworks?|covers?|scans?|booklets?|extras?)$/i;
// Thumbnails are kept between renders (a render happens on every favourite toggle etc.),
// so big scans are not decoded again; only leaving My music frees them.
const THUMB_CACHE_MAX = 80;
const thumbCache = new Map();

function revokeGallery() {
  thumbCache.forEach(u => URL.revokeObjectURL(u));
  thumbCache.clear();
}

async function cachedThumb(rootId, filePath, file) {
  const key = `${rootId}/${filePath.join('/')}|${file.size}|${file.lastModified}`;
  if (thumbCache.has(key)) return thumbCache.get(key);
  const url = await thumbBlobUrl(file);
  thumbCache.set(key, url);
  if (thumbCache.size > THUMB_CACHE_MAX) {
    const oldest = thumbCache.keys().next().value;
    URL.revokeObjectURL(thumbCache.get(oldest));
    thumbCache.delete(oldest);
  }
  return url;
}

// A small JPEG, so a folder of big scans does not keep full-size bitmaps alive.
async function thumbBlobUrl(file) {
  try {
    const bmp = await createImageBitmap(file, { resizeWidth: 240, resizeQuality: 'medium' });
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close();
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    if (blob) return URL.createObjectURL(blob);
  } catch (_) {}
  return URL.createObjectURL(file);
}

function openLightbox(root, dirPath, names, start) {
  document.querySelector('.local-lightbox')?.remove();
  let i = start;
  let url = null;
  const box = el('div', 'local-lightbox');
  const img = el('img', 'local-lightbox-img');
  const cap = el('div', 'local-lightbox-cap');
  const prev = el('button', 'local-lightbox-nav prev', '‹');
  const next = el('button', 'local-lightbox-nav next', '›');
  const x = el('button', 'local-lightbox-close', '&times;');
  x.type = 'button';
  setTip(x, 'Close');
  box.append(img, cap, prev, next, x);

  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    if (url) URL.revokeObjectURL(url);
    box.remove();
  };
  const show = async n => {
    i = (n + names.length) % names.length;
    cap.textContent = `${names[i][names[i].length - 1]}  ·  ${i + 1} / ${names.length}`;
    try {
      const file = await lib.getFile(root.id, [...dirPath, ...names[i]]);
      const fresh = URL.createObjectURL(file);
      if (url) URL.revokeObjectURL(url);
      url = fresh;
      img.src = url;
    } catch (_) { toast('Could not open this picture'); }
  };
  const onKey = e => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'ArrowLeft') show(i - 1);
    else if (e.key === 'ArrowRight') show(i + 1);
  };
  x.onclick = e => { e.stopPropagation(); close(); };
  prev.onclick = e => { e.stopPropagation(); show(i - 1); };
  next.onclick = e => { e.stopPropagation(); show(i + 1); };
  if (names.length < 2) { prev.hidden = true; next.hidden = true; }
  box.onclick = e => { if (e.target !== img) close(); };
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(box);
  show(i);
}

// Album header above the track list: cover, folder name, track count and total length.
// A click on the cover opens the viewer with all the pictures of the folder.
function albumHeadRow(root, path, names, listing) {
  const li = el('li', 'local-mode local-albumhead');

  const art = el('button', 'local-albumhead-art');
  art.type = 'button';
  setTip(art, names.length > 1 ? `${names.length} pictures · click to view` : 'Click to view');
  art.onclick = () => openLightbox(root, path, names, 0);

  const text = el('div', 'local-albumhead-text');
  const title = el('div', 'local-albumhead-title');
  title.textContent = path.length ? path[path.length - 1] : root.name;
  const meta = el('div', 'local-albumhead-meta');
  const parts = [];
  if (listing.files.length) parts.push(`${listing.files.length} ${listing.files.length === 1 ? 'track' : 'tracks'}`);
  if (listing.dirs.length) parts.push(`${listing.dirs.length} ${listing.dirs.length === 1 ? 'folder' : 'folders'}`);
  const base = parts.join(' · ');
  meta.textContent = base;
  text.append(title, meta);
  li.append(art, text);

  // total length, once every track's duration is known (see updateAlbumTotal)
  li._setTotal = seconds => { meta.textContent = base ? `${base} · ${lib.formatDuration(seconds)}` : lib.formatDuration(seconds); };

  // called once the row is on screen; a render that was replaced meanwhile loads nothing
  li._load = async token => {
    try {
      const file = await lib.getFile(root.id, [...path, ...names[0]]);
      const url = await cachedThumb(root.id, [...path, ...names[0]], file);
      if (token !== renderToken) return;
      const img = el('img');
      img.alt = '';
      img.src = url;
      art.appendChild(img);
    } catch (_) {}
  };
  return li;
}

// Sums the cached durations of the tracks on screen; shows nothing until all are known.
function updateAlbumTotal() {
  const head = ctx && ctx.list.querySelector('li.local-albumhead');
  if (!head) return;
  let sum = 0;
  const tracks = ctx.list.querySelectorAll('li.local-track');
  if (!tracks.length) return;
  for (const li of tracks) {
    const d = lib.cachedDuration(li._station);
    if (d == null) return;
    sum += d;
  }
  head._setTotal(sum);
}

const SEARCH_LIMIT = 300;

function indexFor(root) {
  if (!searchIndex) searchIndex = new Map();
  if (!searchIndex.has(root.id)) searchIndex.set(root.id, lib.indexRoot(root));
  return searchIndex.get(root.id);
}

// Search runs over every added folder, not just the one on screen.
async function searchRows() {
  const words = query.split(/\s+/).filter(Boolean);
  const hit = (...parts) => {
    const text = parts.join(' ').toLowerCase();
    return words.every(w => text.includes(w));
  };
  const rows = [crumbsRow([
    { label: 'Library', onClick: () => setView({ kind: 'home' }) },
    { label: `Search: ${query}` }
  ])];
  const folderRows = [];
  const stations = [];
  let skipped = 0;
  let capped = false;

  for (const root of await lib.listRoots()) {
    if (!(await lib.hasAccess(root))) { skipped++; continue; }
    let idx;
    try { idx = await indexFor(root); } catch { skipped++; continue; }
    for (const path of idx.dirs) {
      if (folderRows.length >= SEARCH_LIMIT) { capped = true; break; }
      const name = path[path.length - 1];
      if (!hit(name)) continue;
      folderRows.push(row({
        icon: ICON.folder,
        label: name,
        sub: path.slice(0, -1).join(' / ') || root.name,
        onClick: () => setView({ kind: 'dir', rootId: root.id, path }),
        actions: [
          [ICON.play, 'Play folder', () => playFolder(root, path)],
          [ICON.list, 'Add folder to playlist', b => pickPlaylist(b, () => lib.walkTracks(root, path))]
        ]
      }));
    }
    for (const path of idx.files) {
      if (stations.length >= SEARCH_LIMIT) { capped = true; break; }
      const parent = path.length > 1 ? path[path.length - 2] : root.name;
      if (!hit(path[path.length - 1], parent)) continue;
      stations.push(lib.makeStation({ rootId: root.id, path }, root.name));
    }
  }

  rows.push(...folderRows);
  stations.forEach((st, i) => rows.push(trackRow(st, i, () => ({ stations, start: i }))));
  if (!folderRows.length && !stations.length) rows.push(noticeRow('Nothing found.'));
  if (capped) rows.push(noticeRow(`Showing the first ${SEARCH_LIMIT} matches. Refine the search to narrow it down.`));
  if (skipped) rows.push(noticeRow('Some folders need access again: open the Library and allow them.'));
  return rows;
}

async function playlistRows() {
  const pl = lib.getPlaylist(view.id);
  if (!pl) { view = { kind: 'home' }; return homeRows(); }
  const roots = await lib.listRoots();
  const rootName = id => (roots.find(r => r.id === id) || {}).name || '';

  const rows = [crumbsRow(
    [{ label: 'Library', onClick: () => setView({ kind: 'home' }) }, { label: pl.name }],
    [
      [ICON.play, 'Play playlist', () => playPlaylist(pl.id)],
      [ICON.share, 'Share playlist', () => sharePlaylist(pl.id)],
      [ICON.edit, 'Rename', async b => {
        const name = await askName(b, { title: 'Rename playlist', value: pl.name });
        if (name) { lib.renamePlaylist(pl.id, name); render(); }
      }],
      [ICON.trash, 'Delete playlist', async () => {
        await stopSharesOf({ playlistId: pl.id });
        lib.deletePlaylist(pl.id);
        setView({ kind: 'home' });
      }, 'Delete playlist?']
    ]
  )];

  const entries = pl.tracks.map((t, index) => ({ t, index, st: lib.makeStation(t, rootName(t.rootId)) }));
  const shown = entries.filter(e => matches(e.st.title));
  const stations = shown.map(e => e.st);
  shown.forEach((e, i) => {
    const li = trackRow(e.st, i, () => ({ stations, start: i }), query ? [] : [
      [ICON.up, 'Move up', () => { lib.moveTrack(pl.id, e.index, e.index - 1); render(); }],
      [ICON.down, 'Move down', () => { lib.moveTrack(pl.id, e.index, e.index + 1); render(); }],
      [ICON.trash, 'Remove from playlist', () => { lib.removeTrack(pl.id, e.index); render(); }]
    ]);
    // "Add to playlist" makes little sense inside a playlist; swap it for reorder/remove.
    li.querySelector('.local-act[aria-label="Add to playlist"]')?.remove();
    rows.push(li);
  });
  if (!shown.length) {
    rows.push(noticeRow(query ? 'Nothing found.' : 'Empty playlist. Browse a folder and press “+” on a track or folder to add it.'));
  }
  return rows;
}

async function favoritesRows() {
  const roots = await lib.listRoots();
  const rootName = id => (roots.find(r => r.id === id) || {}).name || '';
  const rows = [crumbsRow(
    [{ label: 'Library', onClick: () => setView({ kind: 'home' }) }, { label: 'Favorites' }],
    [
      [ICON.play, 'Play favorites', () => playFavorites()],
      [ICON.share, 'Share favorites', () => shareFavorites()]
    ]
  )];
  const shown = lib.loadFavorites()
    .map(t => lib.makeStation(t, rootName(t.rootId)))
    .filter(st => matches(st.title));
  shown.forEach((st, i) => rows.push(trackRow(st, i, () => ({ stations: shown, start: i }))));
  if (!shown.length) {
    rows.push(noticeRow(query ? 'Nothing found.' : 'No favorites yet. Press the heart on a track, or the heart button in the player.'));
  }
  return rows;
}

// The sections of the library home share the height of the list: a short section shows all its rows, the
// long ones split what is left and scroll inside themselves, so the list as a whole does not scroll.
const MIN_GROUP_BODY = 96;
let fitObserver = null;

function fitGroups() {
  if (!ctx || !ctx.scroller) return;
  const bodies = [...ctx.list.querySelectorAll(':scope > .local-group > .local-group-body')];
  if (!bodies.length) return;
  bodies.forEach(b => { b.style.maxHeight = 'none'; });
  const need = bodies.map(b => b.offsetHeight);
  const fixed = ctx.list.offsetHeight - need.reduce((a, b) => a + b, 0);
  const area = getComputedStyle(ctx.scroller);
  const box = getComputedStyle(ctx.list);
  const budget = ctx.scroller.clientHeight
    - parseFloat(area.paddingTop) - parseFloat(area.paddingBottom)
    - parseFloat(box.paddingTop) - parseFloat(box.paddingBottom)
    - fixed;
  if (need.reduce((a, b) => a + b, 0) <= budget) return; // everything fits as it is
  // water-filling: the shortest sections take what they need, the rest is split between the longer ones
  const order = need.map((n, i) => i).sort((a, b) => need[a] - need[b]);
  let left = budget;
  order.forEach((i, k) => {
    const share = Math.max(MIN_GROUP_BODY, left / (order.length - k));
    const size = Math.min(need[i], share);
    if (size < need[i]) bodies[i].style.maxHeight = `${Math.floor(size)}px`;
    left -= size;
  });
}

async function render(resetScroll = false, revealActive = false) {
  if (!ctx) return;
  const token = ++renderToken;
  sharesSeen = sharesState();
  let rows;
  try {
    rows = query && (view.kind === 'dir' || view.kind === 'home') ? await searchRows()
      : view.kind === 'dir' ? await dirRows()
      : view.kind === 'playlist' ? await playlistRows()
      : view.kind === 'favorites' ? await favoritesRows()
      : await homeRows();
  } catch (err) {
    console.warn('Local explorer error:', err);
    rows = [noticeRow('Something went wrong while reading the library.')];
  }
  if (token !== renderToken || !ctx) return;
  ctx.list.replaceChildren(...rows);
  fitGroups();
  ctx.list.querySelectorAll('li.local-albumhead').forEach(li => li._load && li._load(token));
  updateAlbumTotal();
  activeLi = ctx.list.querySelector('li.active[data-url]');
  watchDurations();
  if (resetScroll && ctx.scroller) ctx.scroller.scrollTo({ top: 0 });
  // after a random pick, bring the playing track into view inside its folder
  if (revealActive && activeLi) activeLi.scrollIntoView({ block: 'center' });
}

// ---- play helpers -----------------------------------------------------

async function playFolder(root, path) {
  if (!(await lib.hasAccess(root)) && !(await lib.requestAccess(root))) return;
  try {
    const tracks = await lib.walkTracks(root, path);
    if (!tracks.length) { toast('No audio files in this folder'); return; }
    ctx.playQueue(tracks.map(t => lib.makeStation(t, root.name)), 0);
  } catch {
    toast('Could not read this folder');
  }
}

async function playPlaylist(id) {
  const pl = lib.getPlaylist(id);
  if (!pl || !pl.tracks.length) { toast('Playlist is empty'); return; }
  const roots = await lib.listRoots();
  ctx.playQueue(pl.tracks.map(t => lib.makeStation(t, (roots.find(r => r.id === t.rootId) || {}).name || '')), 0);
}

async function playFavorites() {
  const favs = lib.loadFavorites();
  if (!favs.length) { toast('No favorites yet'); return; }
  const roots = await lib.listRoots();
  ctx.playQueue(favs.map(t => lib.makeStation(t, (roots.find(r => r.id === t.rootId) || {}).name || '')), 0);
}

// Random pick for the "Random track" button.
// - Playlist / favorites view: a random track from that list.
// - Folder browser (home or any folder): a random FOLDER (anywhere below the
//   current one, or in the whole library from home), then a random song in it.
//   That folder becomes the queue so playback carries on through the album.
export async function playRandom() {
  if (!ctx) return;
  const roots = await lib.listRoots();
  const nameOf = id => (roots.find(r => r.id === id) || {}).name || '';
  const pick = list => list[Math.floor(Math.random() * list.length)];
  let queue = [];
  let folderPick = null;
  try {
    if (view.kind === 'playlist' || view.kind === 'favorites') {
      queue = view.kind === 'playlist' ? (lib.getPlaylist(view.id) || { tracks: [] }).tracks : lib.loadFavorites();
    } else {
      const scopes = [];
      if (view.kind === 'dir') {
        const root = await lib.getRoot(view.rootId);
        if (root) scopes.push({ root, path: view.path });
      } else {
        roots.forEach(root => scopes.push({ root, path: [] }));
      }
      const folders = [];
      for (const { root, path } of scopes) {
        if (!(await lib.hasAccess(root)) && !(await lib.requestAccess(root))) continue;
        folders.push(...await lib.collectFolders(root, path));
      }
      if (folders.length) {
        const folder = pick(folders);
        folderPick = folder;
        queue = folder.files.map(name => ({ rootId: folder.rootId, path: [...folder.path, name] }));
      }
    }
  } catch {
    toast('Could not read the library');
    return;
  }
  if (!queue.length) { toast('Nothing to play here yet. Add a folder first.'); return; }
  const start = Math.floor(Math.random() * queue.length);
  ctx.playQueue(queue.map(t => lib.makeStation(t, nameOf(t.rootId))), start);
  // folder browser: jump into the album the track came from
  if (folderPick) setView({ kind: 'dir', rootId: folderPick.rootId, path: folderPick.path }, { reveal: true });
}

// ---- public API -------------------------------------------------------

export function enterLocalMode(context) {
  ctx = context;
  closePopover();
  query = '';
  view = lib.loadLastView();

  const addBtn = document.getElementById('localAddFolderBtn');
  if (addBtn) {
    // the folder icon takes you to the library (folders and playlists); adding a folder is the dashed row in there
    addBtn.onclick = () => setView({ kind: 'home' });
  }
  document.addEventListener('localFavoritesChanged', onFavoritesChanged);
  document.addEventListener('localSharesChanged', onSharesChanged);
  document.addEventListener('p2pChanged', onRemoteChanged);
  if (ctx.scroller) {
    ctx.scroller.addEventListener('dragover', onDragOver);
    ctx.scroller.addEventListener('dragleave', onDragLeave);
    ctx.scroller.addEventListener('drop', onDrop);
  }

  const input = document.getElementById('searchInput');
  const clear = document.getElementById('clearSearch');
  if (input) {
    input.placeholder = 'Search this view';
    let t;
    input.addEventListener('input', () => {
      query = input.value.trim().toLowerCase();
      if (!query) searchIndex = null;
      if (clear) clear.style.display = input.value ? 'block' : 'none';
      clearTimeout(t);
      t = setTimeout(() => render(), 250);
    });
  }
  if (clear) {
    clear.addEventListener('click', () => {
      query = '';
      searchIndex = null;
      input.value = '';
      clear.style.display = 'none';
      render();
    });
  }
  if (ctx.scroller && typeof ResizeObserver === 'function') {
    fitObserver = new ResizeObserver(() => fitGroups());
    fitObserver.observe(ctx.scroller);
  }
  render(true);
}

function onFavoritesChanged() {
  if (ctx) render();
}

// After a reload: play the track that was playing, within its folder, if the browser still allows
// reading that folder. It never opens a permission prompt on its own (that needs a click).
export async function restoreLastTrack() {
  try {
    const last = JSON.parse(localStorage.getItem('lastLocalTrack') || 'null');
    if (!ctx || !last || !last.rootId || !Array.isArray(last.path) || !last.path.length) return false;
    const root = await lib.getRoot(last.rootId);
    if (!root || !(await lib.hasAccess(root))) return false;
    const folder = last.path.slice(0, -1);
    const { files } = await lib.listDir(root, folder);
    const file = last.path[last.path.length - 1];
    const start = files.indexOf(file);
    if (start < 0 || !ctx) return false;
    const stations = files.map(f => lib.makeStation({ rootId: root.id, path: [...folder, f] }, root.name));
    ctx.playQueue(stations, start);
    setView({ kind: 'dir', rootId: root.id, path: folder }, { reveal: true });
    return true;
  } catch {
    return false;
  }
}

export function leaveLocalMode(keepTrack = false) {
  closeShareSheet();
  document.querySelector('.local-lightbox')?.remove();
  revokeGallery();
  if (durationObserver) durationObserver.disconnect();
  durationObserver = null;
  durationQueue = [];
  document.removeEventListener('localFavoritesChanged', onFavoritesChanged);
  document.removeEventListener('localSharesChanged', onSharesChanged);
  document.removeEventListener('p2pChanged', onRemoteChanged);
  if (fitObserver) { fitObserver.disconnect(); fitObserver = null; }
  if (ctx && ctx.scroller) {
    ctx.scroller.removeEventListener('dragover', onDragOver);
    ctx.scroller.removeEventListener('dragleave', onDragLeave);
    ctx.scroller.removeEventListener('drop', onDrop);
    ctx.scroller.classList.remove('drag-over');
  }
  ctx = null;
  activeLi = null;
  closePopover();
  if (!keepTrack) lib.releaseTrack();
}

// Click on the "now playing" bar: jump back to the folder of the track that is playing,
// wherever the browser is right now (another folder, a playlist, favorites, the home screen).
export function revealPlaying() {
  if (!ctx) return;
  const st = (window.currentPlaylist || []).find(x => x && x.local && x.url === window.currentStationUrl);
  if (!st || !st.path) return;
  const dir = st.path.slice(0, -1);
  const here = view.kind === 'dir' && view.rootId === st.rootId
    && view.path.length === dir.length && view.path.every((p, i) => p === dir[i]);
  if (here && !query) {
    // already in that folder: just bring the playing row into view
    if (activeLi) activeLi.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }
  setView({ kind: 'dir', rootId: st.rootId, path: dir }, { reveal: true });
}

export function syncActive() {
  if (!ctx) return;
  const cur = window.currentStationUrl;
  ctx.list.querySelectorAll('li[data-url]').forEach(li => {
    li.classList.toggle('active', li.dataset.url === cur);
    li.style.setProperty('--buffer-percent', '0%');
  });
  activeLi = ctx.list.querySelector('li.active[data-url]');
}

export function setLocalProgress(percent) {
  if (activeLi) activeLi.style.setProperty('--buffer-percent', percent + '%');
}

// ---- "browser can't do this" help dialog ------------------------------

async function describeUnsupported() {
  const ua = navigator.userAgent;
  const isBrave = !!(navigator.brave && (await navigator.brave.isBrave().catch(() => false)));
  if (isBrave) {
    return {
      title: 'Turn on folder access in Brave',
      intro: 'Brave keeps this feature switched off by default. It takes about 30 seconds to enable:',
      steps: [
        'Copy the address below and paste it into a new tab.',
        'Set “File System Access API” to Enabled.',
        'Click Relaunch at the bottom, then come back to FONY.'
      ],
      flag: 'brave://flags/#file-system-access-api'
    };
  }
  if (/firefox/i.test(ua) || (/safari/i.test(ua) && !/chrome|chromium|crios|edg|opr/i.test(ua))) {
    return {
      title: 'My music folders need a different browser',
      intro: 'Firefox and Safari can’t give websites access to folders on your computer. Open FONY in Chrome, Edge, Opera or Brave to add folders to My music.',
      steps: []
    };
  }
  if (!window.isSecureContext) {
    return {
      title: 'Open FONY over a secure address',
      intro: 'Folder access only works on https:// pages (or localhost). Open FONY through its https:// address and try again.',
      steps: []
    };
  }
  return {
    title: 'Folder access isn’t available here',
    intro: 'This window can’t open local folders. Try opening FONY in a regular Chrome, Edge, Opera or Brave tab.',
    steps: []
  };
}

export async function showUnsupportedDialog() {
  document.querySelector('.local-help')?.remove();
  const info = await describeUnsupported();
  const overlay = el('div', 'local-help');
  const box = el('div', 'local-help-box');
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };

  const h = el('h3', 'local-help-title');
  h.textContent = info.title;
  const p = el('p', 'local-help-text');
  p.textContent = info.intro;
  box.append(h, p);

  if (info.steps.length) {
    const ol = el('ol', 'local-help-steps');
    info.steps.forEach(t => { const li = el('li'); li.textContent = t; ol.appendChild(li); });
    box.appendChild(ol);
  }
  if (info.flag) {
    const row = el('div', 'local-help-flag');
    const code = el('code');
    code.textContent = info.flag;
    const copy = el('button', 'local-pop-btn');
    copy.type = 'button';
    copy.textContent = 'Copy';
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(info.flag);
        copy.textContent = 'Copied!';
      } catch {
        const r = document.createRange();
        r.selectNodeContents(code);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
        copy.textContent = 'Press Ctrl+C';
      }
    };
    row.append(code, copy);
    box.appendChild(row);
    const note = el('p', 'local-help-note');
    note.textContent = 'Browsers don’t allow websites to open this page for you, so it has to be pasted manually.';
    box.appendChild(note);
  }

  const ok = el('button', 'local-pop-btn local-help-close');
  ok.type = 'button';
  ok.textContent = 'Got it';
  ok.onclick = close;
  box.appendChild(ok);
  overlay.appendChild(box);
  overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
}
