const FONY_BACKEND_URL = window.FONY_BACKEND_URL || "https://fonyserver.up.railway.app";

export function secureUrl(url) {
  if (url.startsWith("http://")) {
    return `${FONY_BACKEND_URL}/stream?url=` + encodeURIComponent(url);
  }
  return url;
}

export async function fetchIcyMetadata(url) {
  url = secureUrl(url);
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    const response = await fetch(url, {
      headers: { 'Icy-MetaData': '1' },
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    const metaIntHeader = response.headers.get("icy-metaint");
    if (!metaIntHeader) {
      console.warn("Icy-metaint header not available");
      return null;
    }
    const metaInt = parseInt(metaIntHeader);
    const reader = response.body.getReader();
    let received = new Uint8Array(0);
    async function readBytes(n) {
      while (received.length < n) {
        const { done, value } = await reader.read();
        if (done) break;
        const newArray = new Uint8Array(received.length + value.length);
        newArray.set(received);
        newArray.set(value, received.length);
        received = newArray;
      }
      const result = received.slice(0, n);
      received = received.slice(n);
      return result;
    }
    await readBytes(metaInt);
    const lengthByteArray = await readBytes(1);
    if (lengthByteArray.length === 0) return null;
    const metadataLength = lengthByteArray[0] * 16;
    if (metadataLength === 0) return null;
    const metadataBytes = await readBytes(metadataLength);
    const metadataString = new TextDecoder("utf-8").decode(metadataBytes);
    const regex = /StreamTitle='([^']*)';/;
    const match = regex.exec(metadataString);
    if (match && match[1].trim().length > 0) {
      return match[1];
    }
    return null;
  } catch (error) {
    console.error("Error fetching Icy metadata:", error);
    return null;
  }
}

// streams already reported as failing: the poll repeats all the time, one warning each is enough
const warnedStreams = new Set();

export async function getNowPlaying(streamUrl) {
  try {
    const apiUrl = `${FONY_BACKEND_URL}/?url=${encodeURIComponent(streamUrl)}&t=${Date.now()}`;
    const response = await fetch(apiUrl);
    if (!response.ok) {
      if (!warnedStreams.has(streamUrl)) {
        warnedStreams.add(streamUrl);
        console.warn("Metadata not received, status: " + response.status + " for " + streamUrl);
      }
      return null;
    }
    const metadata = await response.json();
    return metadata.StreamTitle || null;
  } catch (error) {
    console.error("Error getting Now Playing:", error);
    return null;
  }
}

export { getNowPlaying as getStreamMetadata };
