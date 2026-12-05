// Seeding local music over WebTorrent. Pieces are read straight from the files
// on disk: nothing is copied or uploaded anywhere, so music is only available
// while a FONY tab is open.
//
// What is shared is remembered (IndexedDB, this device only, not part of the
// backups) and starts again on the next visit until it is stopped.
import { getClient, magnetFor, listenLink, TRACKERS, AUDIO_EXT } from './webtorrent.js';
import * as lib from '../local-library.js';

const DB_NAME = 'fony-p2p';
const STORE = 'shares';

// key (what is shared) -> share. status: 'starting' | 'active' | 'paused' | 'error'
const shares = new Map();
let restored = null;

// a second tab must not keep seeding what was stopped here
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('fony-p2p') : null;
if (channel) channel.onmessage = e => { if (e.data && e.data.stop) halt(e.data.stop); };

function changed() {
  document.dispatchEvent(new Event('localSharesChanged'));
}

export function listShares() {
  return [...shares.values()];
}

export function getShare(key) {
  return shares.get(key) || null;
}

export const shareKey = source => source.type === 'dir' ? `dir:${source.rootId}/${source.path.join('/')}`
  : source.type === 'playlist' ? `playlist:${source.id}`
  : 'favorites';

// ---- storage ----------------------------------------------------------

// The connection is closed after each use, so "Reset the app" can delete the database.
function db(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'key' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const base = open.result;
      const t = base.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => { base.close(); resolve(req.result); };
      t.onerror = () => { base.close(); reject(t.error); };
    };
  });
}

function persist(share) {
  const { key, label, source, infoHash, fingerprint, torrentFile, count, size, createdAt } = share;
  return db('readwrite', s => s.put({ key, label, source, infoHash, fingerprint, torrentFile, count, size, createdAt }))
    .catch(err => console.warn('P2P: could not remember the share', err));
}

// ---- what to share ----------------------------------------------------

// Playlists and favorites: a flat list, numbered to keep the order. Only music
// from this computer: a received track would have to be downloaded first.
function flat(tracks) {
  return tracks
    .filter(t => !String(t.rootId).startsWith('p2p-'))
    .map((t, i) => ({ rootId: t.rootId, path: t.path, name: `${String(i + 1).padStart(3, '0')} - ${t.path[t.path.length - 1]}` }));
}

// The folders on disk a share reads from, or null when it no longer exists.
async function rootsOf(source) {
  let ids;
  if (source.type === 'dir') ids = [source.rootId];
  else {
    const list = source.type === 'playlist' ? lib.getPlaylist(source.id)?.tracks : lib.loadFavorites();
    ids = [...new Set(flat(list || []).map(t => t.rootId))];
  }
  const roots = (await Promise.all(ids.map(id => lib.getRoot(id)))).filter(Boolean);
  return roots.length ? roots : null;
}

async function tracksOf(source) {
  if (source.type === 'dir') {
    const root = await lib.getRoot(source.rootId);
    const tracks = await lib.walkTracks(root, source.path);
    return tracks.map(t => ({ ...t, name: t.path.slice(source.path.length).join('/') }));
  }
  return flat(source.type === 'playlist' ? lib.getPlaylist(source.id)?.tracks || [] : lib.loadFavorites());
}

// ---- torrent ----------------------------------------------------------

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

const aborted = () => new DOMException('Cancelled', 'AbortError');

// Reads the files and seeds them. A remembered fingerprint that still matches
// skips the hashing of the whole library.
async function seed(share, signal, onProgress) {
  const check = () => { if (signal.aborted) throw aborted(); };
  const tracks = (await tracksOf(share.source)).filter(t => AUDIO_EXT.test(t.name));
  const name = safeName(share.label);
  const files = [];
  const names = [];
  for (const t of tracks) {
    check();
    let file;
    try { file = await lib.getFile(t.rootId, t.path); } catch { continue; } // gone from disk
    if (!file.size) continue;
    files.push(file);
    names.push(t.name.split('/').map(safeName).join('/'));
  }
  if (!files.length) throw new Error('There are no audio files to share here');

  const size = files.reduce((sum, f) => sum + f.size, 0);
  const pieceLength = pieceLengthFor(size);
  const fingerprint = JSON.stringify([name, files.map((f, i) => [names[i], f.size, f.lastModified])]);
  const client = await getClient();
  check();

  const common = { announce: TRACKERS, preloadedStore: new FileStore(files, pieceLength), storeCacheSlots: 4 };
  const reuse = share.torrentFile && share.fingerprint === fingerprint;

  const torrent = await new Promise((resolve, reject) => {
    let t = null;
    const abort = () => {
      if (t && !t.destroyed) t.destroy();
      reject(aborted());
    };
    signal.addEventListener('abort', abort, { once: true });
    const done = ready => {
      signal.removeEventListener('abort', abort);
      resolve(ready);
    };
    if (reuse) {
      t = client.add(share.torrentFile, { ...common, skipVerify: true }, done);
    } else {
      // one file makes a single-file torrent, which is named after the file itself
      const single = files.length === 1;
      files.forEach((f, i) => {
        const path = single ? names[i].split('/').pop() : `${name}/${names[i]}`;
        Object.defineProperty(f, 'fullPath', { value: path, configurable: true });
      });
      const opts = {
        ...common,
        pieceLength,
        announceList: TRACKERS.map(x => [x]),
        onProgress: (n, total) => onProgress(Math.min(1, n / total))
      };
      if (!single) opts.name = name;
      t = client.seed(files, opts, done);
    }
    t.once('error', reject);
  });

  Object.assign(share, {
    torrent,
    size,
    count: files.length,
    fingerprint,
    torrentFile: new Uint8Array(torrent.torrentFile),
    // the music changed since the last visit, so the old link no longer works
    linkChanged: !!share.infoHash && share.infoHash !== torrent.infoHash,
    infoHash: torrent.infoHash,
    magnet: magnetFor(torrent.infoHash, name),
    link: listenLink(torrent.infoHash, name)
  });
}

function makeShare(saved) {
  return {
    ...saved,
    status: 'paused',
    progress: 0,
    error: '',
    torrent: null,
    abort: null,
    get peers() { return this.torrent && !this.torrent.destroyed ? this.torrent.numPeers : 0; }
  };
}

async function run(share, onProgress) {
  const abort = new AbortController();
  Object.assign(share, { status: 'starting', progress: 0, error: '', abort });
  changed();
  let shown = 0;
  try {
    await seed(share, abort.signal, p => {
      share.progress = p;
      if (onProgress) onProgress(p);
      if (p - shown >= 0.02) { shown = p; changed(); }
    });
    if (shares.get(share.key) !== share) { // stopped meanwhile
      share.torrent.destroy();
      throw aborted();
    }
    share.status = 'active';
    share.torrent.on('wire', wire => {
      changed();
      wire.once('close', () => setTimeout(changed, 0));
    });
    await persist(share);
  } catch (err) {
    share.status = 'error';
    share.error = err.message || err.name || 'error';
    throw err;
  } finally {
    share.abort = null;
    syncUnloadGuard();
    changed();
  }
}

// Starts sharing something new (or again). source: { type: 'dir', rootId, path }
// | { type: 'playlist', id } | { type: 'favorites' }.
export async function startShare({ label, source, onProgress, signal }) {
  const key = shareKey(source);
  await halt(key);
  const share = makeShare({ key, label, source, createdAt: Date.now() });
  shares.set(key, share);
  const cancel = () => stopShare(key);
  if (signal) signal.addEventListener('abort', cancel, { once: true });
  try {
    await run(share, onProgress);
  } catch (err) {
    if (shares.get(key) === share) { shares.delete(key); changed(); }
    throw err;
  } finally {
    if (signal) signal.removeEventListener('abort', cancel);
  }
  return share;
}

// Starts a remembered share. With ask = true it may prompt for folder access
// (needs a click); without, it stays paused when access has expired.
export async function resumeShare(key, { ask = false } = {}) {
  const share = shares.get(key);
  if (!share || share.status === 'active' || share.status === 'starting') return share;
  const roots = await rootsOf(share.source);
  if (!roots) { // the folder or playlist was removed
    await stopShare(key);
    return null;
  }
  for (const root of roots) {
    if (await lib.hasAccess(root)) continue;
    if (!ask || !(await lib.requestAccess(root))) {
      share.status = 'paused';
      changed();
      return share;
    }
  }
  await run(share).catch(err => console.warn('P2P: could not resume', share.label, err));
  return share;
}

// Called once when the app starts.
export function restoreShares() {
  if (!restored) {
    restored = (async () => {
      const saved = await db('readonly', s => s.getAll());
      saved.sort((a, b) => a.createdAt - b.createdAt);
      for (const rec of saved) {
        if (!shares.has(rec.key)) shares.set(rec.key, makeShare(rec));
      }
      if (!saved.length) return;
      changed();
      // one at a time, so a big library does not stall the app
      for (const rec of saved) await resumeShare(rec.key);
    })().catch(err => console.warn('P2P: could not restore shares', err));
  }
  return restored;
}

// Ends a share in this tab, without forgetting it elsewhere.
async function halt(key) {
  const share = shares.get(key);
  if (!share) return;
  shares.delete(key);
  if (share.abort) share.abort.abort();
  syncUnloadGuard();
  changed();
  if (share.torrent && !share.torrent.destroyed) {
    await (await getClient()).remove(share.torrent).catch(() => {});
  }
}

export async function stopShare(key) {
  if (channel) channel.postMessage({ stop: key });
  await halt(key);
  await db('readwrite', s => s.delete(key)).catch(() => {});
}

export async function stopAll() {
  await Promise.all([...shares.keys()].map(stopShare));
}

// Stops every share that reads from a folder being removed, or from a deleted playlist.
export async function stopSharesOf({ rootId, playlistId }) {
  const keys = listShares()
    .filter(s => (rootId && s.source.type === 'dir' && s.source.rootId === rootId)
      || (playlistId && s.source.type === 'playlist' && s.source.id === playlistId))
    .map(s => s.key);
  await Promise.all(keys.map(stopShare));
}

// Closing or reloading the tab interrupts the listeners, so let the browser ask first.
function onBeforeUnload(e) {
  e.preventDefault();
  e.returnValue = '';
}

function syncUnloadGuard() {
  if (listShares().some(s => s.status === 'active')) window.addEventListener('beforeunload', onBeforeUnload);
  else window.removeEventListener('beforeunload', onBeforeUnload);
}
