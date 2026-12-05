// Dialogs of the P2P sharing: preparing a share, its link and QR code, and
// opening someone's magnet link.
import { startShare, stopShare, listShares } from './share.js';
import { formatSize, AUDIO_EXT } from './webtorrent.js';

const QR_LIB = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm';
const CONSENT_KEY = 'p2pShareConsent';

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

// Same look as the other in-app dialogs of My music.
function dialog(title, onClose) {
  document.querySelector('.local-help')?.remove();
  const overlay = el('div', 'local-help share');
  const box = el('div', 'local-help-box');
  box.appendChild(el('h3', 'local-help-title', title));
  const close = () => {
    if (!overlay.isConnected) return;
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    if (onClose) onClose();
  };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', onKey, true);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  return { overlay, box, close };
}

function askConsent() {
  if (localStorage.getItem(CONSENT_KEY)) return Promise.resolve(true);
  return new Promise(resolve => {
    let answer = false;
    const d = dialog('Share music peer-to-peer?', () => resolve(answer));
    d.box.append(
      el('p', 'local-help-text', 'Your files go directly from this browser to the listener’s device. FONY does not upload or store them.'),
      el('p', 'local-help-text', 'Anyone who has the link can listen and download, and peers can see your IP address. Share only music you have the right to share.'),
      el('p', 'local-help-note', 'Sharing works while this tab stays open.')
    );
    const row = el('div', 'local-confirm-row');
    row.append(
      button('Cancel', 'local-pop-item', d.close),
      button('I understand', 'local-pop-btn', () => {
        answer = true;
        localStorage.setItem(CONSENT_KEY, '1');
        d.close();
      })
    );
    d.box.appendChild(row);
  });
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
    img.src = qr.createDataURL(6, 4);
    holder.appendChild(img);
  } catch {
    holder.remove(); // the link below still works
  }
}

export function showShare(share) {
  let timer = null;
  const d = dialog(`Sharing “${share.label}”`, () => clearInterval(timer));
  const status = el('p', 'local-help-text share-status');
  const update = () => {
    const peers = share.peers;
    status.textContent = `${share.count} track${share.count === 1 ? '' : 's'} · ${formatSize(share.size)} · `
      + (peers ? `${peers} listener${peers === 1 ? '' : 's'} connected` : 'waiting for a listener');
  };
  update();
  timer = setInterval(update, 1000);

  const qr = el('div', 'share-qr');
  const link = el('input', 'local-pop-input share-link');
  link.readOnly = true;
  link.value = share.link;
  link.onfocus = () => link.select();

  const row = el('div', 'share-row');
  const copyLink = button('Copy link', 'local-pop-btn', () => copy(share.link, copyLink));
  const copyMagnet = button('Copy magnet', 'local-pop-item', () => copy(share.magnet, copyMagnet));
  row.append(copyLink, copyMagnet);

  const bottom = el('div', 'local-confirm-row');
  bottom.append(
    button('Stop sharing', 'local-pop-item', () => { stopShare(share.key); d.close(); }),
    button('Done', 'local-pop-btn', d.close)
  );

  d.box.append(
    status,
    el('p', 'local-help-text', 'Scan the code or open the link on the other device. Keep this tab open while it listens.'),
    qr, link, row, bottom
  );
  drawQr(qr, share.link);
}

// getTracks() resolves to [{ rootId, path, name }].
export async function shareFlow({ key, label, getTracks }) {
  const running = listShares().find(s => s.key === key);
  if (running) return showShare(running);
  if (!(await askConsent())) return;

  const abort = new AbortController();
  let finished = false;
  const d = dialog(`Preparing “${label}”`, () => { if (!finished) abort.abort(); });
  const status = el('p', 'local-help-text', 'Reading the folder…');
  const bar = el('progress', 'share-progress');
  bar.max = 1;
  const row = el('div', 'local-confirm-row');
  row.appendChild(button('Cancel', 'local-pop-item', d.close));
  d.box.append(status, bar, row);

  try {
    const tracks = (await getTracks()).filter(t => AUDIO_EXT.test(t.name));
    if (abort.signal.aborted) return;
    if (!tracks.length) {
      status.textContent = 'There are no audio files to share here.';
      bar.remove();
      finished = true;
      return;
    }
    status.textContent = `Fingerprinting ${tracks.length} track${tracks.length === 1 ? '' : 's'}…`;
    const share = await startShare({
      key,
      label,
      tracks,
      signal: abort.signal,
      onProgress: p => { bar.value = p; }
    });
    finished = true;
    showShare(share);
  } catch (err) {
    finished = true;
    if (err && err.name === 'AbortError') return;
    console.warn('Share failed:', err);
    status.textContent = `Could not share this: ${err.message || err.name || 'error'}`;
    bar.remove();
  }
}
