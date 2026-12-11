(function injectCollectionListCSS() {
  if (!window.__collectionListStyleInjected) {
    const style = document.createElement('style');
    style.textContent = `
      .collect-link, .collect-link:hover, .collect-link:focus { color: #00F2B8 !important; text-decoration: none !important; cursor: pointer; }
      .collect-link > span { border-bottom: 1px dashed rgba(0, 242, 184, 0.35); transition: border-color 0.18s; }
      .collect-link:hover > span { border-bottom-style: solid; border-bottom-color: #00F2B8; }
      .collection-list .collection-remove-btn, 
      .collection-list .collection-view-link {
        display: none !important;
        opacity: 0.35;
        transition: opacity 0.18s;
      }
      .collection-list li {
        padding: 2px 0 2px 0 !important;
        margin-bottom: 3px !important;
        border-bottom: 1px solid rgba(120,120,120,0.10);
        font-size: 1.01em;
        line-height: 1.3;
        background: none;
        position: relative;
      }
      .collection-list li:hover > .collection-remove-btn,
      .collection-list li:hover .collection-remove-btn,
      .collection-list li:hover > .collection-view-link,
      .collection-list li:hover .collection-view-link {
        display: inline-block !important;
        opacity: 1 !important;
      }
      .collection-list li:hover {
        background: rgba(0,242,184,0.05);
        transition: background 0.13s;
      }
      @media (hover: none) {
        .collection-list .collection-remove-btn, .collection-list .collection-view-link { display: inline-block !important; opacity: 1 !important; }
      }
    `;
    document.head.appendChild(style);
    window.__collectionListStyleInjected = true;
  }
})();

export function getCollection() {
  try {
    return JSON.parse(localStorage.getItem("fonyCollection") || "[]");
  } catch {
    return [];
  }
}

export function saveCollection(collection) {
  localStorage.setItem("fonyCollection", JSON.stringify(collection));
}

export function addTrackToCollection(artist, track) {
  const collection = getCollection();
  if (!collection.some(t => t.artist === artist && t.track === track)) {
    collection.push({ artist, track });
    saveCollection(collection);
    return true;
  }
  return false;
}

export function removeTrackFromCollection(artist, track) {
  const collection = getCollection();
  const newCollection = collection.filter(t => !(t.artist === artist && t.track === track));
  saveCollection(newCollection);
}

export function clearCollection() {
  localStorage.removeItem("fonyCollection");
}

// "clear collection" asks first, right in the chat: the answer replaces the question
function askClearCollection(add) {
  const n = getCollection().length;
  if (!n) {
    add("bot", "Collection is empty.<br><br>");
    return;
  }
  add("bot", `<div class="collect-confirm">
    Clear your collection (${n} ${n === 1 ? "track" : "tracks"})? This can't be undone.
    <div style="display:flex; gap:16px; margin-top:10px;">
      <a href="#" class="collect-link collect-confirm-yes">🗑️ <span>yes, clear</span></a>
      <a href="#" class="collect-link collect-confirm-no">↩️ <span>cancel</span></a>
    </div>
  </div>`);
}

document.addEventListener("click", e => {
  const btn = e.target.closest && e.target.closest(".collect-confirm-yes, .collect-confirm-no");
  if (!btn) return;
  e.preventDefault();
  const box = btn.closest(".collect-confirm");
  if (btn.classList.contains("collect-confirm-yes")) {
    clearCollection();
    box.textContent = "Collection cleared.";
  } else {
    box.textContent = "Cancelled, your collection is kept.";
  }
});

export function createMainCollectMenuHtml() {
  return `
 <div style="margin-top:10px; font-weight:600; color:#FFFFFF;">
      Collect your Now Playing tracks and get AI-powered recommendations.
    </div>
    <div style="display:flex; flex-direction: row; gap: 16px; margin-top: 10px;">
      <a href="#" class="collect-link collect-track">➕ <span>collect track</span></a>
      <a href="#" class="collect-link collect-view">📂 <span>view collection</span></a>
      <a href="#" class="collect-link collect-recommend">🎵 <span>recommendations</span></a>
      <a href="#" class="collect-link collect-clear">🗑️ <span>clear collection</span></a>
    </div><br><br>
  `;
}

export function setupCollectionMenuHandlers(addMessage, getCollectionRecommendations) {
  setTimeout(() => {
    const msgDiv = document.querySelector("#chatMessages .chat-message.bot-message:last-child");
    if (!msgDiv) return;

    msgDiv.querySelectorAll(".collect-track").forEach(a => {
      a.addEventListener("click", e => {
        e.preventDefault();

        const currentTrackElem = document.querySelector("#currentTrack .scrolling-text");
        const nowPlayingText = currentTrackElem ? currentTrackElem.textContent.trim() : "";
        if (!nowPlayingText) {
          addMessage("bot", "⚠️ No track is currently playing.");
          return;
        }

        let artist = "", track = "";
        if (nowPlayingText.includes(" - ")) {
          [artist, track] = nowPlayingText.split(" - ", 2);
        } else if (nowPlayingText.includes(" – ")) {
          [artist, track] = nowPlayingText.split(" – ", 2);
        } else {
          track = nowPlayingText;
        }
        artist = artist.trim();
        track = track.trim();

        addTrackToCollection(artist, track);
        addMessage("bot", `Track added to collection: ${artist} – ${track}<br><br>`);
      });
    });

    msgDiv.querySelectorAll(".collect-view").forEach(a => {
      a.addEventListener("click", e => {
        e.preventDefault();
        showCollectionHtml(addMessage);
      });
    });

    msgDiv.querySelectorAll(".collect-clear").forEach(a => {
      a.onclick = e => {
        e.preventDefault();
        askClearCollection(addMessage);
      };
    });

    msgDiv.querySelectorAll(".collect-recommend").forEach(a => {
      a.addEventListener("click", async e => {
        e.preventDefault();
        const collection = getCollection();
        if (!collection.length) {
          addMessage("bot", "Collection is empty.<br><br>");
          return;
        }
        const typingIndicator = document.createElement("div");
        typingIndicator.classList.add("chat-message", "bot-message", "typing-indicator");
        typingIndicator.innerHTML = `<span class="dot-flash"></span>`;
        const chatMessagesElem = document.getElementById("chatMessages");
        chatMessagesElem.appendChild(typingIndicator);
        chatMessagesElem.scrollTop = chatMessagesElem.scrollHeight;

        const response = await getCollectionRecommendations(collection);

        typingIndicator.remove();

        if (response && response.content) addMessage("bot", response.content);
      });
    });
  }, 100);
}

function showCollectionHtml(addMessage) {
  const collection = getCollection();
  if (!collection.length) {
    addMessage("bot", "Collection is empty.<br><br>");
    return;
  }
  let html = "<b>Your collection:</b><ul class='collection-list' style='padding-left:18px;'>";
  collection.forEach((t) => {
    const query = encodeURIComponent(`${t.artist} ${t.track}`);
    const googleSearchUrl = `https://www.google.com/search?q=${query}`;
    html += `<li>
      ${t.artist} – ${t.track}
      <a href="${googleSearchUrl}" target="_blank" rel="noopener" class="collection-view-link" style="margin-left:12px;font-size:15px;">🔎</a>
      <button class="collection-remove-btn" 
        data-artist="${encodeURIComponent(t.artist)}"
        data-track="${encodeURIComponent(t.track)}"
        style="margin-left:8px;background:transparent;border:none;color:#FF2B47;cursor:pointer;font-size:13px;vertical-align:middle;opacity:0.35;transition:opacity 0.18s;"
        title="Remove from collection"
      >🗑️</button>
    </li>`;
  });
  html += "</ul>";
  addMessage("bot", html);

  setTimeout(() => {
    document.querySelectorAll('.collection-remove-btn').forEach(btn => {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        const artist = decodeURIComponent(btn.dataset.artist);
        const track = decodeURIComponent(btn.dataset.track);
        removeTrackFromCollection(artist, track);
        showCollectionHtml(addMessage);
      });
    });
  }, 50);
}

export function setupMobileCollectionHandlers(addMobileMessage, getCollectionRecommendations) {
  setTimeout(() => {
    const container = document.getElementById('mobileChatMessages');
    if (!container) return;

    container.querySelectorAll(".collect-track").forEach(a => {
      a.addEventListener("click", e => {
        e.preventDefault();

        const currentTrackElem = document.querySelector("#currentTrack .scrolling-text");
        const nowPlayingText = currentTrackElem ? currentTrackElem.textContent.trim() : "";
        if (!nowPlayingText) {
          addMobileMessage("bot", "⚠️ No track is currently playing.");
          return;
        }

        let artist = "", track = "";
        if (nowPlayingText.includes(" - ")) {
          [artist, track] = nowPlayingText.split(" - ", 2);
        } else if (nowPlayingText.includes(" – ")) {
          [artist, track] = nowPlayingText.split(" – ", 2);
        } else {
          track = nowPlayingText;
        }
        artist = artist.trim();
        track = track.trim();

        addTrackToCollection(artist, track);
        addMobileMessage("bot", `Track added to collection: ${artist} – ${track}<br><br>`);
      });
    });

    container.querySelectorAll(".collect-view").forEach(a => {
      a.addEventListener("click", e => {
        e.preventDefault();
        showCollectionHtmlMobile(addMobileMessage);
      });
    });

    container.querySelectorAll(".collect-clear").forEach(a => {
      a.onclick = e => {
        e.preventDefault();
        askClearCollection(addMobileMessage);
      };
    });

    container.querySelectorAll(".collect-recommend").forEach(a => {
      a.addEventListener("click", async e => {
        e.preventDefault();
        const collection = getCollection();
        if (!collection.length) {
          addMobileMessage("bot", "Collection is empty.<br><br>");
          return;
        }
        const mobileChatMessagesElem = document.getElementById('mobileChatMessages');
        const typingIndicator = document.createElement("div");
        typingIndicator.classList.add("chat-message", "bot-message", "typing-indicator");
        typingIndicator.innerHTML = `<span class="dot-flash"></span>`;
        mobileChatMessagesElem.appendChild(typingIndicator);
        mobileChatMessagesElem.scrollTop = mobileChatMessagesElem.scrollHeight;

        const response = await getCollectionRecommendations(collection);

        typingIndicator.remove();

        if (response && response.content) addMobileMessage("bot", response.content);
      });
    });
  }, 100);
}

function showCollectionHtmlMobile(addMobileMessage) {
  const collection = getCollection();
  if (!collection.length) {
    addMobileMessage("bot", "Collection is empty.<br><br>");
    return;
  }
  let html = "<b>Your collection:</b><ul class='collection-list' style='padding-left:18px;'>";
  collection.forEach((t) => {
    const query = encodeURIComponent(`${t.artist} ${t.track}`);
    const googleSearchUrl = `https://www.google.com/search?q=${query}`;
    html += `<li>
      ${t.artist} – ${t.track}
      <a href="${googleSearchUrl}" target="_blank" rel="noopener" class="collection-view-link" style="margin-left:12px;font-size:15px;">🔎</a>
      <button class="collection-remove-btn" 
        data-artist="${encodeURIComponent(t.artist)}"
        data-track="${encodeURIComponent(t.track)}"
        style="margin-left:8px;background:transparent;border:none;color:#FF2B47;cursor:pointer;font-size:13px;vertical-align:middle;opacity:0.35;transition:opacity 0.18s;"
        title="Remove from collection"
      >🗑️</button>
    </li>`;
  });
  html += "</ul>";
  addMobileMessage("bot", html);

  setTimeout(() => {
    document.querySelectorAll('.collection-remove-btn').forEach(btn => {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        const artist = decodeURIComponent(btn.dataset.artist);
        const track = decodeURIComponent(btn.dataset.track);
        removeTrackFromCollection(artist, track);
        showCollectionHtmlMobile(addMobileMessage);
      });
    });
  }, 50);
}
