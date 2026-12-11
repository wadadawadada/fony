const KEY = 'customPlaylists';

// Playlists added from GitHub (or any other server) are kept in the browser after the first load.
// A copy older than a day is still used at once and refreshed in the background.
const PLAYLIST_CACHE = 'fony-playlists';
const MAX_AGE = 24 * 60 * 60 * 1000;

export async function fetchPlaylistText(url) {
  // the built-in genre files are part of the app: the normal browser cache is enough for them
  if (!/^https?:/i.test(url) || !window.caches) return (await fetch(url)).text();

  let cache = null, saved = null;
  try {
    cache = await caches.open(PLAYLIST_CACHE);
    saved = await cache.match(url);
  } catch {}

  const download = async () => {
    const response = await fetch(url);
    const text = await response.text();
    if (response.ok && cache) {
      await cache.put(url, new Response(text, { headers: { 'x-saved-at': String(Date.now()) } })).catch(() => {});
    }
    return text;
  };

  if (!saved) return download();
  if (Date.now() - Number(saved.headers.get('x-saved-at')) > MAX_AGE) download().catch(() => {});
  return saved.text();
}

export function loadCustomPlaylists() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
}

export function saveCustomPlaylist(name, url) {
  const list = loadCustomPlaylists();
  const entry = { id: `custom_${Date.now()}`, name, file: url, custom: true };
  list.push(entry);
  localStorage.setItem(KEY, JSON.stringify(list));
  return entry;
}

export function deleteCustomPlaylist(id) {
  const all = loadCustomPlaylists();
  const list = all.filter(p => p.id !== id);
  localStorage.setItem(KEY, JSON.stringify(list));
  // The downloaded copy goes too, unless another added playlist uses the same address. It is found by
  // address, not by name, so a built-in genre with the same name is never touched.
  const gone = all.find(p => p.id === id);
  if (gone && window.caches && !list.some(p => p.file === gone.file)) {
    caches.open(PLAYLIST_CACHE).then(c => c.delete(gone.file)).catch(() => {});
  }
}

export function normalizePlaylistUrl(url) {
  const m = url.match(/github\.com\/([^/]+\/[^/]+)\/blob\/(.+)/);
  if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}`;
  return url;
}

export function suggestNameFromUrl(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    const filename = parts[parts.length - 1]
      .replace(/\.(m3u8?|pls|xspf)$/i, '')
      .replace(/^[-_]+/, '')
      .replace(/[-_]+/g, ' ')
      .trim();
    const parentRaw = parts.length > 1 ? parts[parts.length - 2].replace(/[-_]+/g, ' ').trim() : '';
    const parent = parentRaw.length > 1 ? parentRaw : '';
    const raw = parent && parent !== filename ? `${parent} ${filename}` : filename;
    return raw.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') || 'Custom Playlist';
  } catch {
    return 'Custom Playlist';
  }
}
