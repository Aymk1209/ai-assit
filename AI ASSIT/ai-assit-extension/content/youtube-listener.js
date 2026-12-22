// AI ASSIT - YouTube Podcast Listener, Docked Sidebar UI & Real-time Word Detector

(() => {
  if (window.__AI_ASSIT_INITIALIZED__) return;
  window.__AI_ASSIT_INITIALIZED__ = true;

  // Common everyday words we skip for automatic heavy-word API lookup
  const COMMON_WORDS = new Set([
    "about","above","after","again","against","almost","alone","along","already","also","although",
    "always","among","another","answer","anyone","anything","around","asked","asking","available",
    "because","become","becomes","before","began","begin","beginning","behind","being","believe",
    "below","better","between","beyond","billion","black","bottom","bring","brought","build","built",
    "business","called","cannot","cause","certain","change","changes","check","children","clear",
    "clearly","close","comes","coming","company","completely","consider","continue","could","country",
    "couple","course","create","currently","day","days","decided","different","doing","dollars","done",
    "double","down","during","early","easier","easily","either","else","enough","entire","especially",
    "every","everyone","everything","example","except","expect","experience","explain","family","feel",
    "feeling","feels","finally","first","follow","following","force","forget","found","friends","front",
    "further","future","general","generally","getting","given","gives","giving","going","gonna","great",
    "group","guess","happened","happening","happy","having","heard","heavy","hello","helps","higher",
    "himself","history","hours","house","however","human","hundred","ideas","important","include",
    "including","indeed","inside","instead","interest","interesting","issue","issues","itself","keeps",
    "known","knows","large","largely","later","latest","learn","learning","least","leave","level",
    "likely","little","lived","living","local","longer","looked","looking","looks","makes","making",
    "manage","market","matter","maybe","means","meant","media","meeting","member","members","might",
    "million","minutes","moment","money","month","months","morning","mostly","mother","moved","moving",
    "music","myself","named","names","natural","nearly","necessary","needed","needs","neither","never",
    "night","nothing","number","numbers","obviously","often","order","other","others","outside","overall",
    "paper","parent","parents","particular","particularly","parts","party","people","percent","perfect",
    "perhaps","period","person","personal","place","places","playing","please","point","points","possible",
    "possibly","power","present","pretty","probably","problem","problems","process","product","program",
    "provide","public","putting","question","questions","quick","quickly","quite","rather","ready",
    "really","reason","reasons","recent","recently","remember","report","research","result","results",
    "return","right","running","saying","school","second","seconds","seeing","seems","sense","series",
    "serious","service","several","should","showed","showing","shows","similar","simple","simply",
    "since","single","situation","skill","skills","small","social","someone","something","sometimes",
    "somewhere","sorry","sound","sounds","speak","speaking","special","specific","spend","started",
    "starting","state","still","story","strong","study","stuff","subject","success","suddenly","support",
    "suppose","system","taking","talking","telling","terms","thank","thanks","their","theirs","themselves",
    "there","these","thing","things","think","thinking","thinks","third","those","though","thought",
    "thousands","three","through","throughout","today","together","tomorrow","tonight","totally","toward",
    "towards","trying","turned","turning","understand","understanding","until","usually","value","various",
    "video","videos","wants","watch","watching","water","weeks","weird","welcome","whatever","whether",
    "which","while","white","whole","whose","within","without","woman","women","wonder","words","worked",
    "working","works","world","worry","worth","would","writing","written","wrong","years","yesterday","young"
  ]);

  let isEnabled = true;
  let difficultyFilter = "all";
  let pauseOnWordClick = true;
  let dictionary = {};
  let customDictionary = {};
  let mergedDictionary = {};
  let multiWordKeys = [];
  let singleWordKeys = new Set();

  let currentVideoId = null;
  let captionSegments = [];
  let lastCaptionIndex = -1;
  let domCaptionObserver = null;
  let lastDomText = "";
  let speechRecognition = null;
  let isMicActive = false;
  let activeTab = "live"; // "live" | "dictionary"
  let currentTranscriptText = "";

  const detectedWords = []; // [{ key, term, phonetic, audio, category, source, autoSaved, meaning, secondaryPos, secondaryMeaning, example, timestamp }]
  let spotlightKey = null;
  const recentlyDetectedMap = new Map();
  const pendingLookups = new Set();
  const failedLookups = new Set();
  const COOLDOWN_MS = 30000;

  let rootEl = null;
  let statusPillEl = null;
  let learningStateEl = null;
  let liveTabBtnEl = null;
  let dictTabBtnEl = null;
  let heardLabelEl = null;
  let heardTextEl = null;
  let spotlightContainerEl = null;
  let listHeaderCountEl = null;
  let wordListEl = null;
  let liveViewEl = null;
  let dictViewEl = null;
  let dictSearchEl = null;
  let dictListEl = null;
  let micBtnEl = null;

  // ---------- Dictionary Loading ----------

  async function loadDictionaries() {
    try {
      const url = chrome.runtime.getURL("data/dictionary.json");
      const res = await fetch(url);
      dictionary = await res.json();
    } catch {
      dictionary = {};
    }

    const stored = await chrome.storage.local.get([
      "isEnabled",
      "difficultyFilter",
      "pauseOnWordClick",
      "customDictionary"
    ]);
    isEnabled = stored.isEnabled !== undefined ? Boolean(stored.isEnabled) : true;
    difficultyFilter = stored.difficultyFilter || "all";
    pauseOnWordClick = stored.pauseOnWordClick !== undefined ? Boolean(stored.pauseOnWordClick) : true;
    customDictionary = stored.customDictionary || {};
    rebuildDictionaryIndex();
  }

  function rebuildDictionaryIndex() {
    mergedDictionary = { ...dictionary, ...customDictionary };
    const keys = Object.keys(mergedDictionary);
    multiWordKeys = keys
      .filter((k) => k.includes(" ") || k.includes("-"))
      .sort((a, b) => b.length - a.length);
    singleWordKeys = new Set(keys.filter((k) => !k.includes(" ") && !k.includes("-")));
  }

  function normalizeWordVariants(word) {
    const variants = [word];
    if (word.endsWith("s") && word.length > 3) variants.push(word.slice(0, -1));
    if (word.endsWith("es") && word.length > 4) variants.push(word.slice(0, -2));
    if (word.endsWith("ies") && word.length > 5) variants.push(word.slice(0, -3) + "y");
    if (word.endsWith("ed") && word.length > 4) {
      variants.push(word.slice(0, -2));
      variants.push(word.slice(0, -1));
    }
    if (word.endsWith("ing") && word.length > 5) {
      variants.push(word.slice(0, -3));
      variants.push(word.slice(0, -3) + "e");
    }
    if (word.endsWith("ly") && word.length > 4) {
      variants.push(word.slice(0, -2));
    }
    return variants;
  }

  function isHeavyCandidate(word) {
    const clean = word.toLowerCase().replace(/[^a-z-]/g, "");
    if (clean.length < 7 && !clean.includes("-")) return false;
    if (clean.length < 5) return false;
    if (COMMON_WORDS.has(clean)) return false;
    if (failedLookups.has(clean) || pendingLookups.has(clean)) return false;
    return true;
  }

  function lookupWordViaBackground(word) {
    const key = word.toLowerCase().replace(/[^a-z-]/g, "");
    if (!key || pendingLookups.has(key) || failedLookups.has(key)) return;

    pendingLookups.add(key);
    chrome.runtime.sendMessage({ type: "LOOKUP_WORD", word: key }, (res) => {
      pendingLookups.delete(key);
      if (chrome.runtime.lastError) return;
      if (res?.ok && res.entry) {
        pushDetectedTerm(key, res.entry, false);
      } else {
        failedLookups.add(key);
      }
    });
  }

  function analyzeSpokenText(rawText) {
    if (!rawText) return;
    const cleaned = rawText.toLowerCase().replace(/[^\w\s'-]/g, " ");
    const matchedKeys = new Set();

    // 1. Match multi-word phrases in dictionary
    for (const phrase of multiWordKeys) {
      if (cleaned.includes(phrase) && !matchedKeys.has(phrase)) {
        const entry = mergedDictionary[phrase];
        if (entry) {
          matchedKeys.add(phrase);
          pushDetectedTerm(phrase, entry, false);
        }
      }
    }

    // 2. Match single words in dictionary OR auto-lookup heavy candidates via Open Dictionary
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    let apiLookupsThisLine = 0;

    for (const token of tokens) {
      const cleanToken = token.replace(/^'+|'+$/g, "");
      if (!cleanToken) continue;

      let foundInLocal = false;
      for (const variant of normalizeWordVariants(cleanToken)) {
        if (singleWordKeys.has(variant)) {
          foundInLocal = true;
          if (!matchedKeys.has(variant)) {
            matchedKeys.add(variant);
            pushDetectedTerm(variant, mergedDictionary[variant], false);
          }
          break;
        }
      }

      if (!foundInLocal && apiLookupsThisLine < 2 && isHeavyCandidate(cleanToken)) {
        apiLookupsThisLine++;
        lookupWordViaBackground(cleanToken);
      }
    }
  }

  // ---------- UI Construction & Sidebar Docking ----------

  function mountPanel() {
    if (!rootEl) createOverlayUI();
    const secondaryInner =
      document.querySelector("#secondary-inner") ||
      document.querySelector("#secondary");

    if (secondaryInner) {
      rootEl.classList.remove("ai-assit-floating");
      if (rootEl.parentElement !== secondaryInner || secondaryInner.firstElementChild !== rootEl) {
        secondaryInner.prepend(rootEl);
      }
    } else {
      rootEl.classList.add("ai-assit-floating");
      if (rootEl.parentElement !== document.body) {
        document.body.appendChild(rootEl);
      }
    }
  }

  function createOverlayUI() {
    if (document.getElementById("ai-assit-root")) return;

    rootEl = document.createElement("div");
    rootEl.id = "ai-assit-root";
    if (!isEnabled) rootEl.classList.add("ai-assit-hidden");

    rootEl.innerHTML = `
      <div class="ai-assit-panel">
        <div class="ai-assit-header">
          <div class="ai-assit-brand">
            <span class="ai-assit-logo">AI</span>
            <span class="ai-assit-title">AI ASSIT</span>
            <span class="ai-assit-status-pill" id="ai-assit-status-pill">Listening</span>
          </div>
          <div class="ai-assit-controls">
            <button class="ai-assit-icon-btn" id="ai-assit-mic-btn" title="Toggle Microphone Live Listen">🎙️</button>
            <button class="ai-assit-icon-btn" id="ai-assit-resync-btn" title="Resync Transcript">⟳</button>
            <button class="ai-assit-icon-btn" id="ai-assit-collapse-btn" title="Collapse / Expand">─</button>
            <button class="ai-assit-icon-btn" id="ai-assit-close-btn" title="Hide Panel">✕</button>
          </div>
        </div>

        <div class="ai-assit-tabs">
          <div class="ai-assit-tab-group">
            <button class="ai-assit-tab active" id="ai-assit-tab-live">Live (0)</button>
            <button class="ai-assit-tab" id="ai-assit-tab-dict">Dictionary</button>
          </div>
          <span class="ai-assit-learning-state" id="ai-assit-learning-state">● listening</span>
        </div>

        <div class="ai-assit-body" id="ai-assit-live-view">
          <div class="ai-assit-heard-box">
            <div class="ai-assit-heard-top">
              <span class="ai-assit-heard-label" id="ai-assit-heard-label">HEARD RIGHT NOW • SYNCING</span>
              <span class="ai-assit-heard-hint">CLICK ANY WORD</span>
            </div>
            <div class="ai-assit-heard-text" id="ai-assit-heard-text">
              Waiting for podcast speech...
            </div>
          </div>

          <div id="ai-assit-spotlight-container"></div>

          <div class="ai-assit-list-header">
            <span id="ai-assit-list-count">TOUGH WORDS IN THIS PODCAST (0)</span>
            <button class="ai-assit-clear-btn" id="ai-assit-clear-btn">Clear</button>
          </div>

          <div class="ai-assit-word-list" id="ai-assit-word-list">
            <div class="ai-assit-empty">
              <strong>Listening Openly for Any Heavy Word</strong>
              Keep watching the podcast. Whenever any tough or specialized term is spoken, AI ASSIT explains it here automatically.
            </div>
          </div>
        </div>

        <div class="ai-assit-body" id="ai-assit-dict-view" style="display:none;">
          <input
            type="text"
            class="ai-assit-dict-search"
            id="ai-assit-dict-search"
            placeholder="Search saved & built-in dictionary..."
          />
          <div class="ai-assit-word-list" id="ai-assit-dict-list"></div>
        </div>
      </div>
    `;

    statusPillEl = rootEl.querySelector("#ai-assit-status-pill");
    learningStateEl = rootEl.querySelector("#ai-assit-learning-state");
    liveTabBtnEl = rootEl.querySelector("#ai-assit-tab-live");
    dictTabBtnEl = rootEl.querySelector("#ai-assit-tab-dict");
    heardLabelEl = rootEl.querySelector("#ai-assit-heard-label");
    heardTextEl = rootEl.querySelector("#ai-assit-heard-text");
    spotlightContainerEl = rootEl.querySelector("#ai-assit-spotlight-container");
    listHeaderCountEl = rootEl.querySelector("#ai-assit-list-count");
    wordListEl = rootEl.querySelector("#ai-assit-word-list");
    liveViewEl = rootEl.querySelector("#ai-assit-live-view");
    dictViewEl = rootEl.querySelector("#ai-assit-dict-view");
    dictSearchEl = rootEl.querySelector("#ai-assit-dict-search");
    dictListEl = rootEl.querySelector("#ai-assit-dict-list");
    micBtnEl = rootEl.querySelector("#ai-assit-mic-btn");

    // Controls
    rootEl.querySelector("#ai-assit-collapse-btn").addEventListener("click", () => {
      rootEl.classList.toggle("ai-assit-collapsed");
    });
    rootEl.querySelector("#ai-assit-close-btn").addEventListener("click", () => {
      rootEl.classList.add("ai-assit-hidden");
    });
    rootEl.querySelector("#ai-assit-resync-btn").addEventListener("click", () => {
      if (currentVideoId) loadCaptionsForVideo(currentVideoId);
    });
    micBtnEl.addEventListener("click", toggleSpeechRecognition);

    rootEl.querySelector("#ai-assit-clear-btn").addEventListener("click", () => {
      detectedWords.length = 0;
      spotlightKey = null;
      recentlyDetectedMap.clear();
      renderLiveUI();
    });

    // Tabs
    liveTabBtnEl.addEventListener("click", () => switchTab("live"));
    dictTabBtnEl.addEventListener("click", () => switchTab("dictionary"));

    dictSearchEl.addEventListener("input", () => {
      renderInlineDictionary(dictSearchEl.value);
    });

    // Click any word in "HEARD RIGHT NOW"
    heardTextEl.addEventListener("click", (e) => {
      const tokenEl = e.target.closest(".ai-assit-word-token");
      if (!tokenEl) return;
      const word = tokenEl.dataset.word;
      if (!word) return;

      if (pauseOnWordClick) {
        const video = document.querySelector("video");
        if (video && !video.paused) video.pause();
      }
      lookupAndSpotlight(word);
    });
  }

  function switchTab(tab) {
    activeTab = tab;
    liveTabBtnEl.classList.toggle("active", tab === "live");
    dictTabBtnEl.classList.toggle("active", tab === "dictionary");
    liveViewEl.style.display = tab === "live" ? "flex" : "none";
    dictViewEl.style.display = tab === "dictionary" ? "flex" : "none";
    if (tab === "dictionary") {
      renderInlineDictionary(dictSearchEl.value);
    }
  }

  function lookupAndSpotlight(rawWord) {
    const clean = rawWord.toLowerCase().replace(/[^a-z-]/g, "");
    if (!clean) return;

    for (const variant of normalizeWordVariants(clean)) {
      if (mergedDictionary[variant]) {
        pushDetectedTerm(variant, mergedDictionary[variant], true);
        return;
      }
    }

    chrome.runtime.sendMessage({ type: "LOOKUP_WORD", word: clean }, (res) => {
      if (res?.ok && res.entry) {
        pushDetectedTerm(clean, res.entry, true);
      }
    });
  }

  function passesDifficultyFilter(entry) {
    if (difficultyFilter === "all") return true;
    const cat = (entry.category || "").toLowerCase();
    if (difficultyFilter === "expert") {
      return cat.includes("expert") || cat.includes("philosophy") || cat.includes("ai");
    }
    return true;
  }

  function pushDetectedTerm(key, entry, forceShow = false) {
    if (!passesDifficultyFilter(entry) && !forceShow) return;

    const now = Date.now();
    const lastSeen = recentlyDetectedMap.get(key) || 0;
    if (!forceShow && now - lastSeen < COOLDOWN_MS) return;
    recentlyDetectedMap.set(key, now);

    const video = document.querySelector("video");
    const timestamp = video ? formatVideoTime(video.currentTime) : "";

    const existingIdx = detectedWords.findIndex((c) => c.key === key);
    if (existingIdx !== -1) {
      detectedWords.splice(existingIdx, 1);
    }

    detectedWords.unshift({
      key,
      term: entry.term || key,
      phonetic: entry.phonetic || "",
      audio: entry.audio || "",
      category: entry.category || "Heavy",
      source: entry.source || "Dictionary",
      autoSaved: Boolean(entry.autoSaved),
      meaning: entry.meaning,
      secondaryPos: entry.secondaryPos || "",
      secondaryMeaning: entry.secondaryMeaning || "",
      example: entry.example || "",
      timestamp
    });

    if (detectedWords.length > 40) detectedWords.pop();
    spotlightKey = key;
    renderLiveUI();

    chrome.runtime.sendMessage({
      type: "RECORD_DETECTED_TERM",
      payload: {
        term: entry.term || key,
        category: entry.category || "Heavy",
        meaning: entry.meaning
      }
    }).catch(() => {});
  }

  function renderHeardText(text) {
    currentTranscriptText = text;
    if (!heardTextEl) return;

    const words = text.split(/\s+/).filter(Boolean);
    const toughSet = new Set(detectedWords.map((w) => w.key));

    heardTextEl.innerHTML = words
      .map((w) => {
        const clean = w.toLowerCase().replace(/[^a-z-]/g, "");
        const isTough =
          toughSet.has(clean) ||
          normalizeWordVariants(clean).some((v) => singleWordKeys.has(v));
        return `<span class="ai-assit-word-token ${isTough ? "is-tough" : ""}" data-word="${escapeHtml(clean)}">${escapeHtml(w)}</span>`;
      })
      .join(" ");
  }

  function renderLiveUI() {
    if (!rootEl) return;

    liveTabBtnEl.textContent = `Live (${detectedWords.length})`;
    listHeaderCountEl.textContent = `TOUGH WORDS IN THIS PODCAST (${detectedWords.length})`;

    const spotlightItem =
      detectedWords.find((w) => w.key === spotlightKey) || detectedWords[0] || null;

    if (spotlightItem) {
      spotlightContainerEl.innerHTML = `
        <div class="ai-assit-spotlight">
          <div class="ai-assit-spotlight-top">
            <div>
              <div class="ai-assit-spotlight-word">${escapeHtml(spotlightItem.term)}</div>
              ${spotlightItem.phonetic ? `<div class="ai-assit-phonetic">${escapeHtml(spotlightItem.phonetic)}</div>` : ""}
            </div>
            <div class="ai-assit-badges">
              <span class="ai-assit-badge">${escapeHtml(spotlightItem.category)}</span>
              ${spotlightItem.source === "Open Dictionary" ? `<span class="ai-assit-badge open">Open Dictionary</span>` : ""}
              ${spotlightItem.autoSaved ? `<span class="ai-assit-badge saved">Auto-Saved</span>` : ""}
            </div>
          </div>
          <p class="ai-assit-spotlight-meaning">${escapeHtml(spotlightItem.meaning)}</p>
          ${
            spotlightItem.secondaryMeaning
              ? `<p class="ai-assit-spotlight-extra">Also (${escapeHtml(spotlightItem.secondaryPos || "alt")}): ${escapeHtml(spotlightItem.secondaryMeaning)}</p>`
              : ""
          }
          ${
            spotlightItem.example
              ? `<div class="ai-assit-spotlight-example">"${escapeHtml(spotlightItem.example)}"</div>`
              : ""
          }
          <div class="ai-assit-spotlight-footer">
            <span>${spotlightItem.timestamp ? `⏱ ${escapeHtml(spotlightItem.timestamp)}` : ""}</span>
            <button class="ai-assit-speak-btn" id="ai-assit-speak-btn">🔊 Pronounce</button>
          </div>
        </div>
      `;

      const speakBtn = spotlightContainerEl.querySelector("#ai-assit-speak-btn");
      speakBtn?.addEventListener("click", () => {
        if (spotlightItem.audio) {
          new Audio(spotlightItem.audio).play().catch(() => speakText(spotlightItem.term));
        } else {
          speakText(spotlightItem.term);
        }
      });
    } else {
      spotlightContainerEl.innerHTML = "";
    }

    if (detectedWords.length === 0) {
      wordListEl.innerHTML = `
        <div class="ai-assit-empty">
          <strong>Listening Openly for Any Heavy Word</strong>
          Keep watching the podcast. Whenever any tough or specialized term is spoken, AI ASSIT explains it here automatically.
        </div>
      `;
      return;
    }

    wordListEl.innerHTML = detectedWords
      .map(
        (item) => `
        <div class="ai-assit-list-item ${spotlightItem && item.key === spotlightItem.key ? "active" : ""}" data-key="${escapeHtml(item.key)}">
          <div class="ai-assit-list-item-top">
            <span class="ai-assit-list-term">${escapeHtml(item.term)}</span>
            <span class="ai-assit-list-time">${escapeHtml(item.timestamp)}</span>
          </div>
          <div class="ai-assit-list-preview">${escapeHtml(item.meaning)}</div>
        </div>
      `
      )
      .join("");

    wordListEl.querySelectorAll(".ai-assit-list-item").forEach((el) => {
      el.addEventListener("click", () => {
        spotlightKey = el.dataset.key;
        renderLiveUI();
      });
    });
  }

  function renderInlineDictionary(query) {
    const q = (query || "").trim().toLowerCase();
    const entries = Object.values(mergedDictionary).sort((a, b) =>
      (a.term || "").localeCompare(b.term || "")
    );
    const filtered = q
      ? entries.filter(
          (e) =>
            (e.term || "").toLowerCase().includes(q) ||
            (e.meaning || "").toLowerCase().includes(q)
        )
      : entries.slice(0, 50);

    if (filtered.length === 0) {
      dictListEl.innerHTML = `<div class="ai-assit-empty">No matching terms found.</div>`;
      return;
    }

    dictListEl.innerHTML = filtered
      .map(
        (e) => `
        <div class="ai-assit-list-item">
          <div class="ai-assit-list-item-top">
            <span class="ai-assit-list-term">${escapeHtml(e.term)}</span>
            <span class="ai-assit-badge">${escapeHtml(e.category || "Heavy")}</span>
          </div>
          <div class="ai-assit-list-preview" style="white-space:normal;">${escapeHtml(e.meaning)}</div>
        </div>
      `
      )
      .join("");
  }

  function speakText(text) {
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "en-US";
      window.speechSynthesis.speak(utter);
    } catch {}
  }

  function formatVideoTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setStatus(pillText, isPaused) {
    if (statusPillEl) {
      statusPillEl.textContent = pillText;
      statusPillEl.classList.toggle("paused", Boolean(isPaused));
    }
    if (learningStateEl) {
      learningStateEl.textContent = isPaused ? "❚❚ learning paused" : "● listening";
    }
  }

  function processSpokenText(text) {
    if (!isEnabled || !text) return;
    const cleanText = text.replace(/\s+/g, " ").trim();
    if (!cleanText || cleanText === currentTranscriptText) return;

    renderHeardText(cleanText);
    analyzeSpokenText(cleanText);
  }

  // ---------- Tier 1: Auto-Synced Transcript via Page Bridge ----------

  function getVideoIdFromUrl() {
    const params = new URLSearchParams(window.location.search);
    return params.get("v");
  }

  function parseTimedTextRaw(rawText) {
    const trimmed = (rawText || "").trim();
    if (!trimmed) return [];

    if (trimmed.startsWith("{")) {
      try {
        const capData = JSON.parse(trimmed);
        if (Array.isArray(capData?.events)) {
          return capData.events
            .filter((ev) => Array.isArray(ev.segs) && ev.tStartMs !== undefined)
            .map((ev) => ({
              startSec: ev.tStartMs / 1000,
              endSec: (ev.tStartMs + (ev.dDurationMs || 3000)) / 1000,
              text: ev.segs.map((s) => s.utf8 || "").join("").replace(/\s+/g, " ").trim()
            }))
            .filter((seg) => seg.text.length > 0);
        }
      } catch {}
    }

    try {
      const doc = new DOMParser().parseFromString(trimmed, "text/xml");
      const textNodes = doc.querySelectorAll("text, p");
      const segments = [];
      textNodes.forEach((node) => {
        const text = (node.textContent || "").replace(/\s+/g, " ").trim();
        if (!text) return;
        if (node.tagName.toLowerCase() === "p") {
          const tMs = Number(node.getAttribute("t") || 0);
          const dMs = Number(node.getAttribute("d") || 3000);
          segments.push({ startSec: tMs / 1000, endSec: (tMs + dMs) / 1000, text });
        } else {
          const start = Number(node.getAttribute("start") || 0);
          const dur = Number(node.getAttribute("dur") || 3);
          segments.push({ startSec: start, endSec: start + dur, text });
        }
      });
      return segments;
    } catch {
      return [];
    }
  }

  function applyCaptionSegments(segments) {
    if (!Array.isArray(segments) || segments.length === 0) return;
    captionSegments = segments;
    lastCaptionIndex = -1;
    const video = document.querySelector("video");
    setStatus(video && !video.paused ? "Listening" : "Paused", Boolean(video && video.paused));
    if (heardLabelEl) {
      heardLabelEl.textContent = `HEARD RIGHT NOW • TRANSCRIPT SYNCED (${segments.length} LINES)`;
    }
    handleVideoTimeUpdate();
  }

  function loadCaptionsForVideo(videoId) {
    captionSegments = [];
    lastCaptionIndex = -1;
    if (!videoId) return;

    if (heardLabelEl) {
      heardLabelEl.textContent = "HEARD RIGHT NOW • SYNCING...";
    }
    window.postMessage(
      {
        source: "AI_ASSIT_CONTENT",
        type: "REQUEST_TRANSCRIPT",
        payload: { videoId }
      },
      "*"
    );
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data?.source !== "AI_ASSIT_BRIDGE") return;

    const { type, payload } = event.data;
    if (type === "TRANSCRIPT_SEGMENTS" && payload?.segments?.length) {
      if (!payload.videoId || payload.videoId === currentVideoId) {
        applyCaptionSegments(payload.segments);
      }
    } else if (type === "TIMEDTEXT_RAW" && payload?.text) {
      const segs = parseTimedTextRaw(payload.text);
      if (segs.length > 0) applyCaptionSegments(segs);
    } else if (type === "TRANSCRIPT_UNAVAILABLE" && captionSegments.length === 0) {
      if (heardLabelEl) {
        heardLabelEl.textContent = "HEARD RIGHT NOW • CC OR MIC MODE";
      }
      if (heardTextEl) {
        heardTextEl.textContent = "Turn on YouTube CC (subtitles) or click 🎙️ Mic to listen live.";
      }
    }
  });

  function handleVideoTimeUpdate() {
    if (!isEnabled || captionSegments.length === 0) return;
    const video = document.querySelector("video");
    if (!video) return;

    const currentSec = video.currentTime;
    let idx = -1;
    for (let i = 0; i < captionSegments.length; i++) {
      const seg = captionSegments[i];
      if (currentSec >= seg.startSec && currentSec <= seg.endSec + 0.5) {
        idx = i;
        break;
      }
    }

    if (idx !== -1 && idx !== lastCaptionIndex) {
      lastCaptionIndex = idx;
      processSpokenText(captionSegments[idx].text);
    }
  }

  // ---------- Tier 2: Live DOM Caption Observer ----------

  function startDomCaptionObserver() {
    if (domCaptionObserver) domCaptionObserver.disconnect();
    domCaptionObserver = new MutationObserver(() => {
      if (!isEnabled) return;
      const segments = document.querySelectorAll(".ytp-caption-segment");
      if (!segments.length) return;
      const combined = Array.from(segments).map((el) => el.textContent || "").join(" ").trim();
      if (combined && combined !== lastDomText) {
        lastDomText = combined;
        if (heardLabelEl && captionSegments.length === 0) {
          heardLabelEl.textContent = "HEARD RIGHT NOW • LIVE CAPTIONS";
        }
        processSpokenText(combined);
      }
    });

    domCaptionObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  // ---------- Tier 3: Optional Microphone Speech Recognition ----------

  function toggleSpeechRecognition() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;

    if (isMicActive && speechRecognition) {
      isMicActive = false;
      speechRecognition.stop();
      micBtnEl?.classList.remove("active");
      setStatus("Listening", false);
      return;
    }

    speechRecognition = new SpeechRec();
    speechRecognition.continuous = true;
    speechRecognition.interimResults = true;
    speechRecognition.lang = "en-US";

    speechRecognition.onresult = (event) => {
      let transcript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript + " ";
      }
      processSpokenText(transcript);
    };

    speechRecognition.onerror = () => {
      isMicActive = false;
      micBtnEl?.classList.remove("active");
    };

    speechRecognition.onend = () => {
      if (isMicActive && isEnabled) {
        try { speechRecognition.start(); } catch {}
      }
    };

    try {
      speechRecognition.start();
      isMicActive = true;
      micBtnEl?.classList.add("active");
      setStatus("Mic Active", false);
    } catch {}
  }

  // ---------- Lifecycle ----------

  function attachVideoListener() {
    const video = document.querySelector("video");
    if (video && !video.__aiAssitBound) {
      video.__aiAssitBound = true;
      video.addEventListener("timeupdate", handleVideoTimeUpdate);
      video.addEventListener("pause", () => {
        if (!isMicActive) setStatus("Paused", true);
      });
      video.addEventListener("play", () => {
        setStatus(isMicActive ? "Mic Active" : "Listening", false);
      });
    }
  }

  function handleNavigation() {
    const videoId = getVideoIdFromUrl();
    const isWatchPage = window.location.pathname === "/watch" && Boolean(videoId);

    mountPanel();

    if (!isWatchPage || !isEnabled) {
      rootEl?.classList.add("ai-assit-hidden");
      return;
    }

    rootEl?.classList.remove("ai-assit-hidden");

    if (videoId !== currentVideoId) {
      currentVideoId = videoId;
      detectedWords.length = 0;
      spotlightKey = null;
      recentlyDetectedMap.clear();
      renderLiveUI();
      if (heardTextEl) heardTextEl.textContent = "Waiting for podcast speech...";
      loadCaptionsForVideo(videoId);
    }

    attachVideoListener();
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "STATE_CHANGED") {
      isEnabled = Boolean(message.isEnabled);
      if (!isEnabled && isMicActive) toggleSpeechRecognition();
      handleNavigation();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") {
      if (changes.isEnabled) {
        isEnabled = Boolean(changes.isEnabled.newValue);
        handleNavigation();
      }
      if (changes.difficultyFilter) {
        difficultyFilter = changes.difficultyFilter.newValue || "all";
      }
      if (changes.pauseOnWordClick) {
        pauseOnWordClick = Boolean(changes.pauseOnWordClick.newValue);
      }
      if (changes.customDictionary) {
        customDictionary = changes.customDictionary.newValue || {};
        rebuildDictionaryIndex();
      }
    }
  });

  loadDictionaries().then(() => {
    createOverlayUI();
    startDomCaptionObserver();
    handleNavigation();

    window.addEventListener("yt-navigate-finish", () => {
      setTimeout(handleNavigation, 450);
    });

    setInterval(() => {
      if (window.location.pathname === "/watch" && isEnabled) {
        mountPanel();
        attachVideoListener();
        const vid = getVideoIdFromUrl();
        if (vid && vid !== currentVideoId) handleNavigation();
      }
    }, 1500);
  });
})();
