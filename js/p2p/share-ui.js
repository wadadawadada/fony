// Screens of the P2P sharing (consent, preparing, link and QR code, stopping).
// Like the Nostr sign-in they live in the list area: the player stays visible.
import { startShare, stopShare, stopAll, resumeShare, getShare, shareKey } from './share.js';
import { formatSize } from './webtorrent.js';
import * as lib from '../local-library.js';

const QR_LIB = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm';
let closeCurrent = null;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label, cls, onClick) {
  const b = el('button', cls, label);
  b.type = 'button';
  b.onclick = onClick;
  return b;
}

export function closeShareSheet() {
  if (closeCurrent) closeCurrent();
}

// A panel laid exactly over the list.
function sheet(title, onClose, icon) {
  closeShareSheet();
  const area = document.getElementById('playlistContent');
  const host = area.parentElement;
  const root = el('div', 'p2p-sheet');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', title);

  const head = el('div', 'p2p-sheet-head');
  const x = button('×', 'p2p-sheet-close', () => close());
  x.setAttribute('aria-label', 'Close');
  if (icon) {
    const mark = el('span', 'p2p-sheet-icon');
    mark.innerHTML = icon;
    head.appendChild(mark);
  }
  head.append(el('h3', 'p2p-sheet-title', title), x);
  const box = el('div', 'p2p-sheet-body');
  root.append(head, box);

  const place = () => {
    root.style.top = area.offsetTop + 'px';
    root.style.left = area.offsetLeft + 'px';
    root.style.width = area.offsetWidth + 'px';
    root.style.height = area.offsetHeight + 'px';
  };
  const observer = new ResizeObserver(place);
  const close = () => {
    if (closeCurrent !== close) return;
    closeCurrent = null;
    observer.disconnect();
    root.remove();
    area.style.visibility = '';
    document.removeEventListener('keydown', onKey, true);
    if (onClose) onClose();
  };
  const onKey = e => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
  };
  document.addEventListener('keydown', onKey, true);
  host.appendChild(root);
  place();
  area.style.visibility = 'hidden';   // the list must not show through
  observer.observe(area);
  observer.observe(host);
  closeCurrent = close;
  return { root, box, close };
}

// Asked every time sharing is started by the user, not remembered.
function askConsent() {
  return new Promise(resolve => {
    let answer = false;
    const s = sheet('Share peer-to-peer?', () => resolve(answer));
    s.box.append(
      el('p', 'p2p-text', 'Your files go directly from this browser to the listener’s device. FONY does not upload or store them.'),
      el('p', 'p2p-text', 'Anyone who has the link can listen and download, and peers can see your IP address. Share only music you have the right to share.'),
      el('p', 'p2p-note', 'Music is available while a FONY tab is open. Sharing starts again on your next visit, until you stop it.'),
      button('I understand, share', 'p2p-primary', () => {
        answer = true;
        s.close();
      }),
      button('Cancel', 'p2p-link-btn', () => s.close())
    );
  });
}

export function confirmStopAll() {
  const s = sheet('Stop all sharing?');
  s.box.append(
    el('p', 'p2p-text', 'Nobody will be able to listen through your links. Music already downloaded stays with them.'),
    button('Stop all', 'p2p-primary danger', () => { s.close(); stopAll(); }),
    button('Cancel', 'p2p-link-btn', () => s.close())
  );
}

const svg = d => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON_COPY = svg('<rect x="9" y="9" width="12" height="12" rx="2.500"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>');
// what is being shared: a folder, a playlist or the favorites
const SOURCE_ICONS = {
  dir: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2.500h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  playlist: svg('<path d="M4 6h12M4 11h12M4 16h7"/><path d="M19 4v10"/><circle cx="17" cy="15" r="2.500"/>'),
  favorites: svg('<path d="M12 20.500s-8-4.700-8-10.700A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8 2.800c0 6-8 10.700-8 10.700z"/>')
};
const sourceIcon = source => SOURCE_ICONS[source && source.type] || SOURCE_ICONS.dir;

const ICON_DONE = svg('<path d="M5 12.500l4.500 4.500L19 7.500"/>');
const ICON_FAIL = svg('<path d="M6 6l12 12M18 6L6 18"/>');

// A button that only holds an icon.
function iconButton(icon, label, onClick) {
  const b = button('', 'p2p-pill-btn icon', onClick);
  b.innerHTML = icon;
  b.setAttribute('aria-label', label);
  b.title = label;
  return b;
}

async function copy(text, btn) {
  const icon = btn.classList.contains('icon');
  const html = btn.innerHTML;
  let ok = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    ok = false;
  }
  if (icon) btn.innerHTML = ok ? ICON_DONE : ICON_FAIL;
  else btn.textContent = ok ? 'Copied!' : 'Copy failed';
  setTimeout(() => { btn.innerHTML = html; }, 1500);
}

async function drawQr(holder, text) {
  try {
    const qrcode = (await import(QR_LIB)).default;
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const img = el('img');
    img.alt = 'QR code with the listening link';
    img.src = qr.createDataURL(6, 0);
    holder.appendChild(img);
  } catch {
    holder.remove(); // the link below still works
  }
}

// An address of this computer only: another device cannot open it.
const isLocalAddress = () => /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(location.hostname);


// Folders that may have album art: the shared folder's subfolders, or the folders of the listed tracks.
async function coverFolders(source) {
  if (source.type === 'dir') {
    const root = await lib.getRoot(source.rootId);
    return root ? (await lib.collectFolders(root, source.path)).map(f => ({ rootId: f.rootId, path: f.path })) : [];
  }
  const tracks = (source.type === 'playlist' ? lib.getPlaylist(source.id)?.tracks : lib.loadFavorites()) || [];
  const seen = new Set();
  const out = [];
  for (const t of tracks) {
    if (String(t.rootId).startsWith('p2p-')) continue;
    const path = t.path.slice(0, -1);
    const k = t.rootId + '/' + path.join('/');
    if (!seen.has(k)) { seen.add(k); out.push({ rootId: t.rootId, path }); }
  }
  return out;
}

// Up to 9 covers from different folders. Pictures on the disk first; folders without one get the
// release cover from Discogs. Object URLs (blob:) are revoked by the caller.
async function loadCovers(source, isGone) {
  const folders = (await coverFolders(source)).sort(() => Math.random() - 0.5).slice(0, 30);
  const urls = [];
  const bare = [];
  for (const f of folders) {
    if (isGone() || urls.length >= 9) break;
    const url = await lib.folderCover(f.rootId, f.path);
    if (url) urls.push(url); else bare.push(f);
  }
  for (const f of bare.slice(0, 9)) {
    if (isGone() || urls.length >= 9) break;
    const url = await lib.folderCover(f.rootId, f.path, { online: true });
    if (url && !urls.includes(url)) urls.push(url);
  }
  return urls;
}

const revoke = u => { if (u.startsWith('blob:')) URL.revokeObjectURL(u); };

// One stat: an icon and a big value over a small caption.
function stat(label, icon) {
  const box = el('div', 'p2p-stat');
  const top = el('div', 'p2p-stat-top');
  const value = el('b', 'p2p-stat-value');
  top.insertAdjacentHTML('beforeend', icon);
  top.appendChild(value);
  box.append(top, el('span', 'p2p-stat-label', label));
  return { box, value };
}

const STAT_ICONS = {
  tracks: svg('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
  size: svg('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.700 3.600 3 8 3s8-1.300 8-3V6"/><path d="M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3"/>'),
  listening: svg('<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><path d="M4 15a2 2 0 0 1 2-2h1v7H6a2 2 0 0 1-2-2zM20 15a2 2 0 0 0-2-2h-1v7h1a2 2 0 0 0 2-2z"/>')
};

// Sets a stat value; a changed value gives a little bump.
function setStat(st, text) {
  if (st.value.textContent === text) return;
  const first = st.value.textContent === '';
  st.value.textContent = text;
  if (first) return;
  st.value.classList.remove('bump');
  void st.value.offsetWidth;
  st.value.classList.add('bump');
}

export function showShare(share) {
  let timer = null;
  let covers = [];
  let closed = false;
  const s = sheet(share.label, () => { closed = true; clearInterval(timer); covers.forEach(revoke); }, sourceIcon(share.source));
  s.box.classList.add('p2p-live');

  // the music's own album art behind everything: one cover, or a collage when there are several
  loadCovers(share.source, () => closed).then(urls => {
    if (closed || !urls.length) { urls.forEach(revoke); return; }
    covers = urls;
    const tiles = [9, 4, 2, 1].find(n => n <= urls.length);
    const cols = tiles === 9 ? 3 : tiles >= 2 ? 2 : 1;
    const art = el('div', 'p2p-art');
    art.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    art.style.gridTemplateRows = `repeat(${tiles / cols}, 1fr)`;
    urls.slice(0, tiles).forEach((u, i) => {
      const tile = el('i');
      tile.style.backgroundImage = `url("${u}")`;
      tile.style.animationDelay = `${i * 90}ms`;
      art.appendChild(tile);
    });
    s.root.prepend(art);
  }).catch(() => {});

  const tracks = stat('tracks', STAT_ICONS.tracks);
  const size = stat('size', STAT_ICONS.size);
  const listeners = stat('listening', STAT_ICONS.listening);
  listeners.box.classList.add('p2p-stat-peers');
  const stats = el('div', 'p2p-stats');
  stats.append(tracks.box, size.box, listeners.box);

    const stage = el('div', 'p2p-stage');
  const qr = el('div', 'p2p-qr');
  stage.append(qr);

  const toast = el('div', 'p2p-toast');
  toast.setAttribute('aria-live', 'polite');
  let toastTimer = null;
  const say = text => {
    clearTimeout(toastTimer);
    toast.textContent = text;
    toast.classList.remove('show');
    void toast.offsetWidth;
    toast.classList.add('show');
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
  };

  let shownPeers = -1;
  const showPeers = peers => {
    if (peers === shownPeers) return;
    const joined = shownPeers >= 0 && peers > shownPeers;
    const left = shownPeers >= 0 && peers < shownPeers;
    shownPeers = peers;
    stage.classList.toggle('live', peers > 0);
    listeners.box.classList.toggle('on', peers > 0);
    if (joined) {
      say(peers === 1 ? '🎧 A listener joined' : `🎧 ${peers} listeners now`);
    } else if (left) {
      say(peers ? `${peers} listener${peers === 1 ? '' : 's'} left` : 'The listener left');
    }
  };

  const update = () => {
    if (!s.root.isConnected) return;
    if (getShare(share.key) !== share) { s.close(); return; } // stopped elsewhere
    setStat(tracks, String(share.count));
    setStat(size, formatSize(share.size));
    setStat(listeners, String(share.peers));
    showPeers(share.peers);
    waiting.textContent = share.peers ? 'Listening right now' : 'Waiting for a listener…';
  };

  const waiting = el('p', 'p2p-waiting');
  const linkRow = el('div', 'p2p-pill');
  const link = el('input', 'p2p-pill-input share-link');
  link.readOnly = true;
  link.value = share.link;
  link.setAttribute('aria-label', 'Listening link');
  link.onfocus = () => link.select();
  const copyLink = iconButton(ICON_COPY, 'Copy link', () => copy(share.link, copyLink));
  linkRow.append(link, copyLink);

  const copyMagnet = button('Copy magnet link', 'p2p-link-btn', () => copy(share.magnet, copyMagnet));
  const actions = el('div', 'p2p-actions');
  actions.append(copyMagnet, button('Stop sharing', 'p2p-link-btn danger', () => { stopShare(share.key); s.close(); }));

  s.box.append(stats, stage, waiting, toast, el('p', 'p2p-note', 'Scan or open the link on the other device, and keep this tab open while it listens.'));
  if (share.linkChanged) s.box.appendChild(el('p', 'p2p-note warn', 'The music has changed since last time, so this is a new link. The old one no longer works.'));
  if (isLocalAddress()) s.box.appendChild(el('p', 'p2p-note warn', `This link starts with ${location.host}, which only works on this computer. Share from the published site to listen elsewhere.`));
  s.box.append(linkRow, actions);
  update();
  timer = setInterval(update, 1000);
  drawQr(qr, share.link);
}

// source: what to share, see startShare() in share.js.
export async function shareFlow({ label, source }) {
  const key = shareKey(source);
  const known = getShare(key);
  if (known) {
    if (known.status === 'active') return showShare(known);
    if (known.status === 'starting') return;
    if (!(await askConsent())) return;
    const share = await resumeShare(key, { ask: true });
    if (share && share.status === 'active') showShare(share);
    return;
  }
  if (!(await askConsent())) return;

  const abort = new AbortController();
  let finished = false;
  const s = sheet(label, () => { if (!finished) abort.abort(); }, sourceIcon(source));
  const status = el('p', 'p2p-text', 'Reading and fingerprinting the music…');
  const bar = el('progress', 'p2p-progress');
  bar.max = 1;
  s.box.append(status, bar, button('Cancel', 'p2p-link-btn', () => s.close()));

  try {
    const share = await startShare({ label, source, signal: abort.signal, onProgress: p => { bar.value = p; } });
    finished = true;
    // not if the screen was closed or replaced meanwhile
    if (s.root.isConnected) showShare(share);
  } catch (err) {
    finished = true;
    if (err && err.name === 'AbortError') return;
    console.warn('Share failed:', err);
    status.textContent = `Could not share this: ${err.message || err.name || 'error'}`;
    bar.remove();
  }
}
