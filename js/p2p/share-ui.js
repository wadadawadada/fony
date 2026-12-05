// Screens of the P2P sharing (consent, preparing, link and QR code, stopping).
// Like the Nostr sign-in they live in the list area: the player stays visible.
import { startShare, stopShare, stopAll, resumeShare, getShare, shareKey } from './share.js';
import { formatSize } from './webtorrent.js';

const QR_LIB = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm';
// the terms changed (sharing now comes back by itself), so ask again
const CONSENT_KEY = 'p2pShareConsent2';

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
function sheet(title, onClose) {
  closeShareSheet();
  const area = document.getElementById('playlistContent');
  const host = area.parentElement;
  const root = el('div', 'p2p-sheet');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', title);

  const head = el('div', 'p2p-sheet-head');
  const x = button('×', 'p2p-sheet-close', () => close());
  x.setAttribute('aria-label', 'Close');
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

function askConsent() {
  if (localStorage.getItem(CONSENT_KEY)) return Promise.resolve(true);
  return new Promise(resolve => {
    let answer = false;
    const s = sheet('Share peer-to-peer?', () => resolve(answer));
    s.box.append(
      el('p', 'p2p-text', 'Your files go directly from this browser to the listener’s device. FONY does not upload or store them.'),
      el('p', 'p2p-text', 'Anyone who has the link can listen and download, and peers can see your IP address. Share only music you have the right to share.'),
      el('p', 'p2p-note', 'Music is available while a FONY tab is open. Sharing starts again on your next visit, until you stop it.'),
      button('I understand, share', 'p2p-primary', () => {
        answer = true;
        localStorage.setItem(CONSENT_KEY, '1');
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

async function copy(text, btn) {
  const label = btn.textContent;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = 'Copied!';
  } catch {
    btn.textContent = 'Copy failed';
  }
  setTimeout(() => { btn.textContent = label; }, 1500);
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

export function showShare(share) {
  let timer = null;
  const s = sheet(share.label, () => clearInterval(timer));
  const status = el('div', 'p2p-status');
  const update = () => {
    if (!s.root.isConnected) return;
    if (getShare(share.key) !== share) { s.close(); return; } // stopped elsewhere
    const peers = share.peers;
    status.classList.toggle('on', peers > 0);
    status.textContent = `${share.count} track${share.count === 1 ? '' : 's'} · ${formatSize(share.size)} · `
      + (peers ? `${peers} listener${peers === 1 ? '' : 's'}` : 'waiting for a listener');
  };

  const qr = el('div', 'p2p-qr');
  const linkRow = el('div', 'p2p-pill');
  const link = el('input', 'p2p-pill-input share-link');
  link.readOnly = true;
  link.value = share.link;
  link.setAttribute('aria-label', 'Listening link');
  link.onfocus = () => link.select();
  const copyLink = button('Copy', 'p2p-pill-btn', () => copy(share.link, copyLink));
  linkRow.append(link, copyLink);

  const copyMagnet = button('Copy magnet link', 'p2p-link-btn', () => copy(share.magnet, copyMagnet));
  const actions = el('div', 'p2p-actions');
  actions.append(copyMagnet, button('Stop sharing', 'p2p-link-btn danger', () => { stopShare(share.key); s.close(); }));

  s.box.append(status, qr, el('p', 'p2p-note', 'Scan or open the link on the other device, and keep this tab open while it listens.'));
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
    const share = await resumeShare(key, { ask: true });
    if (share && share.status === 'active') showShare(share);
    return;
  }
  if (!(await askConsent())) return;

  const abort = new AbortController();
  let finished = false;
  const s = sheet(label, () => { if (!finished) abort.abort(); });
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
