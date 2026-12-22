// AI ASSIT - Toolbar Popup Script

let builtInDict = {};
let customDict = {};

const toggleEl = document.getElementById("toggle-enabled");
const savedCountEl = document.getElementById("saved-count");
const ytBannerEl = document.getElementById("yt-banner");
const ytStatusTextEl = document.getElementById("yt-status-text");
const refreshYtBtn = document.getElementById("refresh-yt-btn");

const dictSearchEl = document.getElementById("dict-search");
const searchBtn = document.getElementById("search-btn");
const lookupResultEl = document.getElementById("lookup-result");

const toggleAddBtn = document.getElementById("toggle-add-btn");
const addFormEl = document.getElementById("add-term-form");
const cancelAddBtn = document.getElementById("cancel-add-btn");
const formMsgEl = document.getElementById("form-msg");

const filterAllBtn = document.getElementById("filter-all");
const filterHeavyBtn = document.getElementById("filter-heavy");
const filterExpertBtn = document.getElementById("filter-expert");

const pauseClickEl = document.getElementById("toggle-pause-click");
const autoSaveEl = document.getElementById("toggle-auto-save");

async function init() {
  try {
    const res = await fetch(chrome.runtime.getURL("data/dictionary.json"));
    builtInDict = await res.json();
  } catch {
    builtInDict = {};
  }

  const stored = await chrome.storage.local.get([
    "isEnabled",
    "customDictionary",
    "difficultyFilter",
    "pauseOnWordClick",
    "autoSaveLookups"
  ]);

  toggleEl.checked = stored.isEnabled !== undefined ? Boolean(stored.isEnabled) : true;
  pauseClickEl.checked = stored.pauseOnWordClick !== undefined ? Boolean(stored.pauseOnWordClick) : true;
  autoSaveEl.checked = stored.autoSaveLookups !== undefined ? Boolean(stored.autoSaveLookups) : true;
  customDict = stored.customDictionary || {};

  updateCounts();
  setActiveFilter(stored.difficultyFilter || "all");
  checkYouTubeTab();
}

function updateCounts() {
  const combined = Object.values({ ...builtInDict, ...customDict });
  const total = combined.length;
  const expertCount = combined.filter((e) => {
    const c = (e.category || "").toLowerCase();
    return c.includes("expert") || c.includes("philosophy") || c.includes("ai");
  }).length;
  const heavyCount = total - expertCount;

  savedCountEl.textContent = total;
  filterAllBtn.textContent = `All (${total})`;
  filterHeavyBtn.textContent = `Heavy (${heavyCount})`;
  filterExpertBtn.textContent = `Expert (${expertCount})`;
}

function setActiveFilter(filter) {
  document.querySelectorAll(".filter-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.filter === filter);
  });
}

function checkYouTubeTab() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (tab && tab.url && tab.url.includes("youtube.com")) {
      ytBannerEl.classList.remove("disconnected");
      ytStatusTextEl.textContent = "Connected to YouTube";
    } else {
      ytBannerEl.classList.add("disconnected");
      ytStatusTextEl.textContent = "Open a YouTube video to start";
    }
  });
}

refreshYtBtn.addEventListener("click", () => {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]?.id) {
      chrome.tabs.reload(tabs[0].id);
    }
  });
});

toggleEl.addEventListener("change", () => {
  chrome.runtime.sendMessage({
    type: "TOGGLE_ENABLED",
    enabled: toggleEl.checked
  });
});

pauseClickEl.addEventListener("change", () => {
  chrome.storage.local.set({ pauseOnWordClick: pauseClickEl.checked });
});

autoSaveEl.addEventListener("change", () => {
  chrome.storage.local.set({ autoSaveLookups: autoSaveEl.checked });
});

document.querySelectorAll(".filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const filter = btn.dataset.filter;
    setActiveFilter(filter);
    chrome.storage.local.set({ difficultyFilter: filter });
  });
});

function performLookup() {
  const query = dictSearchEl.value.trim();
  if (!query) return;
  lookupResultEl.style.display = "block";
  lookupResultEl.innerHTML = `<span style="color:#94a3b8;">Looking up "${escapeHtml(query)}"...</span>`;

  chrome.runtime.sendMessage({ type: "LOOKUP_WORD", word: query }, (res) => {
    if (res?.ok && res.entry) {
      const e = res.entry;
      lookupResultEl.innerHTML = `
        <div>
          <strong>${escapeHtml(e.term)}</strong>
          ${e.phonetic ? `<span class="lookup-phonetic">${escapeHtml(e.phonetic)}</span>` : ""}
        </div>
        <div style="margin-top:4px;color:#cbd5e1;">${escapeHtml(e.meaning)}</div>
      `;
      if (e.autoSaved) {
        customDict[query.toLowerCase()] = e;
        updateCounts();
      }
    } else {
      lookupResultEl.innerHTML = `<span style="color:#f87171;">No definition found for "${escapeHtml(query)}". Use "+ Add Word" to save it!</span>`;
    }
  });
}

searchBtn.addEventListener("click", performLookup);
dictSearchEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") performLookup();
});

toggleAddBtn.addEventListener("click", () => {
  const visible = addFormEl.style.display === "flex";
  addFormEl.style.display = visible ? "none" : "flex";
});

cancelAddBtn.addEventListener("click", () => {
  addFormEl.style.display = "none";
});

addFormEl.addEventListener("submit", (e) => {
  e.preventDefault();
  const term = document.getElementById("new-term").value.trim();
  const category = document.getElementById("new-category").value;
  const meaning = document.getElementById("new-meaning").value.trim();
  if (!term || !meaning) return;

  chrome.runtime.sendMessage(
    {
      type: "SAVE_CUSTOM_TERM",
      payload: { term, category, meaning }
    },
    (res) => {
      if (res?.ok) {
        customDict[term.toLowerCase()] = { term, category, meaning };
        updateCounts();
        addFormEl.reset();
        formMsgEl.textContent = `Saved "${term}"!`;
        setTimeout(() => (formMsgEl.textContent = ""), 2500);
      }
    }
  );
});

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

init();
