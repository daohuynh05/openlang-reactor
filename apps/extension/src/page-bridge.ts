// Runs in YouTube MAIN world at document_start.
// Directly captures the live `/api/timedtext?` XHR/fetch response from YouTube's own player!

export interface CaptionTrackInfo {
  baseUrl: string;
  languageCode: string;
  name: string;
  kind?: string;
}

export interface VideoCaptionsPayload {
  videoId: string;
  title: string;
  tracks: CaptionTrackInfo[];
  pot?: string;
}

interface PlayerResponseLike {
  videoDetails?: { videoId?: string; title?: string };
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: Array<{
        baseUrl?: string;
        languageCode?: string;
        name?: { simpleText?: string; runs?: Array<{ text?: string }> };
        kind?: string;
      }>;
    };
  };
}

declare global {
  interface Window {
    ytInitialPlayerResponse?: PlayerResponseLike;
  }
}

const potByVideo = new Map<string, string>();
const liveTimedtextUrlByVideo = new Map<string, string>();

console.log('[OpenLang][Bridge] Loaded in MAIN world on', window.location.href);

function parseTimedtextPayload(rawText: string): unknown | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  // Fallback if YouTube returned XML (<timedtext> or <transcript>)
  if (trimmed.startsWith('<')) {
    try {
      const doc = new DOMParser().parseFromString(trimmed, 'text/xml');
      const events: Array<{ tStartMs: number; dDurationMs: number; segs: Array<{ utf8: string }> }> = [];
      const pNodes = Array.from(doc.querySelectorAll('p'));
      if (pNodes.length > 0) {
        for (const p of pNodes) {
          const t = Number(p.getAttribute('t') || '0');
          const d = Number(p.getAttribute('d') || '2500');
          const text = (p.textContent || '').replace(/\s+/g, ' ').trim();
          if (text) events.push({ tStartMs: t, dDurationMs: d, segs: [{ utf8: text }] });
        }
        return { events };
      }
      const textNodes = Array.from(doc.querySelectorAll('text'));
      for (const n of textNodes) {
        const start = Math.round(Number(n.getAttribute('start') || '0') * 1000);
        const dur = Math.round(Number(n.getAttribute('dur') || '2.5') * 1000);
        const text = (n.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) events.push({ tStartMs: start, dDurationMs: dur, segs: [{ utf8: text }] });
      }
      return { events };
    } catch {
      return null;
    }
  }
  return null;
}

function recordAndBroadcastLiveTimedtext(rawUrl: string, responseText?: string) {
  if (!rawUrl || !rawUrl.includes('/timedtext?')) return;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    const v = parsed.searchParams.get('v') || new URLSearchParams(window.location.search).get('v') || '';
    const pot = parsed.searchParams.get('pot') || '';
    const lang = parsed.searchParams.get('lang') || '';
    const tlang = parsed.searchParams.get('tlang') || '';

    if (v && !tlang) {
      liveTimedtextUrlByVideo.set(v, parsed.toString());
    }
    if (v && pot) {
      potByVideo.set(v, pot);
    }

    if (responseText && v) {
      const data = parseTimedtextPayload(responseText);
      const eventsCount = (data as { events?: unknown[] } | null)?.events?.length ?? 0;
      console.log('[OpenLang][Bridge] Captured LIVE /timedtext response:', {
        videoId: v,
        lang,
        tlang: tlang || 'primary',
        eventsCount,
      });
      if (data && eventsCount > 0) {
        window.postMessage(
          {
            source: 'OPENLANG_PAGE_BRIDGE',
            type: 'LIVE_SUBTITLES_CAPTURED',
            payload: {
              videoId: v,
              lang,
              tlang,
              liveUrl: parsed.toString(),
              data,
            },
          },
          '*'
        );
      }
    }
  } catch {
    // ignore
  }
}

// 1. Intercept XMLHttpRequest.prototype.open to capture YouTube's live /api/timedtext response directly
const origXhrOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (
  method: string,
  url: string | URL,
  async?: boolean,
  username?: string | null,
  password?: string | null
) {
  try {
    const urlStr = typeof url === 'string' ? url : url.toString();
    if (urlStr.includes('/timedtext?')) {
      recordAndBroadcastLiveTimedtext(urlStr);
      this.addEventListener('load', () => {
        try {
          if (typeof this.responseText === 'string' && this.responseText.length > 0) {
            recordAndBroadcastLiveTimedtext(urlStr, this.responseText);
          }
        } catch {
          // ignore non-text responseType
        }
      });
    }
  } catch {
    // ignore
  }
  return origXhrOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
};

// 2. Intercept window.fetch for /youtubei/v1/player and /api/timedtext
const origFetch = window.fetch.bind(window);
window.fetch = async (...args) => {
  const url = typeof args[0] === 'string' ? args[0] : (args[0] as Request)?.url || '';
  const response = await origFetch(...args);

  try {
    if (url.includes('/timedtext?')) {
      response
        .clone()
        .text()
        .then((text) => recordAndBroadcastLiveTimedtext(url, text))
        .catch(() => {});
    } else if (url.includes('/youtubei/v1/player')) {
      response
        .clone()
        .json()
        .then((json: PlayerResponseLike) => {
          const extracted = extractTracks(json);
          if (extracted) broadcastCaptions(extracted);
        })
        .catch(() => {});
    }
  } catch {
    // ignore
  }
  return response;
};

function extractTracks(playerResponse?: PlayerResponseLike): VideoCaptionsPayload | null {
  if (!playerResponse) return null;
  const videoId = playerResponse.videoDetails?.videoId || '';
  if (!videoId) return null;

  const title = playerResponse.videoDetails?.title || document.title.replace(/ - YouTube$/, '');
  const rawTracks = playerResponse.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];

  const tracks: CaptionTrackInfo[] = rawTracks
    .filter((t) => Boolean(t.baseUrl && t.languageCode))
    .map((t) => ({
      baseUrl: t.baseUrl!,
      languageCode: t.languageCode!,
      name: t.name?.simpleText || t.name?.runs?.map((r) => r.text).join('') || t.languageCode!,
      kind: t.kind,
    }));

  return {
    videoId,
    title,
    tracks,
    pot: potByVideo.get(videoId),
  };
}

function broadcastCaptions(payload: VideoCaptionsPayload | null) {
  if (!payload) return;
  console.log('[OpenLang][Bridge] Broadcasting VIDEO_CAPTIONS:', {
    videoId: payload.videoId,
    tracksCount: payload.tracks.length,
    tracks: payload.tracks.map((t) => `${t.languageCode}(${t.kind || 'manual'})`),
  });
  window.postMessage(
    { source: 'OPENLANG_PAGE_BRIDGE', type: 'VIDEO_CAPTIONS', payload },
    '*'
  );
}

function getLivePlayerResponse(): PlayerResponseLike | undefined {
  const player = document.getElementById('movie_player') as
    | (HTMLElement & { getPlayerResponse?: () => PlayerResponseLike })
    | null;
  if (player && typeof player.getPlayerResponse === 'function') {
    try {
      return player.getPlayerResponse();
    } catch {
      // ignore
    }
  }
  return window.ytInitialPlayerResponse;
}

function checkAndBroadcastCaptions() {
  const urlVideoId = new URLSearchParams(window.location.search).get('v') || '';
  if (!urlVideoId) return;

  const live = extractTracks(getLivePlayerResponse());
  if (live && live.videoId === urlVideoId) {
    broadcastCaptions(live);
  }
}

// Fetch translated track by cloning YouTube's FULL live timedtext URL (preserving all params)
async function handleFetchSubtitles(reqId: string, baseUrl: string, videoId: string, tlang?: string) {
  try {
    const sourceUrl = liveTimedtextUrlByVideo.get(videoId) || baseUrl;
    const url = new URL(sourceUrl, window.location.origin);
    url.searchParams.set('fmt', 'json3');
    if (tlang) {
      url.searchParams.set('tlang', tlang);
    }
    const pot = potByVideo.get(videoId);
    if (pot && !url.searchParams.get('pot')) {
      url.searchParams.set('pot', pot);
      url.searchParams.set('potc', '1');
    }

    const res = await origFetch(url.toString(), { credentials: 'include' });
    const text = await res.text();
    const parsed = parseTimedtextPayload(text);
    console.log('[OpenLang][Bridge] FETCH_SUBTITLES result:', {
      videoId,
      tlang: tlang || 'primary',
      usedLiveUrl: liveTimedtextUrlByVideo.has(videoId),
      status: res.status,
      length: text.length,
      ok: Boolean(parsed),
    });

    window.postMessage(
      {
        source: 'OPENLANG_PAGE_BRIDGE',
        type: 'SUBTITLES_RESULT',
        reqId,
        ok: Boolean(parsed),
        data: parsed,
      },
      '*'
    );
  } catch (err) {
    window.postMessage(
      {
        source: 'OPENLANG_PAGE_BRIDGE',
        type: 'SUBTITLES_RESULT',
        reqId,
        ok: false,
        reason: err instanceof Error ? err.message : String(err),
      },
      '*'
    );
  }
}

window.addEventListener('yt-navigate-finish', () => {
  setTimeout(checkAndBroadcastCaptions, 350);
  setTimeout(checkAndBroadcastCaptions, 1200);
});

window.addEventListener('message', (event) => {
  if (event.source !== window || event.data?.source !== 'OPENLANG_CONTENT') return;

  if (event.data.type === 'REQUEST_CAPTIONS') {
    checkAndBroadcastCaptions();
  } else if (event.data.type === 'FETCH_SUBTITLES') {
    const { reqId, baseUrl, videoId, tlang } = event.data.payload as {
      reqId: string;
      baseUrl: string;
      videoId: string;
      tlang?: string;
    };
    handleFetchSubtitles(reqId, baseUrl, videoId, tlang);
  } else if (event.data.type === 'TRIGGER_YT_CC') {
    const player = document.getElementById('movie_player');
    if (player?.classList.contains('ad-showing') || player?.classList.contains('ad-interrupting')) {
      return;
    }
    const ccBtn = document.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
    if (ccBtn && ccBtn.style.display !== 'none') {
      const isPressed = ccBtn.getAttribute('aria-pressed') === 'true';
      ccBtn.click();
      if (isPressed) {
        setTimeout(() => ccBtn.click(), 350);
      }
    }
  }
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(checkAndBroadcastCaptions, 300);
  });
} else {
  setTimeout(checkAndBroadcastCaptions, 300);
}
