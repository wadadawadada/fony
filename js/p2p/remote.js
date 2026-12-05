// Shared libraries opened by a magnet link. Each one is presented as a read-only
// folder that looks like a FileSystemDirectoryHandle, so My music browses and
// plays it like a folder on disk. A track is downloaded when it is first needed;
// downloaded data stays in memory until the page is closed.
import { getClient, TRACKERS, AUDIO_EXT } from './webtorrent.js';
import { listShares } from './share.js';

const KEY = 'p2pLibraries';
const OFFLINE_AFTER_MS = 15000;

const live = new Map();      // id -> { torrent, files, since, error, ready }
const downloads = new Map(); // "id/path" -> Promise<File> while in flight
let ticker = null;

function changed() {
  document.dispatchEvent(new Event('p2pChanged'));
}

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function save(list) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

function update(id, patch) {
  const list = load();
  const rec = list.find(r => r.id === id);
  if (!rec) return;
  Object.assign(rec, patch);
  save(list);
}

export const isRemoteId = id => String(id).startsWith('p2p-');
export const hasRemote = () => load().length > 0;

class MemoryStore {
  constructor(chunkLength) {
    this.chunkLength = chunkLength;
    this.chunks = [];
  }
  put(index, buf, cb) {
    this.chunks[index] = buf;
    queueMicrotask(() => cb && cb(null));
  }
  get(index, opts, cb) {
    if (typeof opts === 'function') [opts, cb] = [{}, opts];
    const chunk = this.chunks[index];
    if (!chunk) { queueMicrotask(() => cb(new Error('Chunk not found'))); return; }
    const offset = (opts && opts.offset) || 0;
    const length = opts && opts.length != null ? opts.length : chunk.length - offset;
    queueMicrotask(() => cb(null, chunk.subarray(offset, offset + length)));
  }
  close(cb) { queueMicrotask(() => cb && cb(null)); }
  destroy(cb) { this.chunks = []; this.close(cb); }
}

// The torrent's audio files as paths inside the library.
function fileList(torrent) {
  const root = torrent.name + '/';
  return torrent.files
    .map(f => {
      const path = f.path.replace(/\\/g, '/');
      return { p: path.startsWith(root) ? path.slice(root.length) : path, s: f.length, f };
    })
    .filter(x => AUDIO_EXT.test(x.p));
}

// Starts (once) looking for the sharing device. Resolves when the file list is known.
export function connect(id) {
  const existing = live.get(id);
  if (existing) return existing.ready;
  const rec = load().find(r => r.id === id);
  if (!rec) return Promise.reject(new Error('Library was removed'));

  const entry = { torrent: null, files: new Map(), since: Date.now(), error: '' };
  live.set(id, entry);
  entry.ready = (async () => {
    const client = await getClient();
    if (live.get(id) !== entry) throw new Error('Library was removed');
    const torrent = client.add(rec.infoHash, { announce: TRACKERS, store: MemoryStore, storeCacheSlots: 0, deselect: true });
    entry.torrent = torrent;
    torrent.on('wire', wire => {
      changed();
      wire.once('close', () => setTimeout(changed, 0));
    });
    await new Promise((resolve, reject) => {
      torrent.once('ready', resolve);
      torrent.once('error', reject);
    });
    const files = fileList(torrent);
    files.forEach(x => entry.files.set(x.p, x.f));
    update(id, { name: torrent.name, files: files.map(({ p, s }) => ({ p, s })) });
    changed();
    return torrent;
  })();
  entry.ready.catch(err => {
    if (live.get(id) !== entry) return;
    console.warn('P2P library:', err);
    entry.error = err.message || 'error';
    changed();
  });
  // statuses (speed, progress, "offline" after a while) are polled once a second
  if (!ticker) ticker = setInterval(changed, 1000);
  changed();
  return entry.ready;
}

// "Look again" for a library that is offline or failed.
export async function retry(id) {
  const entry = live.get(id);
  if (!entry) return connect(id);
  if (entry.retrying) return entry.ready;
  const torrent = entry.torrent;
  const busy = [...downloads.keys()].some(key => key.startsWith(id + '/'));
  entry.since = Date.now(); // shows "connecting…" again
  // something is already downloaded or awaited: keep it, only ask the trackers again
  if (!entry.error && (entry.files.size || busy)) {
    torrent?.discovery?.tracker?.update();
    changed();
    return entry.ready;
  }
  if (!entry.error && !torrent) return entry.ready; // the library is still loading
  // nothing to lose: start over, with fresh offers to the trackers
  entry.retrying = true;
  entry.error = '';
  changed();
  if (torrent && !torrent.destroyed) {
    const client = await getClient();
    await client.remove(torrent).catch(() => {});
  }
  if (live.get(id) !== entry) return; // removed meanwhile
  live.delete(id);
  return connect(id);
}

export function addRemote({ infoHash, name }) {
  const hash = infoHash.length === 40 ? infoHash.toLowerCase() : infoHash;
  if (listShares().some(s => s.infoHash === hash)) throw new Error('This is your own share');
  const id = 'p2p-' + hash;
  const list = load();
  const existed = list.some(r => r.id === id);
  if (!existed) {
    list.push({ id, infoHash: hash, name: name || 'Shared music', files: [], addedAt: Date.now() });
    save(list);
  }
  connect(id).catch(() => {});
  return { root: remoteRoot(load().find(r => r.id === id)), existed };
}

export async function removeRemote(id) {
  save(load().filter(r => r.id !== id));
  const entry = live.get(id);
  live.delete(id);
  if (!live.size) { clearInterval(ticker); ticker = null; }
  if (entry && entry.torrent && !entry.torrent.destroyed) {
    const client = await getClient();
    await client.remove(entry.torrent).catch(() => {});
  }
}

// { state: 'connecting' | 'online' | 'offline' | 'error', tracks, speed }
export function status(id) {
  const rec = load().find(r => r.id === id);
  const entry = live.get(id);
  const tracks = rec ? rec.files.length : 0;
  if (!entry) return { state: 'offline', tracks, speed: 0 };
  if (entry.error) return { state: 'error', tracks, speed: 0, error: entry.error };
  const t = entry.torrent;
  if (t && !t.destroyed && t.numPeers && entry.files.size) {
    entry.since = Date.now();
    return { state: 'online', tracks, speed: downloads.size ? t.downloadSpeed : 0 };
  }
  return { state: Date.now() - entry.since < OFFLINE_AFTER_MS ? 'connecting' : 'offline', tracks, speed: 0 };
}

// Downloaded share of one track, 0..1.
export function progress(id, path) {
  const file = live.get(id)?.files.get(path.join('/'));
  return file ? file.progress : 0;
}

// Neighbouring files share pieces, so a track may be partly here without anyone asking for it.
export const isDownloading = (id, path) => downloads.has(id + '/' + path.join('/'));

export function download(id, path) {
  const p = path.join('/');
  const key = id + '/' + p;
  if (downloads.has(key)) return downloads.get(key);
  const job = (async () => {
    await connect(id);
    const file = live.get(id)?.files.get(p);
    if (!file) throw new Error('Track is not in this library');
    const blob = await file.blob();
    return new File([blob], path[path.length - 1], { type: blob.type, lastModified: 0 });
  })();
  downloads.set(key, job);
  const done = () => { downloads.delete(key); changed(); };
  job.then(done, done);
  return job;
}

// ---- the folder facade --------------------------------------------------

function directory(rec, prefix, name) {
  const below = () => {
    const files = (load().find(r => r.id === rec.id) || rec).files;
    return files.filter(f => f.p.startsWith(prefix)).map(f => f.p.slice(prefix.length));
  };
  return {
    kind: 'directory',
    name,
    async *entries() {
      const seen = new Set();
      for (const rest of below()) {
        const [head, ...tail] = rest.split('/');
        if (seen.has(head)) continue;
        seen.add(head);
        yield [head, { kind: tail.length ? 'directory' : 'file' }];
      }
    },
    async getDirectoryHandle(part) {
      if (!below().some(rest => rest.startsWith(part + '/'))) throw new DOMException('Not found', 'NotFoundError');
      return directory(rec, `${prefix}${part}/`, part);
    },
    async getFileHandle(part) {
      return { kind: 'file', name: part, getFile: () => download(rec.id, (prefix + part).split('/')) };
    },
    async queryPermission() { return 'granted'; },
    async requestPermission() { return 'granted'; },
    async isSameEntry() { return false; }
  };
}

function remoteRoot(rec) {
  return { id: rec.id, name: rec.name, addedAt: rec.addedAt, remote: true, handle: directory(rec, '', rec.name) };
}

export function remoteRoots() {
  return load().map(remoteRoot);
}
