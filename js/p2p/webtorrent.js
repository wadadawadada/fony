// Shared bits of the P2P music sharing. WebTorrent is pinned and fetched from a
// CDN only when something is actually shared or opened.

const LIB_URL = 'https://cdn.jsdelivr.net/npm/webtorrent@3.0.21/dist/webtorrent.min.js';

// Browsers can only find each other through WebSocket trackers.
export const TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.webtorrent.dev'
];

export const AUDIO_EXT = /\.(mp3|flac|ogg|oga|opus|wav|m4a|aac|weba)$/i;

let lib = null;
export function loadWebTorrent() {
  if (!lib) {
    lib = import(LIB_URL).then(m => m.default).catch(err => { lib = null; throw err; });
  }
  return lib;
}

export function magnetFor(infoHash, name) {
  const tr = TRACKERS.map(t => '&tr=' + encodeURIComponent(t)).join('');
  return `magnet:?xt=urn:btih:${infoHash}&dn=${encodeURIComponent(name)}${tr}`;
}

// The link opened on the other device. Everything is after "#", so it never
// reaches the web server. Trackers are built into the app, which keeps the
// link (and its QR code) short.
export function listenLink(infoHash, name) {
  return `${location.origin}/#magnet:?xt=urn:btih:${infoHash}&dn=${encodeURIComponent(name)}`;
}

// Accepts a magnet URI, a listen link or a bare info hash. Returns null otherwise.
export function parseMagnet(input) {
  let text = String(input || '').trim();
  const hash = text.indexOf('#magnet:');
  if (hash >= 0) text = text.slice(hash + 1);
  if (/^magnet%3a/i.test(text)) {
    try { text = decodeURIComponent(text); } catch { return null; }
  }
  const m = text.match(/xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})(?![a-z0-9])/i)
    || text.match(/^([a-f0-9]{40})$/i);
  if (!m) return null;
  const dn = text.match(/[?&]dn=([^&]*)/);
  let name = '';
  try { name = dn ? decodeURIComponent(dn[1].replace(/\+/g, ' ')) : ''; } catch {}
  return { infoHash: m[1], name };
}

export function formatSize(bytes) {
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + ' GB';
  if (bytes >= 1e6) return Math.round(bytes / 1e6) + ' MB';
  return Math.max(1, Math.round(bytes / 1e3)) + ' KB';
}

// One client both seeds and downloads, so the trackers see this tab once.
let client = null;
export async function getClient() {
  if (!client) {
    const WebTorrent = await loadWebTorrent();
    if (!WebTorrent.WEBRTC_SUPPORT) throw new Error('This browser does not support peer-to-peer connections');
    if (!client) {
      client = new WebTorrent();
      client.on('error', err => console.warn('P2P:', err.message || err));
    }
  }
  return client;
}
