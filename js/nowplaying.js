import { fetchDiscogsTrackInfo } from './utils/discogs.js';

function ensureAlbumCoverBg() {
  const centerCircle = document.querySelector('.center-circle');
  if (!centerCircle) return null;
  let bg = centerCircle.querySelector('.album-cover-bg');
  if (!bg) {
    bg = document.createElement('div');
    bg.className = 'album-cover-bg';
    const playEllipse = centerCircle.querySelector('.play-ellipse');
    if (playEllipse) {
      centerCircle.insertBefore(bg, playEllipse);
    } else {
      centerCircle.appendChild(bg);
    }
  }
  return bg;
}

function isMobile() {
  return window.innerWidth <= 768;
}

// Every real-cover request (or clear) takes a number; a slow image that arrives late for an old number is dropped.
let coverToken = 0;

function setAlbumCoverBackground(imageUrl) {
  const bg = ensureAlbumCoverBg();
  if (!bg) return;
  if (isMobile()) {
    coverToken++;
    bg.style.backgroundImage = '';
    bg.classList.remove('visible');
    return;
  }
  if (!imageUrl) {
    coverToken++;
    bg.style.backgroundImage = '';
    bg.classList.remove('visible');
    return;
  }
  const css = u => `url('${String(u).replace(/['"\\\n\r()]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))}')`;
  if (/(cd|vinyl|reel)\.svg/.test(imageUrl)) {
    bg.style.backgroundImage = css(imageUrl);
    void bg.offsetWidth;
    return;
  }
  // A real cover is shown only once it has loaded. Until then (or if it never does) the placeholder disc stays,
  // instead of an empty circle where nothing would ever replace it.
  const token = ++coverToken;
  const probe = new Image();
  probe.onload = () => {
    if (token !== coverToken) return;
    bg.style.backgroundImage = css(imageUrl);
    void bg.offsetWidth;
    updateAlbumCoverAnimation();
  };
  probe.onerror = () => {
    if (token !== coverToken) return;
    if (window.currentAlbumArtUrl === imageUrl) window.currentAlbumArtUrl = null;
  };
  probe.src = imageUrl;
}

function updateAlbumCoverAnimation() {
  if (isMobile()) {
    const bg = ensureAlbumCoverBg();
    if (bg) bg.classList.remove('visible');
    return;
  }
  const audioPlayer = document.getElementById('audioPlayer');
  const bg = ensureAlbumCoverBg();
  if (!audioPlayer || !bg) return;
  if (!audioPlayer.paused && bg.style.backgroundImage) {
    bg.classList.add('visible');
  } else {
    bg.classList.remove('visible');
  }
}

function getNowPlayingText() {
  const elem = document.querySelector("#currentTrack .scrolling-text");
  return elem ? elem.textContent.trim() : "";
}

function setTextColorRecursively(element, color) {
  element.style.color = color;
  element.querySelectorAll("*").forEach(el => {
    if (el.hasAttribute("data-keep-color")) return; // the service links keep their accent colour
    el.style.color = color;
  });
}

function extractCoverFromDiscogsHtml(html) {
  const tempDiv = document.createElement('div');
  tempDiv.innerHTML = html;
  const img = tempDiv.querySelector('img');
  if (img && img.src) return img.src;
  return null;
}

let discogsSeq = 0;

// Line icons like in My music. The stroke is set here, so the theme's text colour does not repaint them.
const infoIcon = d => `<svg class="discogs-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#00F2B8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const INFO_ICONS = {
  album: infoIcon('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
  year: infoIcon('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  country: infoIcon('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/>'),
  label: infoIcon('<path d="M3 5a2 2 0 0 1 2-2h7l9 9-9 9-9-9z"/><circle cx="8" cy="8" r="1"/>'),
  genre: infoIcon('<path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"/>')
};

export async function showDiscogsInfo() {
  const nowPlaying = getNowPlayingText();
  const seq = ++discogsSeq;

  const discogsContainer = document.getElementById("discogsInfoContainer");
  if (!discogsContainer) return;

  discogsContainer.innerHTML = "";
  setAlbumCoverBackground(null);
  updateAlbumCoverAnimation();

  // placeholders and status texts are not tracks
  const NOT_A_TRACK = /^(pick a folder or playlist|no data|no track data|no metadata|artist - track|loading\.*|unavailable:.*)$/i;
  if (!nowPlaying || NOT_A_TRACK.test(nowPlaying)) {
    window.currentAlbumArtUrl = null;
    window.currentAlbumArtTrack = null;
    return;
  }

  let artist = "", track = "";
  if (nowPlaying.includes(" - ")) {
    [artist, track] = nowPlaying.split(" - ", 2);
  } else if (nowPlaying.includes(" – ")) {
    [artist, track] = nowPlaying.split(" – ", 2);
  } else {
    track = nowPlaying;
  }
  artist = artist.trim();
  track = track.trim();

  try {
    const infoHtml = await fetchDiscogsTrackInfo(artist, track);
    if (seq !== discogsSeq) return; // a newer track took over while this lookup was in flight

    let coverUrl = extractCoverFromDiscogsHtml(infoHtml);
    // My music: fall back to the cover embedded in the file's tags.
    if (!coverUrl && (window.fonyPlayingMode ? window.fonyPlayingMode() : window.currentMode) === 'local') coverUrl = window.__localCoverFallback || null;
    window.currentAlbumArtUrl = coverUrl || null;
    window.currentAlbumArtTrack = nowPlaying;
    setAlbumCoverBackground(coverUrl);
    updateAlbumCoverAnimation();

    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = infoHtml;

    const text = tempDiv.textContent;

    // Album and Year share a line. Discogs often lacks a year or a country: show what there is.
    const albumYear = text.match(/Album:\s*(.*?)\s*📅 Year:\s*([^\n]*)/i);
    if (!albumYear) return; // no release found

    const field = name => {
      const m = text.match(new RegExp(name + ":\\s*([^\\n]+)", "i"));
      const value = m ? m[1].trim() : "";
      return value.toLowerCase() === "unknown " + name.toLowerCase() ? "" : value;
    };
    const album = albumYear[1].trim();
    const year = (albumYear[2].match(/^\d{4}/) || [""])[0];
    const country = field("Country");
    const label = field("Label");
    const genre = field("Genre");

    const query = encodeURIComponent(`${artist} ${track}`);

    const esc = v => String(v).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
    const chip = (icon, key, val) => !val ? "" :
      `<div class="discogs-chip">${icon}<span class="discogs-key">${key}</span><span class="discogs-val">${esc(val)}</span></div>`;

    // Album on its own line (it is the long one), the short facts in an even grid, links underneath
    discogsContainer.innerHTML = `
      <div class="discogs-info">
        <div class="discogs-album">
          ${INFO_ICONS.album}
          <span class="discogs-key">Album</span>
          <span class="discogs-album-title">${esc(album)}</span>
        </div>
        <div class="discogs-meta">
          ${chip(INFO_ICONS.year, "Year", year)}
          ${chip(INFO_ICONS.country, "Country", country)}
          ${chip(INFO_ICONS.label, "Label", label)}
          ${chip(INFO_ICONS.genre, "Genre", genre)}
        </div>
        <div class="discogs-links">
          <a data-keep-color href="https://www.youtube.com/results?search_query=${query}" target="_blank" rel="noopener noreferrer">YouTube</a>
          <a data-keep-color href="https://open.spotify.com/search/${query}" target="_blank" rel="noopener noreferrer">Spotify</a>
          <a data-keep-color href="https://tidal.com/browse/search?q=${query}" target="_blank" rel="noopener noreferrer">Tidal</a>
        </div>
      </div>
    `;

    const color = document.body.classList.contains('dark') ? '#fff' : '#171C2B';
    setTextColorRecursively(discogsContainer, color);

  } catch (e) {
    discogsContainer.innerHTML = `<i>Error loading info: ${e.message}</i>`;
    window.currentAlbumArtUrl = null;
    window.currentAlbumArtTrack = null;
    setAlbumCoverBackground(null);
    updateAlbumCoverAnimation();
  }
}

export function clearDiscogsInfo() {
  const discogsContainer = document.getElementById("discogsInfoContainer");
  if (discogsContainer) {
    discogsContainer.innerHTML = "";
  }
  window.currentAlbumArtUrl = null;
  setAlbumCoverBackground(null);
  updateAlbumCoverAnimation();
}

function setupNowPlayingToggle() {
  const chatContainer = document.getElementById("chat");
  const chatUsernameContainer = document.getElementById("chatUsernameContainer");
  const toggleBtn = document.getElementById("chatToggleBtn");
  if (!chatContainer || !chatUsernameContainer) return;

  let discogsContainer = document.getElementById("discogsInfoContainer");
  if (!discogsContainer) {
    discogsContainer = document.createElement("div");
    discogsContainer.id = "discogsInfoContainer";
    discogsContainer.classList.add("discogs-container");
    discogsContainer.style.display = "none";
    chatContainer.parentNode.insertBefore(discogsContainer, chatContainer.nextSibling);
  }

  chatUsernameContainer.addEventListener("click", async () => {
    chatContainer.style.display = "none";
    discogsContainer.style.display = "block";
    await showDiscogsInfo();
  });

  function showChatAndRemoveDiscogs() {
    chatContainer.style.display = "flex";
    if (discogsContainer.isConnected) {
      discogsContainer.style.display = "none";
      discogsContainer.innerHTML = "";
    }
    // the album cover stays: it is shown with the console open too
  }

  if (toggleBtn) {
    toggleBtn.addEventListener("click", showChatAndRemoveDiscogs);
  }

  const chatOpenButtons = document.querySelectorAll(".chat-open-button");
  chatOpenButtons.forEach(btn => btn.addEventListener("click", showChatAndRemoveDiscogs));

  const observer = new MutationObserver(mutations => {
    mutations.forEach(mutation => {
      if (mutation.attributeName === "style" && chatContainer.style.display !== "none") {
        showChatAndRemoveDiscogs();
      }
    });
  });
  observer.observe(chatContainer, { attributes: true });

  document.addEventListener("themeChanged", () => {
    const discogsContainer = document.getElementById("discogsInfoContainer");
    if (discogsContainer) {
      const color = document.body.classList.contains('dark') ? '#fff' : '#171C2B';
      setTextColorRecursively(discogsContainer, color);
    }
  });
}

let lastNowPlaying = "";

// Force an immediate lookup instead of waiting for the 5s poll (My music).
export function refreshNowPlaying() {
  lastNowPlaying = "";
  checkNowPlayingChange();
}

function checkNowPlayingChange() {
  const currentText = getNowPlayingText();
  if (currentText && currentText !== lastNowPlaying) {
    lastNowPlaying = currentText;
    showDiscogsInfo();
  }
}

window.addEventListener("DOMContentLoaded", () => {
  setupNowPlayingToggle();

  const audioPlayer = document.getElementById('audioPlayer');
  if (audioPlayer) {
    audioPlayer.addEventListener('play', () => {
      updateAlbumCoverAnimation();
    });
    audioPlayer.addEventListener('pause', () => {
      updateAlbumCoverAnimation();
    });
    updateAlbumCoverAnimation();
  }

  setInterval(checkNowPlayingChange, 5000);
});


///// CD PATCH

// (() => {
//   const NO_DATA_IMG = "/img/cd.svg";
//   const isNoDataText = t => {
//     if (!t) return false;
//     const s = t.trim().toLowerCase();
//     return s === "no data" || s === "no track data" || s === "no metadata";
//   };
//   const isChatOpen = () => {
//     const chat = document.getElementById("chat");
//     return chat && window.getComputedStyle(chat).display !== "none";
//   };
//   const hasRealCover = () => {
//     const bg = document.querySelector(".center-circle .album-cover-bg");
//     const bi = bg ? (bg.style.backgroundImage || "") : "";
//     return bi && !bi.includes("cd.svg");
//   };
//   const showPlaceholder = () => {
//     try { if (!isChatOpen()) { setAlbumCoverBackground(NO_DATA_IMG); updateAlbumCoverAnimation(); } } catch(e) {}
//   };
//   function applyState() {
//     if (isChatOpen()) return;
//     const el = document.querySelector("#currentTrack .scrolling-text");
//     if (!el) return;
//     const txt = el.textContent || "";
//     const box = document.getElementById("discogsInfoContainer");
//     if (isNoDataText(txt)) {
//       showPlaceholder();
//       if (box) { box.style.display = "none"; box.innerHTML = ""; }
//       return;
//     }
//     if (txt.trim()) {
//       if (!hasRealCover()) showPlaceholder();
//       if (box && box.style.display === "none") box.style.display = "";
//     }
//   }
//   const origSetBg = (window.setAlbumCoverBackground || window.setAlbumCoverBackground === null) ? window.setAlbumCoverBackground : (typeof setAlbumCoverBackground !== "undefined" ? setAlbumCoverBackground : null);
//   if (origSetBg) {
//     window.setAlbumCoverBackground = function(u){ if (isChatOpen()) return; origSetBg(u); };
//   }
//   function onChatVisibilityChange() {
//     const bg = document.querySelector(".center-circle .album-cover-bg");
//     if (!bg) return;
//     if (isChatOpen()) { bg.style.backgroundImage = ""; bg.classList.remove("visible"); }
//     else { applyState(); }
//   }
//   const chat = document.getElementById("chat");
//   if (chat) {
//     const obs = new MutationObserver(onChatVisibilityChange);
//     obs.observe(chat, { attributes: true, attributeFilter: ["style", "class"] });
//   }
//   document.addEventListener("DOMContentLoaded", applyState);
//   setInterval(applyState, 500);
// })();


////Cd & Vinyl Toggle Patch

(() => {
  const CD="/img/cd.svg", VINYL="/img/vinyl.svg", REEL="/img/reel.svg", PREF="coverPlaceholderPref";
  const isNoDataText=t=>{if(!t)return false;const s=t.trim().toLowerCase();return s==="no data"||s==="no track data"||s==="no metadata"};
  const isChatOpen=()=>{const c=document.getElementById("chat");return c&&window.getComputedStyle(c).display!=="none"};
  const getBg=()=>document.querySelector(".center-circle .album-cover-bg");
  const hasRealCover=()=>{const bg=getBg();const bi=bg?(bg.style.backgroundImage||""):"";return bi&&!(bi.includes("cd.svg")||bi.includes("vinyl.svg")||bi.includes("reel.svg"))};
  const cycle=["cd","vinyl","reel"];
  const getPref=()=>localStorage.getItem(PREF)||"cd";
  const setPref=v=>localStorage.setItem(PREF,v);
  const selUrl=()=>{const p=getPref();return p==="vinyl"?VINYL:p==="reel"?REEL:CD};
  const setCover=u=>{try{if(!isChatOpen()){setAlbumCoverBackground(u);updateAlbumCoverAnimation&&updateAlbumCoverAnimation()}}catch(e){}};
  const showPlaceholder=()=>setCover(selUrl());

  function applyState(){
    try{updateAlbumCoverAnimation()}catch(e){}
    if(isChatOpen())return;
    const el=document.querySelector("#currentTrack .scrolling-text");
    const txt=el?(el.textContent||""):"";
    // no metadata at all (empty title): the disc still shows while it plays
    if(!txt.trim()){if(!hasRealCover())showPlaceholder();return}const box=document.getElementById("discogsInfoContainer");
    if(isNoDataText(txt)){showPlaceholder();if(box){box.style.display="none";box.innerHTML=""}return}
    if(txt.trim()){if(!hasRealCover())showPlaceholder();if(box&&box.style.display==="none")box.style.display=""}
  }

  const origSetBg=typeof window.setAlbumCoverBackground==="function"?window.setAlbumCoverBackground:null;
  if(origSetBg){
    window.setAlbumCoverBackground=function(u){
      if(isChatOpen())return;
      if(!u&&!hasRealCover())return;
      if(typeof u==="string"&&(u.includes("cd.svg")||u.includes("vinyl.svg")||u.includes("reel.svg"))) u=selUrl();
      origSetBg(u);
    };
  }

  function onChatVisibilityChange(){
    const bg=getBg();if(!bg)return;
    if(isChatOpen()){if(!hasRealCover()){bg.style.backgroundImage="";bg.classList.remove("visible")}}
    else{applyState()}
  }

  function pointInRect(x,y,r){return r&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom}

  function tryToggleByClick(e){
    if(isChatOpen())return;
    const circle=document.querySelector(".center-circle");const bg=getBg();
    if(!circle||!bg)return;
    const rc=circle.getBoundingClientRect(), cx=rc.left+rc.width/2, cy=rc.top+rc.height/2;
    const dx=e.clientX-cx, dy=e.clientY-cy, R=Math.min(rc.width,rc.height)/2;
    if(dx*dx+dy*dy>R*R)return;
    const btnIds=["playPauseBtn","ffBtn","rrBtn","shuffleBtn","favBtn","randomBtn"];
    for(const id of btnIds){const b=document.getElementById(id);if(b){const rb=b.getBoundingClientRect();if(pointInRect(e.clientX,e.clientY,rb))return}}
    if(hasRealCover())return;
    const cur=getPref();const idx=cycle.indexOf(cur);const next=cycle[(idx+1)%cycle.length];
    setPref(next);
    showPlaceholder();
  }

  const chat=document.getElementById("chat");
  if(chat){const obs=new MutationObserver(onChatVisibilityChange);obs.observe(chat,{attributes:true,attributeFilter:["style","class"]})}

  if(!localStorage.getItem(PREF))setPref("cd");

  document.addEventListener("click",tryToggleByClick,true);
  document.addEventListener("keydown",e=>{
    if(e.code==="KeyV"&&!e.repeat){
      const cur=getPref();const idx=cycle.indexOf(cur);const next=cycle[(idx+1)%cycle.length];
      setPref(next);
      if(!hasRealCover())showPlaceholder();
    }
  });

  document.addEventListener("DOMContentLoaded",applyState);
  setInterval(applyState,500);
})();



///// Mobile discogs collapse patch

(() => {
  const isMobile = () => window.innerWidth <= 768;

  function isVis(el){
    if(!el) return false;
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
  }

  function hasVisibleChildren(el){
    if(!el) return false;
    for (const ch of el.children) {
      if (isVis(ch) && ch.offsetParent !== null && ch.offsetHeight > 0 && ch !== document.getElementById("discogsInfoContainer")) {
        return true;
      }
    }
    return false;
  }

  function collapseIfEmpty(el){
    if(!el) return;
    if(!hasVisibleChildren(el)) {
      el.dataset.__prePatchDisplay = el.style.display || "";
      el.style.display = "none";
      el.style.margin = "0";
      el.style.padding = "0";
    }
  }

  function uncollapse(el){
    if(!el) return;
    if(el.dataset.__prePatchDisplay !== undefined){
      el.style.display = el.dataset.__prePatchDisplay;
      delete el.dataset.__prePatchDisplay;
    }
  }

  function applyMobileDiscogsCollapse(){
    const box = document.getElementById("discogsInfoContainer");
    if (!box) return;

    if (isMobile()) {
      box.style.display = "none";
      box.style.height = "0";
      box.style.margin = "0";
      box.style.padding = "0";
      box.style.overflow = "hidden";
      box.innerHTML = "";

      let p = box.parentElement;
      for (let i = 0; i < 3 && p; i++) {
        collapseIfEmpty(p);
        p = p.parentElement;
      }
    } else {

      let p = box.parentElement;
      for (let i = 0; i < 3 && p; i++) {
        uncollapse(p);
        p = p.parentElement;
      }

      box.style.height = "";
      box.style.margin = "";
      box.style.padding = "";
      box.style.overflow = "";
    }
  }

  document.addEventListener("DOMContentLoaded", applyMobileDiscogsCollapse);
  window.addEventListener("resize", applyMobileDiscogsCollapse);

  const chat = document.getElementById("chat");
  if (chat) {
    const obs = new MutationObserver(applyMobileDiscogsCollapse);
    obs.observe(chat, { attributes: true, attributeFilter: ["style", "class"] });
  }

  setInterval(applyMobileDiscogsCollapse, 700);
})();


///// Shrink the play button while a real album cover or a placeholder disc is visible

(() => {
  const PLACEHOLDER = /(cd|vinyl|reel)\.svg/;
  function sync() {
    const circle = document.querySelector('.center-circle');
    const bg = circle && circle.querySelector('.album-cover-bg');
    if (!circle || !bg) return;
    const image = bg.style.backgroundImage || '';
    const hasCover = !!image && !PLACEHOLDER.test(image) && bg.classList.contains('visible');
    circle.classList.toggle('has-cover', hasCover);
    // a placeholder disc (CD / record / reel) is showing: same small button as with a cover
    circle.classList.toggle('has-disc', !hasCover && PLACEHOLDER.test(image) && bg.classList.contains('visible'));
  }
  document.addEventListener('DOMContentLoaded', () => {
    const bg = ensureAlbumCoverBg();
    if (!bg) return;
    new MutationObserver(sync).observe(bg, { attributes: true, attributeFilter: ['style', 'class'] });
    sync();
  });
})();
