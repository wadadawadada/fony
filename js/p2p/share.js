// Seeding local music over WebTorrent. Pieces are read straight from the files
// on disk: nothing is copied or uploaded anywhere, so a share only lives as long
// as this tab stays open.
import { getClient, magnetFor, listenLink, TRACKERS } from './webtorrent.js';
import { getFile } from '../local-library.js';

const shares = new Map(); // key (what was shared) -> share

function changed() {
  document.dispatchEvent(new Event('localSharesChanged'));
}

export function listShares() {
  return [...shares.values()];
}

// A read-only chunk store over a list of files laid end to end, in torrent order.
class FileStore {
  constructor(files, chunkLength) {
    this.chunkLength = chunkLength;
    this.files = [];
    let offset = 0;
    for (const file of files) {
      this.files.push({ file, start: offset, end: offset + file.size });
      offset += file.size;
    }
    this.length = offset;
  }

  get(index, opts, cb) {
    if (typeof opts === 'function') [opts, cb] = [{}, opts];
    const pieceStart = index * this.chunkLength;
    const pieceEnd = Math.min(pieceStart + this.chunkLength, this.length);
    const from = pieceStart + ((opts && opts.offset) || 0);
    const to = opts && opts.length != null ? from + opts.length : pieceEnd;
    const parts = this.files
      .filter(f => f.end > from && f.start < to)
      .map(f => f.file.slice(Math.max(0, from - f.start), Math.min(f.file.size, to - f.start)));
    new Blob(parts).arrayBuffer().then(
      buf => cb(null, new Uint8Array(buf)),
      err => cb(err) // the file was changed or removed on disk
    );
  }

  put(index, buf, cb) { queueMicrotask(() => cb && cb(null)); }
  close(cb) { queueMicrotask(() => cb && cb(null)); }
  destroy(cb) { this.close(cb); }
}

// Same piece length for the same total size, so sharing the same music again
// gives the same link.
function pieceLengthFor(total) {
  const exp = Math.ceil(Math.log2(Math.max(1, total / 1000)));
  return 2 ** Math.min(22, Math.max(14, exp));
}

// Torrent paths may not hold separators or start with a dot.
const safeName = s => String(s).replace(/[\\/:*?"<>|]+/g, '_').replace(/^[.\s]+/, '').trim() || 'music';

// tracks: [{ rootId, path, name }] where name is the path inside the share.
export async function startShare({ key, label, tracks, onProgress, signal }) {
  const existing = shares.get(key);
  if (existing) await stopShare(key);

  const cancelled = () => {
    if (signal && signal.aborted) throw new DOMException('Cancelled', 'AbortError');
  };
  const name = safeName(label);
  const files = [];
  const names = [];
  for (const t of tracks) {
    cancelled();
    let file;
    try { file = await getFile(t.rootId, t.path); } catch { continue; } // gone from disk
    if (!file.size) continue;
    files.push(file);
    names.push(t.name.split('/').map(safeName).join('/'));
  }
  if (!files.length) throw new Error('No readable audio files');

  // one file makes a single-file torrent, which is named after the file itself
  const single = files.length === 1;
  files.forEach((f, i) => {
    const path = single ? names[i].split('/').pop() : `${name}/${names[i]}`;
    Object.defineProperty(f, 'fullPath', { value: path, configurable: true });
  });
  const size = files.reduce((sum, f) => sum + f.size, 0);
  const pieceLength = pieceLengthFor(size);

  const wt = await getClient();
  cancelled();
  const torrent = await new Promise((resolve, reject) => {
    const opts = {
      pieceLength,
      announce: TRACKERS,
      announceList: TRACKERS.map(t => [t]),
      preloadedStore: new FileStore(files, pieceLength),
      storeCacheSlots: 4,
      onProgress: (done, total) => onProgress && onProgress(Math.min(1, done / total))
    };
    if (!single) opts.name = name;
    let t = null;
    const abort = () => {
      if (t && !t.destroyed) t.destroy();
      reject(new DOMException('Cancelled', 'AbortError'));
    };
    if (signal) signal.addEventListener('abort', abort, { once: true });
    t = wt.seed(files, opts, ready => {
      if (signal) signal.removeEventListener('abort', abort);
      resolve(ready);
    });
    t.once('error', reject);
  });

  const share = {
    key,
    label,
    torrent,
    size,
    count: files.length,
    infoHash: torrent.infoHash,
    magnet: magnetFor(torrent.infoHash, name),
    link: listenLink(torrent.infoHash, name),
    get peers() { return torrent.destroyed ? 0 : torrent.numPeers; }
  };
  shares.set(key, share);
  torrent.on('wire', wire => {
    changed();
    wire.once('close', () => setTimeout(changed, 0));
  });
  syncUnloadGuard();
  changed();
  return share;
}

export async function stopShare(key) {
  const share = shares.get(key);
  if (!share) return;
  shares.delete(key);
  syncUnloadGuard();
  if (!share.torrent.destroyed) await (await getClient()).remove(share.torrent).catch(() => {});
  changed();
}

// Closing or reloading the tab ends the sharing, so let the browser ask first.
function onBeforeUnload(e) {
  e.preventDefault();
  e.returnValue = '';
}

function syncUnloadGuard() {
  if (shares.size) window.addEventListener('beforeunload', onBeforeUnload);
  else window.removeEventListener('beforeunload', onBeforeUnload);
}
