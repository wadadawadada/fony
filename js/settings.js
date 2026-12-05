import { resetTaste } from "./taste.js";
import { confirmDialog, toast } from "./local-mode.js";
import { bindBackup } from "./nostr/backup-ui.js";
import { AI_LANGUAGES, getAiLanguage, setAiLanguage } from "./utils/ai-language.js";

var defaultModalContent = "";

document.addEventListener("DOMContentLoaded", function() {
  var modalContentElement = document.querySelector("#manifestoModal .manifesto-content");
  if (modalContentElement) {
    defaultModalContent = modalContentElement.innerHTML;
  }
  attachSettingsListener();
  updateLeftHandedSetting();
});

document.getElementById("manifestoBtn").addEventListener("click", function() {
  document.getElementById("manifestoModal").style.display = "block";
});

document.getElementById("settingsBtn").addEventListener("click", function() {
  openSettingsModal();
});

document.getElementById("manifestoModal").addEventListener("click", function(e) {
  if (e.target.classList.contains("manifesto-close")) {
    var modalContent = document.querySelector("#manifestoModal .manifesto-content");
    modalContent.classList.remove("settings-view");
    modalContent.innerHTML = defaultModalContent;
    attachSettingsListener();
    this.style.display = "none";
  }
});

function updateLeftHandedSetting() {
  var leftHanded = localStorage.getItem("leftHanded") === "true";
  var container = document.querySelector(".container");
  if (window.innerWidth > 1024) {
    container.style.flexDirection = leftHanded ? "row-reverse" : "row";
  } else {
    container.style.flexDirection = "";
  }
}

function attachSettingsListener() {
  var settingsIcon = document.getElementById("settingsIcon");
  if (settingsIcon) {
    settingsIcon.addEventListener("click", handleSettingsClick);
  }
}

function closeSettingsView(modal, modalContent) {
  modalContent.classList.remove("settings-view");
  modalContent.innerHTML = defaultModalContent;
  attachSettingsListener();
  modal.style.display = "none";
}

function openSettingsModal() {
  var modal = document.getElementById("manifestoModal");
  var modalContent = modal.querySelector(".manifesto-content");

  defaultModalContent = modalContent.innerHTML;
  modalContent.classList.add("settings-view");
  modalContent.innerHTML =
    '<button class="manifesto-close" aria-label="Close settings">&times;</button>' +
    '<div class="settings-panel">' +
      '<h1 class="settings-title"><svg class="settings-title-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg><span>Settings</span></h1>' +

      '<div class="settings-tabs" role="tablist">' +
        '<button type="button" role="tab" class="settings-tab" data-tab="playback" title="Playback" aria-label="Playback"><svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg><span>Playback</span></button>' +
        '<button type="button" role="tab" class="settings-tab" data-tab="interface" title="Interface" aria-label="Interface"><svg viewBox="0 0 24 24" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/></svg><span>Interface</span></button>' +
        '<button type="button" role="tab" class="settings-tab" data-tab="data" title="Data" aria-label="Data"><svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/></svg><span>Data</span></button>' +
      '</div>' +

      '<div class="settings-sections">' +
      '<section class="settings-section" data-tab="playback" aria-labelledby="settingsPlaybackTitle">' +
        '<h2 class="settings-group-title" id="settingsPlaybackTitle">Playback</h2>' +
        '<label class="settings-row">' +
          '<span class="settings-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2.500"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><path d="M12 15v2"/></svg></span><span class="settings-text"><span class="settings-name">Hide HTTP stations</span>' +
          '<span class="settings-hint">Only show secure (HTTPS) streams</span></span>' +
          '<input type="checkbox" class="settings-switch" id="httpStationsCheckbox">' +
        '</label>' +
        '<label class="settings-row">' +
          '<span class="settings-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.500 10.900c.6.5 1 1.200 1 2.100h5c0-.9.4-1.600 1-2.100A6 6 0 0 0 12 3z"/></svg></span><span class="settings-text"><span class="settings-name">Console tips</span>' +
          '<span class="settings-hint">Show a helpful tip in the console now and then</span></span>' +
          '<input type="checkbox" class="settings-switch" id="consoleTipsCheckbox">' +
        '</label>' +
        '<div class="settings-row">' +
          '<span class="settings-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.500 8.500h.01M15.500 8.500h.01M12 12h.01M8.500 15.500h.01M15.500 15.500h.01" stroke-width="2.600"/></svg></span><span class="settings-text"><span class="settings-name">Random taste</span>' +
          '<span class="settings-hint">Random leans towards genres you play and favorite</span></span>' +
          '<button id="resetTasteBtn" class="settings-btn settings-btn-small settings-btn-icon" title="Clean taste" aria-label="Clean taste" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 3.5L13.5 10.5"/><path d="M11.5 8.5L3 14l6 6 6.5-7.500z"/><path d="M12.500 9.500L4.500 15.500M14.500 11.500L7.500 18.500"/><path d="M2 18h.01M4.500 21h.01M7.500 22h.01M1.500 21h.01" stroke-width="2.600"/></svg><span>Clean</span></button>' +
        '</div>' +
      '</section>' +

      '<section class="settings-section" data-tab="interface" aria-labelledby="settingsInterfaceTitle">' +
        '<h2 class="settings-group-title" id="settingsInterfaceTitle">Interface</h2>' +
        '<label class="settings-row">' +
          '<span class="settings-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M9.500 5v14"/><path d="M18 12h-5M15 9l-3 3 3 3"/></svg></span><span class="settings-text"><span class="settings-name">Left-handed layout</span>' +
          '<span class="settings-hint">Mirror the player on wide screens</span></span>' +
          '<input type="checkbox" class="settings-switch" id="leftHandedCheckbox">' +
        '</label>' +
        '<label class="settings-row">' +
          '<span class="settings-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3.500"/><circle cx="9" cy="10" r="1.800"/><path d="M21 16l-5-5-8 9"/></svg></span><span class="settings-text"><span class="settings-name">Station icons</span>' +
          '<span class="settings-hint">Load station logos in the list</span></span>' +
          '<input type="checkbox" class="settings-switch" id="stationLogosCheckbox">' +
        '</label>' +
        '<label class="settings-row">' +
          '<span class="settings-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="2"/><circle cx="12" cy="12" r="5.500"/><circle cx="12" cy="12" r="9" opacity=".55"/></svg></span><span class="settings-text"><span class="settings-name">Glass ripple</span>' +
          '<span class="settings-hint">Ripple effect in the glass skin</span></span>' +
          '<input type="checkbox" class="settings-switch" id="glassRippleCheckbox">' +
        '</label>' +
        '<div class="settings-row">' +
          '<span class="settings-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.500 2.700 3.800 5.700 3.800 9s-1.300 6.300-3.800 9c-2.500-2.700-3.800-5.700-3.800-9S9.500 5.700 12 3z"/></svg></span><span class="settings-text"><span class="settings-name">AI language</span>' +
          '<span class="settings-hint">The language the console answers in</span></span>' +
          '<select id="aiLanguageSelect" class="settings-select" aria-label="AI language">' + AI_LANGUAGES.map(function(l) { return '<option value="' + l[0] + '">' + l[1] + '</option>'; }).join("") + '</select>' +
        '</div>' +
      '</section>' +

      '<section class="settings-section" data-tab="data" aria-labelledby="settingsDataTitle">' +
        '<h2 class="settings-group-title" id="settingsDataTitle">Data</h2>' +
        '<div class="settings-row settings-row-static settings-row-tight">' +
          '<span class="settings-name">Backup file</span>' +
          '<span class="settings-btns">' +
            '<button id="backupAppBtn" class="settings-btn settings-btn-small settings-btn-icon" title="Save backup file" aria-label="Save backup file" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg><span>Backup</span></button>' +
            '<button id="restoreAppBtn" class="settings-btn settings-btn-small settings-btn-icon" title="Load backup file" aria-label="Load backup file" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V5M7 9l5-5 5 5M5 20h14"/></svg><span>Restore</span></button>' +
          '</span>' +
        '</div>' +
        '<div class="settings-row settings-row-static settings-row-tight settings-nostr-only">' +
          '<span class="settings-name">Nostr backup</span>' +
          '<span class="settings-btns">' +
            '<button id="nostrBackupBtn" class="settings-btn settings-btn-small settings-btn-icon" title="Back up to Nostr" aria-label="Back up to Nostr" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 8.6 4.7 4.7 0 0 1 17.5 18z"/><path d="M12 15v-5M9.5 12.2L12 9.7l2.5 2.5"/></svg><span>Backup</span></button>' +
            '<button id="nostrRestoreBtn" class="settings-btn settings-btn-small settings-btn-icon" title="Restore from Nostr" aria-label="Restore from Nostr" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 8.6 4.7 4.7 0 0 1 17.5 18z"/><path d="M12 10v5M9.5 12.8l2.5 2.5 2.5-2.5"/></svg><span>Restore</span></button>' +
          '</span>' +
        '</div>' +
        '<label class="settings-row settings-row-tight settings-nostr-only">' +
          '<span class="settings-name">Auto backup to Nostr <span class="settings-hint">daily, only if changed</span></span>' +
          '<input type="checkbox" class="settings-switch" id="nostrAutoBackup">' +
        '</label>' +
        '<div class="settings-hint settings-status settings-nostr-only" id="nostrBackupStatus"></div>' +
        '<div class="settings-row settings-row-static settings-row-tight">' +
          '<span class="settings-name">Reset app</span>' +
          '<span class="settings-btns">' +
            '<button id="resetAppBtn" class="settings-btn settings-btn-small settings-btn-danger settings-btn-icon" title="Reset app" aria-label="Reset app" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7"/></svg><span>Reset</span></button>' +
          '</span>' +
        '</div>' +
      '</section>' +

      '</div>' +
      '<button id="saveSettingsBtn" class="settings-btn settings-save" type="button">Save settings</button>' +
    '</div>';

  document.getElementById("httpStationsCheckbox").checked = localStorage.getItem("useOnlyHttps") === "true";
  document.getElementById("leftHandedCheckbox").checked = localStorage.getItem("leftHanded") === "true";
  document.getElementById("stationLogosCheckbox").checked = localStorage.getItem("stationLogos") !== "false";
  document.getElementById("glassRippleCheckbox").checked = localStorage.getItem("glassRipple") === "true";
  document.getElementById("consoleTipsCheckbox").checked = localStorage.getItem("tipsAuto") !== "false";
  document.getElementById("aiLanguageSelect").value = getAiLanguage();

  // folder tabs: one section at a time; the last tab is remembered
  (function() {
    var tabs = modalContent.querySelectorAll(".settings-tab");
    var sections = modalContent.querySelectorAll(".settings-section");
    function show(name) {
      tabs.forEach(function(t) {
        var on = t.dataset.tab === name;
        t.classList.toggle("active", on);
        t.setAttribute("aria-selected", on ? "true" : "false");
      });
      sections.forEach(function(sec) { sec.classList.toggle("is-inactive", sec.dataset.tab !== name); });
      try { localStorage.setItem("settingsTab", name); } catch (e) {}
    }
    tabs.forEach(function(t) { t.addEventListener("click", function() { show(t.dataset.tab); }); });
    var saved = null;
    try { saved = localStorage.getItem("settingsTab"); } catch (e) {}
    show(["playback", "interface", "data"].indexOf(saved) >= 0 ? saved : "playback");
  })();

  // Each setting is applied the moment it changes; Save settings just closes the window.
  function applyHttps() {
    var on = document.getElementById("httpStationsCheckbox").checked;
    localStorage.setItem("useOnlyHttps", on ? "true" : "false");
    if (window.updateUseOnlyHttpsSetting) window.updateUseOnlyHttpsSetting(on);
  }
  function applyLeftHanded() {
    localStorage.setItem("leftHanded", document.getElementById("leftHandedCheckbox").checked ? "true" : "false");
    updateLeftHandedSetting();
  }
  function applyLogos() {
    localStorage.setItem("stationLogos", document.getElementById("stationLogosCheckbox").checked ? "true" : "false");
    document.dispatchEvent(new Event("stationLogosChanged"));
  }
  function applyGlassRipple() {
    localStorage.setItem("glassRipple", document.getElementById("glassRippleCheckbox").checked ? "true" : "false");
    document.dispatchEvent(new Event("glassRippleChanged"));
  }

  function applyConsoleTips() {
    localStorage.setItem("tipsAuto", document.getElementById("consoleTipsCheckbox").checked ? "true" : "false");
    document.dispatchEvent(new Event("tipsAutoChanged"));
  }

  document.getElementById("consoleTipsCheckbox").addEventListener("change", applyConsoleTips);
  document.getElementById("aiLanguageSelect").addEventListener("change", function() { setAiLanguage(this.value); });
  document.getElementById("httpStationsCheckbox").addEventListener("change", applyHttps);
  document.getElementById("leftHandedCheckbox").addEventListener("change", applyLeftHanded);
  document.getElementById("stationLogosCheckbox").addEventListener("change", applyLogos);
  document.getElementById("glassRippleCheckbox").addEventListener("change", applyGlassRipple);

  document.getElementById("saveSettingsBtn").addEventListener("click", function() {
    closeSettingsView(modal, modalContent);
  });

  document.getElementById("resetTasteBtn").addEventListener("click", function() {
    resetTaste();
    const label = this.querySelector("span");
    if (label) label.textContent = "Done ✓";
    this.disabled = true;
  });

  document.getElementById("resetAppBtn").addEventListener("click", async function() {
    const sure = await confirmDialog({ title: "Reset the app?", text: "Favorites, custom playlists and all settings will be erased from this device.", okLabel: "Reset" });
    if (!sure) return;
    localStorage.clear();
    // remembered shares live in IndexedDB too
    try { indexedDB.deleteDatabase("fony-p2p"); } catch (e) {}
    // My music keeps its folder handles in IndexedDB; wipe them too
    new Promise(function(resolve) {
      try {
        var req = indexedDB.deleteDatabase("fony-local");
        req.onsuccess = req.onerror = req.onblocked = function() { resolve(); };
        setTimeout(resolve, 1000);
      } catch (e) { resolve(); }
    }).then(function() { location.reload(); });
  });

  // ---- automatic Nostr backup (js/nostr/autosync.js) ----
  (function() {
    var box = document.getElementById("nostrAutoBackup");
    box.checked = localStorage.getItem("fonyNostrAutoBackup") === "1";
    box.addEventListener("change", async function() {
      var sync = await import("./nostr/autosync.js");
      sync.setAutoBackup(box.checked);
      var st = document.getElementById("nostrBackupStatus");
      st.textContent = box.checked ? "Automatic backup is on. It runs once you are signed in to Nostr." : "";
    });
  })();

  // ---- backup / restore through Nostr (encrypted; shared with Nostr -> Profile, js/nostr/backup-ui.js) ----
  bindBackup({
    backupBtn: document.getElementById("nostrBackupBtn"),
    restoreBtn: document.getElementById("nostrRestoreBtn"),
    say: function(t) { document.getElementById("nostrBackupStatus").textContent = t; },
    onNeedLogin: function() {
      modal.style.display = "none";
      document.dispatchEvent(new CustomEvent("fony:nostr-open", { detail: { tab: "profile", login: true } }));
    }
  });

  document.getElementById("backupAppBtn").addEventListener("click", function() {
    const all = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      // the Nostr sign-in stays on this device
      if (k === "fonyNostrSession") continue;
      all[k] = localStorage.getItem(k);
    }
    const data = JSON.stringify(all, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "fony_backup.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById("restoreAppBtn").addEventListener("click", function() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json";
    input.onchange = function(event) {
      const file = event.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function(loadEvent) {
        try {
          const data = JSON.parse(loadEvent.target.result);
          const keepSession = localStorage.getItem("fonyNostrSession");
          localStorage.clear();
          for (const key in data) {
            localStorage.setItem(key, data[key]);
          }
          if (keepSession) localStorage.setItem("fonyNostrSession", keepSession);
          location.reload();
        } catch (err) {
          toast("Invalid backup file");
        }
      };
      reader.readAsText(file);
    };
    input.click();
  });

  modal.style.display = "block";
}

function handleSettingsClick(e) {
  e.preventDefault();
  openSettingsModal();
}

window.openSettingsModal = openSettingsModal;
window.addEventListener("resize", updateLeftHandedSetting);

(function animateManifestoMascot() {
  // SMIL leg/arm animation ignores the CSS media query, so honour reduced motion here
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.querySelectorAll(".dino-mascot svg").forEach(function(v) { if (v.pauseAnimations) v.pauseAnimations(); });
    }
  } catch (e) {}

  var phrases = [
    "FONY is more than just a music player.",
    "Discover music through people, not algorithms.",
    "Infinite global music streaming, freedom, decentralization.",
    "Unlimited Free Music Streaming.",
    "No subscriptions. No restrictions. No ads.",
    "Seamless 24/7 streaming — anytime, anywhere.",
    "An Interface That Works for You.",
    "Fast, intuitive, and diverse by design.",
    "Dive into the world of music effortlessly.",
    "Share your favorite stations on Nostr.",
    "Follow a playlist, tune in to a friend.",
    "Nostr is optional. The radio is free for everyone.",
    "Decentralized Audio Without Limits.",
    "FONY breaks the barriers of traditional platforms.",
    "Fair, open, and built for the people.",
    "Internet Radio & Music Discovery Tools.",
    "Curated radio stations, endless genres.",
    "AI-powered advisors to expand your sonic horizons."
  ];

  var closedSrc = "/img/dark/about_icon.svg";
  var openSrc = "/img/dark/about_icon_hover.svg";
  var idx = 0;
  var mouthOpen = false;
  var talkTimer = null;
  var wasVisible = false;

  function setMouth(open) {
    var mascot = document.getElementById("manifestoMascot");
    if (mascot) mascot.classList.toggle("mouth-open", !!open);
  }

  function step() {
    var mascot = document.getElementById("manifestoMascot");
    var bubble = document.getElementById("mascotBubble");
    var bubbleText = document.getElementById("mascotBubbleText");
    var visibleNow = !!(mascot && bubble && bubbleText && mascot.offsetParent !== null);

    if (!visibleNow) {
      wasVisible = false;
      clearInterval(talkTimer);
      setTimeout(step, 500);
      return;
    }
    if (!wasVisible) idx = 0;
    wasVisible = true;

    bubbleText.textContent = phrases[idx];
    bubble.classList.add("visible");

    clearInterval(talkTimer);
    talkTimer = setInterval(function() {
      mouthOpen = !mouthOpen;
      setMouth(mouthOpen);
    }, 220);

    var showDuration = Math.max(1600, phrases[idx].length * 60);
    setTimeout(function() {
      clearInterval(talkTimer);
      setMouth(false);
      var stillThere = document.getElementById("mascotBubble");
      if (stillThere) stillThere.classList.remove("visible");
      idx = (idx + 1) % phrases.length;
      setTimeout(step, 500);
    }, showDuration);
  }

  step();
})();
