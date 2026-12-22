// AI ASSIT - Main World Page Bridge for YouTube Transcripts & Captions
// Runs in the page's MAIN world so it can access ytInitialData, ytcfg, movie_player, and intercept timedtext.

(() => {
  if (window.__AI_ASSIT_BRIDGE_LOADED__) return;
  window.__AI_ASSIT_BRIDGE_LOADED__ = true;

  function postToExtension(type, payload) {
    window.postMessage({ source: "AI_ASSIT_BRIDGE", type, payload }, "*");
  }

  // 1. Intercept fetch() for /api/timedtext
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const response = await origFetch.apply(this, args);
    try {
      const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
      if (url.includes("/api/timedtext")) {
        const clone = response.clone();
        clone.text().then((text) => {
          if (text && text.trim().length > 0) {
            postToExtension("TIMEDTEXT_RAW", { url, text });
          }
        }).catch(() => {});
      }
    } catch {}
    return response;
  };

  // 2. Intercept XMLHttpRequest for /api/timedtext
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__aiAssitUrl = typeof url === "string" ? url : "";
    return origOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    if (this.__aiAssitUrl && this.__aiAssitUrl.includes("/api/timedtext")) {
      this.addEventListener("load", function () {
        try {
          if (this.responseText && this.responseText.trim().length > 0) {
            postToExtension("TIMEDTEXT_RAW", {
              url: this.__aiAssitUrl,
              text: this.responseText
            });
          }
        } catch {}
      });
    }
    return origSend.apply(this, args);
  };

  // 3. Helper: Find getTranscriptEndpoint.params recursively in ytInitialData
  function findTranscriptParams(obj, depth = 0) {
    if (!obj || typeof obj !== "object" || depth > 18) return null;
    if (obj.getTranscriptEndpoint && obj.getTranscriptEndpoint.params) {
      return obj.getTranscriptEndpoint.params;
    }
    if (Array.isArray(obj)) {
      for (const item of obj) {
        const found = findTranscriptParams(item, depth + 1);
        if (found) return found;
      }
    } else {
      for (const key of Object.keys(obj)) {
        const found = findTranscriptParams(obj[key], depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  // 4. Fetch transcript via YouTube's internal get_transcript API (works even with CC off)
  async function fetchInternalTranscript(videoId) {
    try {
      const apiKey = window.ytcfg?.get?.("INNERTUBE_API_KEY");
      const context = window.ytcfg?.get?.("INNERTUBE_CONTEXT");
      const params = findTranscriptParams(window.ytInitialData);

      if (apiKey && context && params) {
        const res = await origFetch(
          `https://www.youtube.com/youtubei/v1/get_transcript?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ context, params })
          }
        );
        if (res.ok) {
          const data = await res.json();
          const segments = extractSegmentsFromGetTranscript(data);
          if (segments.length > 0) {
            postToExtension("TRANSCRIPT_SEGMENTS", { videoId, segments, method: "get_transcript" });
            return true;
          }
        }
      }
    } catch (err) {
      // Fallback below
    }

    // Fallback: Try movie_player captionTracks with proper JSON object access
    try {
      const player = document.getElementById("movie_player");
      const playerResp =
        (player && typeof player.getPlayerResponse === "function" && player.getPlayerResponse()) ||
        window.ytInitialPlayerResponse;

      const tracks = playerResp?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (Array.isArray(tracks) && tracks.length > 0) {
        const preferred =
          tracks.find((t) => t.languageCode === "en" && t.kind !== "asr") ||
          tracks.find((t) => t.languageCode?.startsWith("en")) ||
          tracks[0];

        if (preferred?.baseUrl) {
          const capUrl = preferred.baseUrl.includes("fmt=")
            ? preferred.baseUrl
            : `${preferred.baseUrl}&fmt=json3`;
          const capRes = await origFetch(capUrl);
          const capText = await capRes.text();
          if (capText && capText.trim().length > 0) {
            postToExtension("TIMEDTEXT_RAW", { url: capUrl, text: capText, videoId });
            return true;
          }
        }
      }
    } catch {}

    postToExtension("TRANSCRIPT_UNAVAILABLE", { videoId });
    return false;
  }

  function extractSegmentsFromGetTranscript(data) {
    const segments = [];
    function walk(node, depth = 0) {
      if (!node || typeof node !== "object" || depth > 20) return;
      if (node.transcriptSegmentRenderer) {
        const seg = node.transcriptSegmentRenderer;
        const startMs = Number(seg.startMs || 0);
        const endMs = Number(seg.endMs || startMs + 3000);
        const runs = seg.snippet?.runs || [];
        const text = runs.map((r) => r.text || "").join("").replace(/\s+/g, " ").trim();
        if (text) {
          segments.push({
            startSec: startMs / 1000,
            endSec: endMs / 1000,
            text
          });
        }
        return;
      }
      if (Array.isArray(node)) {
        for (const item of node) walk(item, depth + 1);
      } else {
        for (const k of Object.keys(node)) walk(node[k], depth + 1);
      }
    }
    walk(data);
    return segments;
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data?.source !== "AI_ASSIT_CONTENT") return;
    if (event.data.type === "REQUEST_TRANSCRIPT") {
      const videoId = event.data.payload?.videoId;
      if (videoId) {
        setTimeout(() => fetchInternalTranscript(videoId), 600);
      }
    }
  });
})();
