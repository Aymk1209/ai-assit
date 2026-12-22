// AI ASSIT - Background Service Worker (Manifest V3)

const DEFAULT_SETTINGS = {
  isEnabled: true,
  difficultyFilter: "all", // "all" | "heavy" | "expert"
  pauseOnWordClick: true,
  autoSaveLookups: true,
  customDictionary: {},
  detectedHistory: []
};

let builtInDictCache = null;

async function getBuiltInDict() {
  if (builtInDictCache) return builtInDictCache;
  try {
    const res = await fetch(chrome.runtime.getURL("data/dictionary.json"));
    builtInDictCache = await res.json();
  } catch {
    builtInDictCache = {};
  }
  return builtInDictCache;
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  const toSet = {};
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (existing[key] === undefined) {
      toSet[key] = value;
    }
  }
  if (Object.keys(toSet).length > 0) {
    await chrome.storage.local.set(toSet);
  }
  const isEnabled = existing.isEnabled !== undefined ? existing.isEnabled : DEFAULT_SETTINGS.isEnabled;
  updateBadge(isEnabled);
});

chrome.runtime.onStartup.addListener(async () => {
  const { isEnabled = true } = await chrome.storage.local.get("isEnabled");
  updateBadge(isEnabled);
});

function updateBadge(isEnabled) {
  chrome.action.setBadgeText({ text: isEnabled ? "ON" : "OFF" });
  chrome.action.setBadgeBackgroundColor({
    color: isEnabled ? "#4f46e5" : "#475569"
  });
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.isEnabled) {
    updateBadge(Boolean(changes.isEnabled.newValue));
  }
});

async function fetchOpenDictionary(rawWord) {
  const clean = rawWord.toLowerCase().replace(/[^a-z-]/g, "").trim();
  if (!clean || clean.length < 3) return null;

  const candidates = [clean];
  if (clean.endsWith("s") && clean.length > 4) candidates.push(clean.slice(0, -1));
  if (clean.endsWith("es") && clean.length > 5) candidates.push(clean.slice(0, -2));
  if (clean.endsWith("ed") && clean.length > 5) candidates.push(clean.slice(0, -2), clean.slice(0, -1));
  if (clean.endsWith("ing") && clean.length > 6) candidates.push(clean.slice(0, -3), clean.slice(0, -3) + "e");
  if (clean.includes("-")) candidates.push(clean.replace(/-/g, ""));

  for (const candidate of candidates) {
    try {
      const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(candidate)}`);
      if (!res.ok) continue;
      const data = await res.json();
      if (!Array.isArray(data) || !data[0]) continue;

      const entry = data[0];
      const phonetic =
        entry.phonetic ||
        (entry.phonetics || []).find((p) => p.text)?.text ||
        "";
      const audio =
        (entry.phonetics || []).find((p) => p.audio)?.audio || "";

      const meanings = entry.meanings || [];
      if (meanings.length === 0) continue;

      const firstMeaning = meanings[0];
      const firstDef = firstMeaning.definitions?.[0] || {};
      let secondaryDef = "";
      let secondaryPos = "";

      if (firstMeaning.definitions?.[1]?.definition) {
        secondaryPos = firstMeaning.partOfSpeech || "";
        secondaryDef = firstMeaning.definitions[1].definition;
      } else if (meanings[1]?.definitions?.[0]?.definition) {
        secondaryPos = meanings[1].partOfSpeech || "";
        secondaryDef = meanings[1].definitions[0].definition;
      }

      const displayWord = rawWord.charAt(0).toUpperCase() + rawWord.slice(1).toLowerCase();
      return {
        term: displayWord,
        phonetic,
        audio,
        partOfSpeech: firstMeaning.partOfSpeech || "",
        category: clean.length >= 10 ? "Expert" : "Heavy",
        source: "Open Dictionary",
        autoSaved: true,
        meaning: firstDef.definition || "",
        secondaryPos,
        secondaryMeaning: secondaryDef,
        example: firstDef.example || ""
      };
    } catch {
      // Try next candidate
    }
  }
  return null;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "TOGGLE_ENABLED") {
    const nextState = Boolean(message.enabled);
    chrome.storage.local.set({ isEnabled: nextState }).then(() => {
      updateBadge(nextState);
      chrome.tabs.query({ url: "*://*.youtube.com/*" }, (tabs) => {
        for (const tab of tabs) {
          if (tab.id) {
            chrome.tabs.sendMessage(tab.id, {
              type: "STATE_CHANGED",
              isEnabled: nextState
            }).catch(() => {});
          }
        }
      });
      sendResponse({ ok: true, isEnabled: nextState });
    });
    return true;
  }

  if (message?.type === "LOOKUP_WORD") {
    const rawWord = (message.word || "").trim();
    const key = rawWord.toLowerCase();
    (async () => {
      const builtIn = await getBuiltInDict();
      const { customDictionary = {}, autoSaveLookups = true } =
        await chrome.storage.local.get(["customDictionary", "autoSaveLookups"]);

      if (customDictionary[key]) {
        sendResponse({ ok: true, entry: customDictionary[key] });
        return;
      }
      if (builtIn[key]) {
        sendResponse({ ok: true, entry: builtIn[key] });
        return;
      }

      const openEntry = await fetchOpenDictionary(rawWord);
      if (openEntry) {
        if (autoSaveLookups) {
          customDictionary[key] = openEntry;
          await chrome.storage.local.set({ customDictionary });
        }
        sendResponse({ ok: true, entry: openEntry });
      } else {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  if (message?.type === "SAVE_CUSTOM_TERM") {
    const { term, meaning, category = "Heavy", example = "" } = message.payload || {};
    if (!term || !meaning) {
      sendResponse({ ok: false, error: "Term and meaning are required." });
      return false;
    }
    const normalized = term.trim().toLowerCase();
    chrome.storage.local.get("customDictionary").then(({ customDictionary = {} }) => {
      customDictionary[normalized] = {
        term: term.trim(),
        category: category.trim() || "Heavy",
        source: "Saved",
        meaning: meaning.trim(),
        example: example.trim()
      };
      return chrome.storage.local.set({ customDictionary });
    }).then(() => {
      sendResponse({ ok: true });
    });
    return true;
  }

  if (message?.type === "RECORD_DETECTED_TERM") {
    const entry = message.payload;
    if (!entry || !entry.term) {
      sendResponse({ ok: false });
      return false;
    }
    chrome.storage.local.get("detectedHistory").then(({ detectedHistory = [] }) => {
      const filtered = detectedHistory.filter(
        (item) => item.term.toLowerCase() !== entry.term.toLowerCase()
      );
      filtered.unshift({
        ...entry,
        detectedAt: Date.now()
      });
      const trimmed = filtered.slice(0, 100);
      return chrome.storage.local.set({ detectedHistory: trimmed });
    }).then(() => {
      sendResponse({ ok: true });
    });
    return true;
  }
});
