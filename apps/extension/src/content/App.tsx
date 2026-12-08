import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  DEFAULT_SETTINGS,
  getItemCompositeKey,
  normalizePhraseKey,
  parseAiPrompts,
  speakText,
  tokenizeText,
  type ColorTag,
  type CustomAiPrompt,
  type DictLookupResult,
  type ExplainMode,
  type LanguageCode,
  type SavedItem,
  type SubtitleCue,
  type UserSettings,
  type WordStage,
} from '@openlang/shared';
import type { CaptionTrackInfo, VideoCaptionsPayload } from '../page-bridge.js';
import { SHADOW_STYLES } from './styles.js';

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: Array<{ utf8?: string; tOffsetMs?: number }>;
}

interface Json3Response {
  events?: Json3Event[];
}

const ABBREV_END_REGEX = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e)\.$/i;
const SENTENCE_END_REGEX = /[.!?。！？]["'”’)\]]*$/;

function cleanCaptionNoise(raw: string): string {
  return raw
    .replace(/\n+/g, ' ')
    .replace(/>>+\s*/g, '')
    .replace(/\[[^\]]{1,30}\]/g, '')
    .replace(/\((?:music|laughter|applause|cheering|sighs?|groans?|inaudible)\)/gi, '')
    .replace(/[♪♫♬]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseJson3(data: Json3Response): Array<{ startSec: number; endSec: number; text: string }> {
  // Flatten into word-level timeline using `tStartMs + tOffsetMs` (same technique as Language Reactor)
  // so we can split cleanly right at `.` `?` `!` even when punctuation sits in the middle of a YouTube cue!
  interface TimedUnit {
    startSec: number;
    endSec: number;
    text: string;
  }

  const units: TimedUnit[] = [];
  for (const ev of data.events ?? []) {
    if (!ev.segs || ev.tStartMs === undefined) continue;
    const evStartSec = ev.tStartMs / 1000;
    const evEndSec = evStartSec + Math.max(0.4, (ev.dDurationMs ?? 2500) / 1000);

    const hasWordOffsets = ev.segs.some((s) => typeof s.tOffsetMs === 'number' && s.tOffsetMs > 0);
    if (hasWordOffsets) {
      for (let i = 0; i < ev.segs.length; i++) {
        const seg = ev.segs[i];
        const cleaned = cleanCaptionNoise(seg.utf8 ?? '');
        if (!cleaned) continue;
        const startSec = (ev.tStartMs + (seg.tOffsetMs ?? 0)) / 1000;
        const nextSeg = ev.segs[i + 1];
        const endSec =
          nextSeg && typeof nextSeg.tOffsetMs === 'number'
            ? Math.max(startSec + 0.08, (ev.tStartMs + nextSeg.tOffsetMs) / 1000)
            : Math.max(startSec + 0.15, evEndSec);
        units.push({ startSec, endSec, text: cleaned });
      }
    } else {
      const fullText = cleanCaptionNoise(ev.segs.map((s) => s.utf8 ?? '').join(''));
      if (!fullText) continue;
      // If a manual cue contains multiple sentences separated by . ! ?, split proportionally by char position
      const parts = fullText.split(/(?<=[.!?。！？])\s+(?=[A-Z\u4e00-\u9fff"“'])/);
      if (parts.length <= 1) {
        units.push({ startSec: evStartSec, endSec: evEndSec, text: fullText });
      } else {
        const totalChars = Math.max(1, fullText.length);
        let cursor = evStartSec;
        for (const part of parts) {
          const p = part.trim();
          if (!p) continue;
          const dur = ((p.length / totalChars) * (evEndSec - evStartSec));
          units.push({ startSec: cursor, endSec: cursor + Math.max(0.25, dur), text: p });
          cursor += dur;
        }
      }
    }
  }

  if (units.length === 0) return [];
  units.sort((a, b) => a.startSec - b.startSec);

  // Re-group timed units into clean, complete sentences
  const sentences: TimedUnit[] = [];
  for (const unit of units) {
    const prev = sentences[sentences.length - 1];
    if (!prev) {
      sentences.push({ ...unit });
      continue;
    }

    const gap = unit.startSec - prev.endSec;
    const prevEndsSentence =
      SENTENCE_END_REGEX.test(prev.text) && !ABBREV_END_REGEX.test(prev.text);
    const combinedLen = prev.text.length + 1 + unit.text.length;
    const combinedDur = unit.endSec - prev.startSec;

    const shouldBreak =
      prevEndsSentence ||
      gap >= 0.75 ||
      (combinedLen > 105 && prev.text.length >= 25) ||
      (combinedDur > 7.5 && prev.text.length >= 25);

    if (shouldBreak) {
      sentences.push({ ...unit });
    } else {
      const needsSpace = !/[\u4e00-\u9fff]$/.test(prev.text) && !/^[\u4e00-\u9fff]/.test(unit.text);
      prev.text = needsSpace ? `${prev.text} ${unit.text}` : `${prev.text}${unit.text}`;
      prev.endSec = Math.max(prev.endSec, unit.endSec);
    }
  }

  // Clamp overlaps cleanly
  for (let i = 0; i < sentences.length - 1; i++) {
    if (sentences[i].endSec > sentences[i + 1].startSec) {
      sentences[i].endSec = Math.max(sentences[i].startSec + 0.2, sentences[i + 1].startSec);
    }
  }

  return sentences;
}

function findActiveCueIndex(cues: SubtitleCue[], timeSec: number): number {
  // Binary search for the LAST cue whose startSec <= timeSec
  let lo = 0;
  let hi = cues.length - 1;
  let candidate = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].startSec <= timeSec) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (candidate >= 0 && timeSec <= cues[candidate].endSec + 0.05) {
    return candidate;
  }
  return -1;
}

function pickPrimaryTrack(tracks: CaptionTrackInfo[], studyLang: LanguageCode): CaptionTrackInfo | null {
  if (tracks.length === 0) return null;
  const prefixes = studyLang === 'zh' ? ['zh', 'zh-Hans', 'zh-CN', 'zh-Hant', 'zh-TW'] : ['en', 'en-US', 'en-GB'];
  const manual = tracks.find(
    (t) => t.kind !== 'asr' && prefixes.some((p) => t.languageCode.toLowerCase().startsWith(p.toLowerCase()))
  );
  if (manual) return manual;
  const anyMatch = tracks.find((t) =>
    prefixes.some((p) => t.languageCode.toLowerCase().startsWith(p.toLowerCase()))
  );
  return anyMatch || tracks[0];
}

function captureVideoScreenshot(video: HTMLVideoElement | null): string {
  if (!video || video.videoWidth === 0 || video.videoHeight === 0) return '';
  try {
    const targetW = 480;
    const targetH = Math.round((video.videoHeight / video.videoWidth) * targetW);
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(video, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', 0.7);
  } catch {
    return '';
  }
}

function sendRuntimeMessage<T>(message: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (res) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(res as T);
    });
  });
}

function fetchSubtitlesViaBridge(baseUrl: string, videoId: string, tlang?: string): Promise<Json3Response | null> {
  return new Promise((resolve) => {
    const reqId = `olr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const timeout = window.setTimeout(() => {
      window.removeEventListener('message', onResult);
      resolve(null);
    }, 8000);

    const onResult = (event: MessageEvent) => {
      if (
        event.source === window &&
        event.data?.source === 'OPENLANG_PAGE_BRIDGE' &&
        event.data?.type === 'SUBTITLES_RESULT' &&
        event.data?.reqId === reqId
      ) {
        window.clearTimeout(timeout);
        window.removeEventListener('message', onResult);
        resolve(event.data.ok ? (event.data.data as Json3Response) : null);
      }
    };

    window.addEventListener('message', onResult);
    window.postMessage(
      {
        source: 'OPENLANG_CONTENT',
        type: 'FETCH_SUBTITLES',
        payload: { reqId, baseUrl, videoId, tlang },
      },
      '*'
    );
  });
}

function getRankVisual(rank?: number | null): { pct: number; color: string; label: string } {
  if (!rank) return { pct: 0, color: '#64748b', label: '—' };
  // Log scale: rank 1 -> 15%, rank 1000 -> 55%, rank 5000 -> 80%, rank 20000 -> 100%
  const pct = Math.min(100, Math.max(12, Math.round((Math.log10(rank + 5) / 4.5) * 100)));
  const color = rank <= 1000 ? '#22c55e' : rank <= 3000 ? '#f59e0b' : '#a855f7';
  return { pct, color, label: String(rank) };
}

function buildOfflineStudyFallback(
  mode: ExplainMode,
  word: string,
  lemma: string,
  lookup: DictLookupResult | null,
  cue: SubtitleCue,
  hasAiAccess: boolean
): string {
  const meaning = lookup?.translation || word;
  const defs = lookup?.definitions ?? [];
  const loginHint = hasAiAccess ? '' : '\n\nĐăng nhập trong Popup để AI phân tích chi tiết.';
  if (mode === 'explain') {
    const pos = defs[0]?.partOfSpeech ? `(${defs[0].partOfSpeech}) ` : '';
    const extra = defs[0]?.definition ? `\nĐịnh nghĩa gốc: ${defs[0].definition}` : '';
    return `▸ ${word} (${meaning}) ${pos}trong câu: "${cue.text}".${extra}${loginHint}`;
  }
  if (mode === 'examples') {
    const exList = defs.map((d) => d.example).filter(Boolean) as string[];
    if (exList.length > 0) {
      return exList.map((e, i) => `${i + 1}. ${e}`).join('\n\n');
    }
    return `• Trong video này: "${cue.text}"\n${cue.translation ? `→ ${cue.translation}` : ''}${loginHint}`;
  }
  // grammar
  const posList = Array.from(new Set(defs.map((d) => d.partOfSpeech).filter(Boolean)));
  const formNote =
    lemma && lemma !== word.toLowerCase()
      ? `• Dạng biến thể của từ gốc "${lemma}" (số nhiều / chia thì / dạng -ing/-ed).`
      : `• Từ đang ở dạng nguyên mẫu ("${word}").`;
  return `${formNote}\n• Từ loại phổ biến: ${posList.length > 0 ? posList.join(', ') : 'đang cập nhật'}.${loginHint}`;
}

const COLOR_OPTIONS: Array<{ key: ColorTag; hex: string; label: string }> = [
  { key: 'none', hex: '#475569', label: 'None' },
  { key: 'green', hex: '#22c55e', label: 'Green' },
  { key: 'yellow', hex: '#eab308', label: 'Yellow' },
  { key: 'red', hex: '#ef4444', label: 'Red' },
  { key: 'blue', hex: '#3b82f6', label: 'Blue' },
];

export const YouTubeReactorApp: React.FC = () => {
  const [enabled, setEnabled] = useState(true);
  const [isWatchPage, setIsWatchPage] = useState(() => window.location.pathname.startsWith('/watch'));
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [userEmail, setUserEmail] = useState<string>('');
  const [savedItems, setSavedItems] = useState<SavedItem[]>([]);
  const [videoInfo, setVideoInfo] = useState<VideoCaptionsPayload | null>(null);
  const [liveSubPayload, setLiveSubPayload] = useState<{
    videoId: string;
    lang: string;
    liveUrl: string;
    data: Json3Response;
  } | null>(null);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [subStatus, setSubStatus] = useState<'loading' | 'need_cc' | 'no_tracks' | 'ready'>('loading');
  const [activeCueIdx, setActiveCueIdx] = useState<number>(-1);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState<string>('');

  // Portal container: subtitles + Dictionary popup injected inside #movie_player
  const [playerPortalEl, setPlayerPortalEl] = useState<HTMLElement | null>(null);

  // Dictionary panel state (popup above subtitle)
  const [selectedWord, setSelectedWord] = useState<{
    word: string;
    lemma: string;
    isPhrase?: boolean;
    cue: SubtitleCue;
  } | null>(null);
  const [lookupResult, setLookupResult] = useState<DictLookupResult | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [activePromptIdx, setActivePromptIdx] = useState<number>(0);
  const [aiCache, setAiCache] = useState<Record<string, string>>({});
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string>('');

  // Hydrate persistent 0ms AI cache from chrome.storage.local on mount
  useEffect(() => {
    chrome.storage.local.get('olr_ai_cache_v2', (res) => {
      const saved = res?.olr_ai_cache_v2 as Record<string, string> | undefined;
      if (saved && typeof saved === 'object') {
        setAiCache((prev) => ({ ...saved, ...prev }));
      }
    });
  }, []);

  const customPrompts = useMemo(() => parseAiPrompts(settings.aiPrompts), [settings.aiPrompts]);
  const [wordRanks, setWordRanks] = useState<Record<string, number>>({});
  const [subOffsetSec, setSubOffsetSec] = useState<number>(0);
  const [loopCue, setLoopCue] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [transcriptSearch, setTranscriptSearch] = useState<string>('');

  const lastAutoPausedCueRef = useRef<number>(-1);
  const activeCueIdxRef = useRef<number>(-1);
  const activeCueElRef = useRef<HTMLDivElement | null>(null);
  const autoTriggeredCcRef = useRef<string>('');
  const requestedRankLemmasRef = useRef<Set<string>>(new Set());
  const requestedTransIdsRef = useRef<Set<number>>(new Set());
  const activeVideoIdRef = useRef<string>('');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2200);
  }, []);

  // Inject native-style ON/OFF toggle button directly into YouTube's player control bar (.ytp-right-controls)
  useEffect(() => {
    const BTN_ID = 'openlang-yt-bar-toggle';
    if (!isWatchPage) {
      document.getElementById(BTN_ID)?.remove();
      return;
    }

    const syncButton = () => {
      const rightControls = document.querySelector<HTMLElement>('.ytp-right-controls');
      if (!rightControls) return;

      let btn = document.getElementById(BTN_ID) as HTMLButtonElement | null;
      if (!btn) {
        btn = document.createElement('button');
        btn.id = BTN_ID;
        btn.className = 'ytp-button';
        btn.style.cssText =
          'display:inline-flex;align-items:center;justify-content:center;width:auto;padding:0 8px;vertical-align:top;cursor:pointer;';
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          setEnabled((prev) => {
            const next = !prev;
            sendRuntimeMessage({ type: 'SET_ENABLED', enabled: next }).catch((err) => {
              console.error('[OpenLang][Toggle] SET_ENABLED failed:', err);
            });
            showToast(next ? 'OpenLang Reactor: ĐÃ BẬT' : 'OpenLang Reactor: ĐÃ TẮT');
            return next;
          });
        });
        rightControls.prepend(btn);
      }

      btn.title = enabled ? 'Tắt OpenLang Reactor' : 'Bật OpenLang Reactor';
      btn.setAttribute('aria-pressed', String(enabled));
      btn.innerHTML = `<span style="display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;font-size:11px;font-weight:700;line-height:1;letter-spacing:0.02em;border:1px solid ${
        enabled ? 'rgba(167,139,250,0.85)' : 'rgba(255,255,255,0.28)'
      };background:${enabled ? 'rgba(124,58,237,0.88)' : 'rgba(30,41,59,0.72)'};color:${
        enabled ? '#ffffff' : '#94a3b8'
      };transition:all 0.15s ease;">OL ${enabled ? 'ON' : 'OFF'}</span>`;
    };

    syncButton();
    const timer = window.setInterval(syncButton, 1200);
    return () => {
      window.clearInterval(timer);
    };
  }, [isWatchPage, enabled, showToast]);

  // Inject Shadow DOM subtitle container directly inside YouTube's #movie_player
  useEffect(() => {
    if (!enabled || !isWatchPage) {
      setPlayerPortalEl(null);
      return;
    }

    const ensurePlayerHost = () => {
      const player =
        document.getElementById('movie_player') ||
        document.querySelector<HTMLElement>('.html5-video-player');
      if (!player) return;

      let host = player.querySelector<HTMLElement>('#openlang-player-subs-host');
      if (!host) {
        host = document.createElement('div');
        host.id = 'openlang-player-subs-host';
        host.style.position = 'absolute';
        host.style.inset = '0';
        host.style.pointerEvents = 'none';
        host.style.zIndex = '60';
        player.appendChild(host);

        const shadow = host.attachShadow({ mode: 'open' });
        const styleEl = document.createElement('style');
        styleEl.textContent = SHADOW_STYLES;
        shadow.appendChild(styleEl);

        const mountNode = document.createElement('div');
        shadow.appendChild(mountNode);
        setPlayerPortalEl(mountNode);
      } else if (host.shadowRoot) {
        const mountNode = host.shadowRoot.querySelector('div');
        if (mountNode) setPlayerPortalEl(mountNode);
      }
    };

    ensurePlayerHost();
    const timer = window.setInterval(ensurePlayerHost, 1000);
    return () => window.clearInterval(timer);
  }, [enabled, isWatchPage]);

  // Push YouTube layout left by 360px when Transcript Sidebar is open (works in BOTH Normal & Theater Mode!)
  useEffect(() => {
    const STYLE_ID = 'openlang-sidebar-layout-shift';
    const shouldShift = enabled && isWatchPage && sidebarOpen && cues.length > 0;
    let styleEl = document.getElementById(STYLE_ID);

    if (shouldShift && !styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ID;
      styleEl.textContent = `
        ytd-app,
        #masthead-container,
        #page-manager,
        ytd-watch-flexy,
        #full-bleed-container {
          max-width: calc(100vw - 360px) !important;
        }
      `;
      document.head.appendChild(styleEl);
      window.dispatchEvent(new Event('resize'));
    } else if (!shouldShift && styleEl) {
      styleEl.remove();
      window.dispatchEvent(new Event('resize'));
    }

    return () => {
      const el = document.getElementById(STYLE_ID);
      if (el) {
        el.remove();
        window.dispatchEvent(new Event('resize'));
      }
    };
  }, [enabled, isWatchPage, sidebarOpen, cues.length]);

  // Hide YouTube's native subtitle text while OpenLang subtitles are active (no double captions!)
  useEffect(() => {
    const STYLE_ID = 'openlang-hide-yt-native-cc';
    const shouldHide = enabled && isWatchPage && cues.length > 0;
    let styleEl = document.getElementById(STYLE_ID);

    if (shouldHide && !styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ID;
      styleEl.textContent = `.ytp-caption-window-container { opacity: 0 !important; pointer-events: none !important; }`;
      document.head.appendChild(styleEl);
    } else if (!shouldHide && styleEl) {
      styleEl.remove();
    }

    return () => {
      const el = document.getElementById(STYLE_ID);
      if (el) el.remove();
    };
  }, [enabled, isWatchPage, cues.length]);

  // Track YouTube SPA navigation reactively
  useEffect(() => {
    let lastHref = window.location.href;
    const checkUrl = () => {
      const watch = window.location.pathname.startsWith('/watch');
      setIsWatchPage(watch);
      if (window.location.href !== lastHref) {
        lastHref = window.location.href;
        if (watch) {
          setCues([]);
          setSubStatus('loading');
          window.postMessage({ source: 'OPENLANG_CONTENT', type: 'REQUEST_CAPTIONS' }, '*');
        }
      }
    };

    const interval = window.setInterval(checkUrl, 500);
    window.addEventListener('yt-navigate-finish', checkUrl);
    window.addEventListener('popstate', checkUrl);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('yt-navigate-finish', checkUrl);
      window.removeEventListener('popstate', checkUrl);
    };
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const res = await sendRuntimeMessage<{
        ok: boolean;
        settings: UserSettings;
        items: SavedItem[];
        enabled: boolean;
        userEmail?: string;
      }>({ type: 'GET_STATE' });
      if (res?.ok) {
        setSettings(res.settings);
        setSavedItems(res.items);
        setEnabled(res.enabled);
        setUserEmail(res.userEmail || '');
      }
    } catch (err) {
      console.warn('[OpenLang][Content] GET_STATE failed:', err);
    }
  }, []);

  useEffect(() => {
    refreshState();
    const onStorageChange = () => {
      refreshState();
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    return () => chrome.storage.onChanged.removeListener(onStorageChange);
  }, [refreshState]);

  // Listen for captions & live intercepted subtitles from page-bridge.js
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.data?.source !== 'OPENLANG_PAGE_BRIDGE') return;
      if (event.data.type === 'VIDEO_CAPTIONS') {
        setVideoInfo(event.data.payload as VideoCaptionsPayload);
      } else if (event.data.type === 'LIVE_SUBTITLES_CAPTURED') {
        const payload = event.data.payload as {
          videoId: string;
          lang: string;
          tlang: string;
          liveUrl: string;
          data: Json3Response;
        };
        if (!payload.tlang) {
          setLiveSubPayload(payload);
        }
      }
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ source: 'OPENLANG_CONTENT', type: 'REQUEST_CAPTIONS' }, '*');
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const activeLang: LanguageCode = useMemo(() => {
    if (liveSubPayload?.lang?.toLowerCase().startsWith('zh')) return 'zh';
    if (liveSubPayload?.lang?.toLowerCase().startsWith('en')) return 'en';
    if (!videoInfo) return settings.studyLang;
    const track = pickPrimaryTrack(videoInfo.tracks, settings.studyLang);
    if (track?.languageCode.toLowerCase().startsWith('zh')) return 'zh';
    if (track?.languageCode.toLowerCase().startsWith('en')) return 'en';
    return settings.studyLang;
  }, [liveSubPayload, videoInfo, settings.studyLang]);

  // Process live captured subtitles immediately (exact 1-to-1 batch translation runs right after)
  useEffect(() => {
    if (!isWatchPage || !enabled) return;
    const currentVideoId = new URLSearchParams(window.location.search).get('v') || '';

    if (liveSubPayload && liveSubPayload.videoId === currentVideoId) {
      const pCues = parseJson3(liveSubPayload.data);
      const initialMerged: SubtitleCue[] = pCues.map((c, idx) => ({
        id: idx,
        startSec: c.startSec,
        endSec: c.endSec,
        text: c.text,
        translation: '',
      }));

      requestedTransIdsRef.current.clear();
      activeVideoIdRef.current = currentVideoId;
      setCues(initialMerged);
      setSubStatus(initialMerged.length > 0 ? 'ready' : 'need_cc');
      setActiveCueIdx(-1);
      activeCueIdxRef.current = -1;
      lastAutoPausedCueRef.current = -1;
      return;
    }

    if (videoInfo && videoInfo.videoId === currentVideoId) {
      if (videoInfo.tracks.length === 0) {
        setCues([]);
        setSubStatus('no_tracks');
        return;
      }
      setSubStatus('need_cc');
      // Auto-trigger YouTube CC cleanly (retries briefly if preroll ad was showing on load)
      let attempts = 0;
      const tryTrigger = () => {
        if (attempts >= 5) return;
        const player = document.getElementById('movie_player');
        if (player?.classList.contains('ad-showing') || player?.classList.contains('ad-interrupting')) {
          return;
        }
        attempts += 1;
        window.postMessage({ source: 'OPENLANG_CONTENT', type: 'TRIGGER_YT_CC' }, '*');
      };
      tryTrigger();
      const retryTimer = window.setInterval(tryTrigger, 1800);
      return () => window.clearInterval(retryTimer);
    }
  }, [isWatchPage, liveSubPayload, videoInfo, enabled]);

  // Exact 1-to-1 cue-aligned batch translation (active cue + next 19 cues pre-translated smoothly)
  // IMPORTANT: Never cancel in-flight batches when activeCueIdx advances; only ignore if videoId changed!
  useEffect(() => {
    if (!settings.showTranslation || cues.length === 0) return;
    const startIdx = Math.max(0, activeCueIdx);
    const windowCues = cues.slice(startIdx, startIdx + 12);
    const batch = windowCues
      .filter((c) => !c.translation && !requestedTransIdsRef.current.has(c.id))
      .map((c) => {
        requestedTransIdsRef.current.add(c.id);
        return { id: c.id, text: c.text };
      });

    if (batch.length === 0) return;

    const batchVideoId = activeVideoIdRef.current;
    sendRuntimeMessage<{ ok: boolean; translations?: Record<number, string>; error?: string }>({
      type: 'BATCH_TRANSLATE',
      payload: {
        items: batch,
        sourceLang: activeLang,
        targetLang: settings.nativeLang,
        videoTitle: videoInfo?.title || document.title.replace(/ - YouTube$/, ''),
      },
    })
      .then((res) => {
        if (activeVideoIdRef.current !== batchVideoId) return;
        if (!res?.ok || !res.translations) {
          console.error('[OpenLang][SubTranslate] BATCH_TRANSLATE failed:', res?.error);
          for (const b of batch) requestedTransIdsRef.current.delete(b.id);
          return;
        }
        const map = res.translations;
        for (const b of batch) {
          if (!map[b.id]) requestedTransIdsRef.current.delete(b.id);
        }
        setCues((prev) =>
          prev.map((c) => (map[c.id] && !c.translation ? { ...c, translation: map[c.id] } : c))
        );
      })
      .catch((err) => {
        console.error('[OpenLang][SubTranslate] Runtime error:', err);
        for (const b of batch) requestedTransIdsRef.current.delete(b.id);
      });
  }, [activeCueIdx, cues, activeLang, settings.showTranslation, settings.nativeLang, videoInfo?.title]);

  const savedWordMap = useMemo(() => {
    const map = new Map<string, SavedItem>();
    for (const item of savedItems) {
      if (item.language_code === activeLang && item.item_type === 'word') {
        map.set(item.lemma, item);
      }
    }
    return map;
  }, [savedItems, activeLang]);

  const savedPhraseKeys = useMemo(() => {
    const set = new Set<string>();
    for (const item of savedItems) {
      if (item.language_code === activeLang && item.item_type === 'phrase') {
        set.add(item.lemma);
      }
    }
    return set;
  }, [savedItems, activeLang]);

  // Find all examples in the current video containing the selected word's lemma (like Language Reactor's "Examples: Current text")
  const currentVideoExamples = useMemo(() => {
    if (!selectedWord || cues.length === 0) return [];
    const targetLemma = selectedWord.lemma;
    const matches: Array<{ cue: SubtitleCue; tokens: ReturnType<typeof tokenizeText> }> = [];
    for (const cue of cues) {
      const tokens = tokenizeText(cue.text, activeLang);
      if (tokens.some((t) => t.isWord && t.lemma === targetLemma)) {
        matches.push({ cue, tokens });
      }
      if (matches.length >= 12) break;
    }
    return matches;
  }, [selectedWord, cues, activeLang]);

  const getVideoEl = () =>
    document.querySelector<HTMLVideoElement>('video.html5-main-video') || document.querySelector('video');

  // Auto-close Dictionary popup when user resumes playing the video
  useEffect(() => {
    if (!enabled || !isWatchPage) return;
    const video = getVideoEl();
    if (!video) return;

    const onPlay = () => {
      setSelectedWord(null);
    };

    video.addEventListener('play', onPlay);
    return () => video.removeEventListener('play', onPlay);
  }, [enabled, isWatchPage, cues.length]);

  // Prefetch frequency ranks for active cue + next 3 cues to color-code words in subtitle
  useEffect(() => {
    if (!enabled || !isWatchPage || activeLang !== 'en' || cues.length === 0) return;
    const startIdx = Math.max(0, activeCueIdx);
    const windowCues = cues.slice(startIdx, startIdx + 4);
    const missing: string[] = [];

    for (const cue of windowCues) {
      for (const tok of tokenizeText(cue.text, 'en')) {
        if (!tok.isWord || !tok.lemma) continue;
        const l = tok.lemma.toLowerCase();
        if (wordRanks[l] === undefined && !requestedRankLemmasRef.current.has(l)) {
          requestedRankLemmasRef.current.add(l);
          missing.push(l);
        }
      }
    }

    if (missing.length === 0) return;

    sendRuntimeMessage<{ ok: boolean; ranks?: Record<string, number> }>({
      type: 'BATCH_RANK_LOOKUP',
      payload: { lemmas: missing, lang: 'en' },
    })
      .then((res) => {
        if (res?.ok && res.ranks) {
          setWordRanks((prev) => ({ ...prev, ...res.ranks }));
        }
      })
      .catch(() => {});
  }, [enabled, isWatchPage, activeLang, cues, activeCueIdx, wordRanks]);

  useEffect(() => {
    if (!enabled || !isWatchPage || cues.length === 0) return;

    let rafId = 0;
    const tick = () => {
      const video = getVideoEl();
      if (video) {
        // Positive subOffsetSec shifts subtitles earlier (helpful if YouTube ASR lags behind audio)
        const t = video.currentTime + subOffsetSec;
        const idx = findActiveCueIndex(cues, t);

        if (idx !== activeCueIdxRef.current) {
          activeCueIdxRef.current = idx;
          setActiveCueIdx(idx);
        }

        if (!video.paused && idx >= 0) {
          const cur = cues[idx];
          if (cur && t >= cur.endSec - 0.08) {
            if (loopCue) {
              video.currentTime = Math.max(0, cur.startSec - subOffsetSec + 0.02);
            } else if (settings.autoPause && lastAutoPausedCueRef.current !== idx) {
              lastAutoPausedCueRef.current = idx;
              video.pause();
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [cues, settings.autoPause, enabled, isWatchPage, subOffsetSec, loopCue]);

  useEffect(() => {
    if (sidebarOpen) {
      activeCueElRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [activeCueIdx, sidebarOpen]);

  const seekToCue = useCallback(
    (idx: number) => {
      const video = getVideoEl();
      if (!video || idx < 0 || idx >= cues.length) return;
      lastAutoPausedCueRef.current = -1;
      video.currentTime = cues[idx].startSec + 0.02;
      setActiveCueIdx(idx);
      video.play().catch(() => {});
    },
    [cues]
  );

  const toggleAutoPause = useCallback(async () => {
    const next = !settings.autoPause;
    setSettings((s) => ({ ...s, autoPause: next }));
    await sendRuntimeMessage({ type: 'UPDATE_SETTINGS', payload: { autoPause: next } });
    showToast(next ? 'Auto-Pause: BẬT (Q)' : 'Auto-Pause: TẮT');
  }, [settings.autoPause, showToast]);

  const toggleBlurTranslation = useCallback(async () => {
    const next = !settings.blurTranslation;
    setSettings((s) => ({ ...s, blurTranslation: next }));
    await sendRuntimeMessage({ type: 'UPDATE_SETTINGS', payload: { blurTranslation: next } });
    showToast(next ? 'Mờ bản dịch: BẬT (rê chuột để xem)' : 'Mờ bản dịch: TẮT');
  }, [settings.blurTranslation, showToast]);

  const toggleLoopCue = useCallback(() => {
    setLoopCue((prev) => {
      const next = !prev;
      showToast(next ? '🔁 Lặp câu Shadowing: BẬT (R)' : '🔁 Lặp câu: TẮT');
      return next;
    });
  }, [showToast]);

  const cyclePlaybackRate = useCallback(() => {
    const rates = [1, 0.85, 0.75, 1.25];
    const nextRate = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
    setPlaybackRate(nextRate);
    const video = getVideoEl();
    if (video) video.playbackRate = nextRate;
    showToast(`Tốc độ phát: ${nextRate}x`);
  }, [playbackRate, showToast]);

  useEffect(() => {
    if (!enabled || !isWatchPage || cues.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'a') {
        e.preventDefault();
        seekToCue(Math.max(0, (activeCueIdx < 0 ? 0 : activeCueIdx) - 1));
      } else if (key === 's') {
        e.preventDefault();
        seekToCue(Math.max(0, activeCueIdx));
      } else if (key === 'd') {
        e.preventDefault();
        seekToCue(Math.min(cues.length - 1, activeCueIdx + 1));
      } else if (key === 'q') {
        e.preventDefault();
        toggleAutoPause();
      } else if (key === 'r') {
        e.preventDefault();
        toggleLoopCue();
      } else if (key === 'e') {
        e.preventDefault();
        toggleBlurTranslation();
      } else if (key === 'v') {
        e.preventDefault();
        setEnabled((prev) => {
          const next = !prev;
          sendRuntimeMessage({ type: 'SET_ENABLED', enabled: next }).catch((err) => {
            console.error('[OpenLang][Shortcut V] SET_ENABLED failed:', err);
          });
          showToast(next ? 'Đã bật OpenLang (phím V)' : 'Đã tắt OpenLang (phím V)');
          return next;
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, isWatchPage, cues, activeCueIdx, seekToCue, toggleAutoPause, toggleLoopCue, toggleBlurTranslation]);

  // Fetch ALL AI tabs (Giải thích | Ví dụ | Ngữ pháp) in ONE single ultra-fast prompt!
  const loadAllAiPrompts = useCallback(
    async (word: string, cue: SubtitleCue) => {
      if (!settings.geminiApiKey && !userEmail) return;
      if (!customPrompts.length) return;
      const ctxKey = cue.text.slice(0, 48).toLowerCase();
      const prefix = `${activeLang}::${word.toLowerCase()}::${ctxKey}::`;
      const allCached = customPrompts.every((p) => Boolean(aiCache[`${prefix}${p.id}`]));
      if (allCached) return;

      setAiLoading(true);
      setAiError('');
      try {
        const res = await sendRuntimeMessage<{
          ok: boolean;
          explanations?: Record<string, string>;
          elapsedMs?: number;
          error?: string;
        }>({
          type: 'EXPLAIN_AI_ALL',
          payload: {
            word,
            sentence: cue.text,
            lang: activeLang,
            prompts: customPrompts,
          },
        });
        if (res.ok && res.explanations && Object.keys(res.explanations).length > 0) {
          setAiCache((prev) => {
            const next = { ...prev };
            for (const [pid, text] of Object.entries(res.explanations!)) {
              if (text) next[`${prefix}${pid}`] = text;
            }
            // Persist latest 300 entries for 0ms instant lookup across video reloads
            const keys = Object.keys(next);
            const trimmed: Record<string, string> = {};
            for (const k of keys.slice(-300)) trimmed[k] = next[k];
            chrome.storage.local.set({ olr_ai_cache_v2: trimmed });
            return trimmed;
          });
        } else if (!res.ok) {
          console.error('[OpenLang][Content] EXPLAIN_AI_ALL failed:', res.error);
          setAiError(res.error || 'Lỗi gọi AI. Hãy kiểm tra API Key hoặc đăng nhập lại.');
        }
      } catch (err) {
        console.error('[OpenLang][Content] EXPLAIN_AI_ALL exception:', err);
        setAiError(err instanceof Error ? err.message : 'Không thể kết nối AI.');
      } finally {
        setAiLoading(false);
      }
    },
    [settings.geminiApiKey, userEmail, customPrompts, aiCache, activeLang]
  );

  const handleWordClick = async (word: string, lemma: string, cue: SubtitleCue, isPhrase = false) => {
    const video = getVideoEl();
    if (video && !video.paused) video.pause();

    setSelectedWord({ word, lemma, isPhrase, cue });
    setActivePromptIdx(0);
    setLookupResult(null);
    setLookupLoading(true);
    speakText(word, activeLang, settings.ttsRate);

    loadAllAiPrompts(word, cue);

    try {
      const res = await sendRuntimeMessage<{ ok: boolean; result: DictLookupResult }>({
        type: 'LOOKUP_WORD',
        payload: { word, lang: activeLang, nativeLang: settings.nativeLang },
      });
      if (res?.ok) {
        setLookupResult(res.result);
      }
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSwitchPromptTab = (idx: number) => {
    setActivePromptIdx(idx);
  };

  // Drag-select 2+ words on subtitle -> lookup & save as Phrasal Verb / Idiom!
  const handleSubtitleMouseUp = (cue: SubtitleCue) => {
    const root = playerPortalEl?.getRootNode() as (ShadowRoot & { getSelection?: () => Selection | null }) | null;
    const sel = root?.getSelection?.() || window.getSelection();
    const raw = (sel?.toString() || '').replace(/\s+/g, ' ').trim();
    if (!raw || raw.length > 90) return;

    const wordCount = activeLang === 'zh' ? raw.length : raw.split(/\s+/).filter(Boolean).length;
    if (wordCount >= 2) {
      sel?.removeAllRanges();
      handleWordClick(raw, normalizePhraseKey(raw, activeLang), cue, true);
    }
  };

  const handleSaveWord = async (stage: WordStage, colorTag?: ColorTag) => {
    if (!selectedWord) return;
    const existing = savedWordMap.get(selectedWord.lemma);
    const screenshot = captureVideoScreenshot(getVideoEl());

    const isPhrase = Boolean(selectedWord.isPhrase);
    const res = await sendRuntimeMessage<{ ok: boolean; items: SavedItem[] }>({
      type: 'SAVE_ITEM',
      payload: {
        language_code: activeLang,
        item_type: isPhrase ? 'phrase' : 'word',
        text: selectedWord.word,
        lemma: selectedWord.lemma,
        translation: lookupResult?.translation || existing?.translation || '',
        phonetic: lookupResult?.phonetic || existing?.phonetic || '',
        frequency_rank: isPhrase ? null : (lookupResult?.frequencyRank ?? existing?.frequency_rank ?? null),
        stage,
        color_tag: colorTag ?? existing?.color_tag ?? 'none',
        context_sentence: selectedWord.cue.text,
        context_translation: selectedWord.cue.translation,
        video_id: videoInfo?.videoId || '',
        video_title: videoInfo?.title || '',
        timestamp_sec: selectedWord.cue.startSec,
        screenshot_url: existing?.screenshot_url || screenshot,
      },
    });
    if (res?.ok) {
      setSavedItems(res.items);
      showToast(isPhrase ? `Đã lưu cụm "${selectedWord.word}" ★` : `Đã lưu từ "${selectedWord.word}"`);
    }
  };

  const handleSavePhrase = async (cue: SubtitleCue) => {
    const screenshot = captureVideoScreenshot(getVideoEl());
    let translation = cue.translation;
    if (!translation) {
      const tr = await sendRuntimeMessage<{ ok: boolean; translation: string }>({
        type: 'TRANSLATE_TEXT',
        payload: { text: cue.text, sourceLang: activeLang, targetLang: settings.nativeLang },
      });
      if (tr?.ok) translation = tr.translation;
    }

    const res = await sendRuntimeMessage<{ ok: boolean; items: SavedItem[] }>({
      type: 'SAVE_ITEM',
      payload: {
        language_code: activeLang,
        item_type: 'phrase',
        text: cue.text,
        lemma: normalizePhraseKey(cue.text, activeLang),
        translation,
        phonetic: '',
        stage: 'learning',
        color_tag: 'yellow',
        context_sentence: cue.text,
        context_translation: translation,
        video_id: videoInfo?.videoId || '',
        video_title: videoInfo?.title || '',
        timestamp_sec: cue.startSec,
        screenshot_url: screenshot,
      },
    });

    if (res?.ok) {
      setSavedItems(res.items);
      showToast('Đã lưu câu vào Saved Phrases ★');
    }
  };

  const handleReloadCaptions = () => {
    window.postMessage({ source: 'OPENLANG_CONTENT', type: 'REQUEST_CAPTIONS' }, '*');
    window.postMessage({ source: 'OPENLANG_CONTENT', type: 'TRIGGER_YT_CC' }, '*');
    showToast('Đang tải lại phụ đề từ YouTube...');
  };

  // Compute live CSS variables from user's chosen theme, font size, colors & opacity
  // IMPORTANT: Must stay ABOVE any early `return null` to obey React Rules of Hooks!
  const subCardStyle = useMemo(() => {
    const isLight = settings.subtitleTheme === 'light';
    const isNetflix = settings.subtitleTheme === 'netflix';
    const bgRgb = isLight ? '248, 250, 252' : '10, 12, 16';
    const border = isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.09)';
    return {
      '--olr-primary-size': `${settings.primaryFontSize || 28}px`,
      '--olr-trans-size': `${settings.transFontSize || 19}px`,
      '--olr-primary-color': settings.primaryColor || (isLight ? '#0f172a' : '#ffffff'),
      '--olr-trans-color': settings.transColor || (isLight ? '#334155' : '#e2e8f0'),
      '--olr-bg': isNetflix ? 'transparent' : `rgba(${bgRgb}, ${settings.bgOpacity ?? 0.78})`,
      '--olr-border': isNetflix ? 'transparent' : border,
      '--olr-blur': isNetflix || (settings.bgOpacity ?? 0.78) === 0 ? '0px' : '8px',
    } as React.CSSProperties;
  }, [settings]);

  if (!enabled || !isWatchPage) return null;

  const activeCue = activeCueIdx >= 0 ? cues[activeCueIdx] : null;
  const activeTokens = activeCue ? tokenizeText(activeCue.text, activeLang) : [];
  const selectedExisting = selectedWord ? savedWordMap.get(selectedWord.lemma) : undefined;
  const rankVis = getRankVisual(lookupResult?.frequencyRank ?? selectedExisting?.frequency_rank);
  const activePrompt = customPrompts[activePromptIdx] || customPrompts[0];
  const fallbackMode: ExplainMode =
    activePromptIdx === 1 ? 'examples' : activePromptIdx === 2 ? 'grammar' : 'explain';
  const currentAiKey =
    selectedWord && activePrompt
      ? `${activeLang}::${selectedWord.word.toLowerCase()}::${selectedWord.cue.text.slice(0, 48).toLowerCase()}::${activePrompt.id}`
      : '';
  const hasAiAccess = Boolean(settings.geminiApiKey?.trim() || userEmail);
  const studyContent = selectedWord
    ? aiCache[currentAiKey] ||
      (aiLoading
        ? '✨ AI đang phân tích...'
        : aiError
          ? `⚠️ ${aiError}`
          : buildOfflineStudyFallback(
              fallbackMode,
              selectedWord.word,
              selectedWord.lemma,
              lookupResult,
              selectedWord.cue,
              hasAiAccess
            ))
    : '';

  // Dictionary Popup JSX (floats right above the subtitle whenever a word is clicked; auto-closes on video play)
  const dictionaryPopup = selectedWord ? (
    <div className="olr-dict-popup" onClick={(e) => e.stopPropagation()}>
      <div className="olr-dict-popup-top">
        <span>📖 Dictionary</span>
        <button className="olr-btn" onClick={() => setSelectedWord(null)} title="Đóng (hoặc bấm Space để xem tiếp)">
          ✕
        </button>
      </div>
      <div className="olr-dict-popup-body">
        <div className="olr-dict-head">
          <div>
            <div className="olr-dict-word">{selectedWord.word}</div>
            {lookupResult?.phonetic && (
              <div className="olr-dict-phonetic">{lookupResult.phonetic}</div>
            )}
            <div className="olr-dict-trans">
              {lookupLoading ? 'Đang tra nghĩa...' : lookupResult?.translation || '—'}
            </div>
          </div>
          <button
            className="olr-btn"
            style={{ fontSize: 18 }}
            onClick={() => speakText(selectedWord.word, activeLang, settings.ttsRate, lookupResult?.audioUrl)}
            title="Đọc phát âm"
          >
            🔊
          </button>
        </div>

        <div className="olr-rank-row" title="Xếp hạng tần suất từ vựng">
          <div className="olr-rank-track">
            <div
              className="olr-rank-fill"
              style={{ width: `${rankVis.pct}%`, backgroundColor: rankVis.color }}
            />
          </div>
          <span className="olr-rank-num">
            {rankVis.label !== '—' ? `#${rankVis.label}` : 'Rank —'}
          </span>
        </div>

        <div className="olr-stage-bar">
          <div className="olr-stage-group">
            <button
              className={`olr-stage-icon-btn ${selectedExisting?.stage === 'known' ? 'sel-known' : ''}`}
              onClick={() => handleSaveWord('known')}
              title="Known (Đã biết)"
            >
              ✓
            </button>
            <button
              className={`olr-stage-icon-btn ${selectedExisting?.stage === 'learning' ? 'sel-learning' : ''}`}
              onClick={() => handleSaveWord('learning')}
              title="Learning (Đang học)"
            >
              📖
            </button>
            <button
              className={`olr-stage-icon-btn ${selectedExisting?.stage === 'ignored' ? 'sel-ignored' : ''}`}
              onClick={() => handleSaveWord('ignored')}
              title="Bỏ qua"
            >
              ⊘
            </button>
          </div>

          <div className="olr-tags-inline">
            {COLOR_OPTIONS.map((c) => (
              <button
                key={c.key}
                className={`olr-dot ${(selectedExisting?.color_tag ?? 'none') === c.key ? 'active' : ''}`}
                style={{ backgroundColor: c.hex }}
                title={c.label}
                onClick={() => handleSaveWord(selectedExisting?.stage ?? 'learning', c.key)}
              />
            ))}
          </div>
        </div>

        <div className="olr-study-card">
          <div className="olr-study-tabs" style={{ flexWrap: 'wrap' }}>
            {customPrompts.map((p, idx) => (
              <button
                key={p.id}
                className={`olr-study-tab ${activePromptIdx === idx ? 'active' : ''}`}
                onClick={() => handleSwitchPromptTab(idx)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="olr-study-body">
            {studyContent}
            {aiError && !aiLoading && selectedWord && (
              <div style={{ marginTop: 8 }}>
                <button
                  className="olr-btn active"
                  onClick={() => loadAllAiPrompts(selectedWord.word, selectedWord.cue)}
                >
                  ↻ Thử lại
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="olr-pos-section">
          <div style={{ color: '#fde047', fontWeight: 700 }}>{selectedWord.lemma}</div>
          {lookupResult?.definitions.map((d, i) => (
            <div key={i}>
              <span className="olr-pos-tag">({d.partOfSpeech})</span>
              <span>{d.definition}</span>
            </div>
          ))}
          <div className="olr-ext-links">
            <a
              href={`https://dictionary.cambridge.org/dictionary/english/${encodeURIComponent(selectedWord.lemma)}`}
              target="_blank"
              rel="noreferrer"
              style={{ color: '#60a5fa' }}
            >
              Cam
            </a>
            <a
              href={`https://www.oxfordlearnersdictionaries.com/definition/english/${encodeURIComponent(selectedWord.lemma)}`}
              target="_blank"
              rel="noreferrer"
              style={{ color: '#4ade80' }}
            >
              Ox
            </a>
            <a
              href={`https://context.reverso.net/translation/english-vietnamese/${encodeURIComponent(selectedWord.lemma)}`}
              target="_blank"
              rel="noreferrer"
              style={{ color: '#f472b6' }}
            >
              Re
            </a>
            <a
              href={`https://translate.google.com/?sl=${activeLang}&tl=vi&text=${encodeURIComponent(selectedWord.word)}`}
              target="_blank"
              rel="noreferrer"
              style={{ color: '#c084fc' }}
            >
              GT
            </a>
          </div>
        </div>

        {currentVideoExamples.length > 0 && (
          <div className="olr-examples-box">
            <div className="olr-examples-title">
              Examples: Current text ({currentVideoExamples.length})
            </div>
            {currentVideoExamples.map(({ cue, tokens }) => (
              <div
                key={cue.id}
                className="olr-example-item"
                onClick={() => {
                  setSelectedWord(null);
                  seekToCue(cue.id);
                }}
                title="Bấm để nhảy tới câu này trong video"
              >
                {tokens.map((t, idx) =>
                  t.isWord && t.lemma === selectedWord.lemma ? (
                    <span key={idx} className="olr-example-hl">
                      {t.text}
                    </span>
                  ) : (
                    <React.Fragment key={idx}>{t.text}</React.Fragment>
                  )
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  ) : null;

  // In-player subtitle + Dictionary Popup JSX (portaled inside #movie_player)
  const playerOverlay = (
    <div className="olr-player-overlay" onClick={(e) => e.stopPropagation()}>
      {dictionaryPopup}
      {cues.length === 0 ? (
        <div className="olr-controls-bar always-show">
          <span className="olr-badge">OpenLang</span>
          <span style={{ color: '#cbd5e1', fontSize: 12, padding: '0 4px' }}>
            {subStatus === 'no_tracks'
              ? 'Video này chưa có phụ đề'
              : subStatus === 'need_cc'
                ? 'Bấm CC trên YouTube để bắt phụ đề'
                : 'Đang tải phụ đề...'}
          </span>
          <button className="olr-btn active" onClick={handleReloadCaptions}>
            ↻ Nạp phụ đề
          </button>
        </div>
      ) : (
        <>
          {activeCue && (
            <div className={`olr-sub-card theme-${settings.subtitleTheme || 'cinema'}`} style={subCardStyle}>
              <div
                className="olr-line-primary"
                onMouseUp={() => handleSubtitleMouseUp(activeCue)}
                title="Click 1 từ để tra hoặc bôi đen nhiều từ để tra cụm từ"
              >
                {activeTokens.map((tok, i) => {
                  if (!tok.isWord) {
                    return (
                      <span key={i} className="olr-punct">
                        {tok.text}
                      </span>
                    );
                  }
                  const saved = savedWordMap.get(tok.lemma);
                  const rank = wordRanks[tok.lemma.toLowerCase()];
                  const rankClass =
                    !saved && rank !== undefined
                      ? rank > 3000
                        ? 'rank-rare'
                        : rank > 1000
                          ? 'rank-mid'
                          : ''
                      : '';
                  const classes = [
                    'olr-word',
                    rankClass,
                    saved ? `stage-${saved.stage}` : '',
                    saved && saved.color_tag !== 'none' ? `tag-${saved.color_tag}` : '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  return (
                    <span
                      key={i}
                      className={classes}
                      title={rank ? `Rank #${rank}` : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        // Ignore click if user just finished dragging a multi-word selection
                        const selText = window.getSelection()?.toString().trim() || '';
                        if (selText.includes(' ')) return;
                        handleWordClick(tok.text, tok.lemma, activeCue, false);
                      }}
                    >
                      {activeLang === 'zh' && settings.showPinyin && tok.pinyin && (
                        <span className="olr-pinyin">{tok.pinyin}</span>
                      )}
                      <span>{tok.text}</span>
                    </span>
                  );
                })}
              </div>
              {settings.showTranslation && activeCue.translation && (
                <div className={`olr-line-trans ${settings.blurTranslation ? 'blurred' : ''}`}>
                  {activeCue.translation}
                </div>
              )}
            </div>
          )}

          <div className="olr-controls-bar">
            <button className="olr-btn" onClick={() => seekToCue(Math.max(0, activeCueIdx - 1))} title="Câu trước (A)">
              ◀ A
            </button>
            <button className="olr-btn" onClick={() => seekToCue(Math.max(0, activeCueIdx))} title="Lặp câu (S)">
              ↻ S
            </button>
            <button
              className="olr-btn"
              onClick={() => seekToCue(Math.min(cues.length - 1, activeCueIdx + 1))}
              title="Câu tiếp (D)"
            >
              D ▶
            </button>
            <span className="olr-divider" />
            <button
              className={`olr-btn ${loopCue ? 'active' : ''}`}
              onClick={toggleLoopCue}
              title="Lặp câu Shadowing liên tục (R)"
            >
              🔁 Loop
            </button>
            <button
              className={`olr-btn ${settings.autoPause ? 'active' : ''}`}
              onClick={toggleAutoPause}
              title="Auto-Pause cuối câu (Q)"
            >
              ⏸ Pause
            </button>
            <button
              className={`olr-btn ${settings.blurTranslation ? 'active' : ''}`}
              onClick={toggleBlurTranslation}
              title="Làm mờ bản dịch luyện nghe (E)"
            >
              👁 Mờ dịch
            </button>
            <button
              className={`olr-btn ${playbackRate !== 1 ? 'active' : ''}`}
              onClick={cyclePlaybackRate}
              title="Đổi tốc độ phát video (1x / 0.85x / 0.75x / 1.25x)"
            >
              {playbackRate}x
            </button>
            <span className="olr-divider" />
            <button
              className="olr-btn"
              onClick={() => {
                const next = Math.round((subOffsetSec + 0.2) * 10) / 10;
                setSubOffsetSec(next);
                showToast(`Sub sớm hơn: ${next >= 0 ? '+' : ''}${next}s`);
              }}
              title="Đẩy phụ đề hiện sớm hơn 0.2s"
            >
              +0.2s
            </button>
            {subOffsetSec !== 0 && (
              <button
                className="olr-btn active"
                onClick={() => {
                  setSubOffsetSec(0);
                  showToast('Đã đặt lại độ lệch phụ đề về 0s');
                }}
                title="Reset độ lệch phụ đề"
              >
                {subOffsetSec > 0 ? `+${subOffsetSec}s` : `${subOffsetSec}s`}
              </button>
            )}
            <button
              className="olr-btn"
              onClick={() => {
                const next = Math.round((subOffsetSec - 0.2) * 10) / 10;
                setSubOffsetSec(next);
                showToast(`Sub chậm lại: ${next >= 0 ? '+' : ''}${next}s`);
              }}
              title="Lùi phụ đề chậm lại 0.2s"
            >
              -0.2s
            </button>
            <span className="olr-divider" />
            {activeCue && (
              <button className="olr-btn" onClick={() => handleSavePhrase(activeCue)} title="Lưu câu hiện tại">
                ★ Lưu
              </button>
            )}
            <button
              className={`olr-btn ${sidebarOpen ? 'active' : ''}`}
              onClick={() => setSidebarOpen((v) => !v)}
            >
              ☰ Sub
            </button>
          </div>
        </>
      )}
    </div>
  );

  // Transcript-only Right Sidebar (with instant search filter across all cues)
  const trimmedSearch = transcriptSearch.trim().toLowerCase();
  const visibleCues = trimmedSearch
    ? cues
        .map((cue, idx) => ({ cue, idx }))
        .filter(
          ({ cue }) =>
            cue.text.toLowerCase().includes(trimmedSearch) ||
            (cue.translation && cue.translation.toLowerCase().includes(trimmedSearch))
        )
    : cues.map((cue, idx) => ({ cue, idx }));

  const sidebarElement = (
    <aside className="olr-sidebar" onClick={(e) => e.stopPropagation()}>
      <div className="olr-sidebar-header">
        <span>Transcript ({visibleCues.length}{trimmedSearch ? `/${cues.length}` : ''})</span>
        <button className="olr-btn" onClick={() => setSidebarOpen(false)} title="Đóng Transcript">
          ✕
        </button>
      </div>
      <div style={{ padding: '8px 10px', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <input
          type="text"
          value={transcriptSearch}
          onChange={(e) => setTranscriptSearch(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="🔍 Tìm nhanh từ/câu trong video..."
          style={{
            width: '100%',
            boxSizing: 'border-box',
            background: 'rgba(15, 23, 42, 0.9)',
            color: '#f8fafc',
            border: '1px solid rgba(148, 163, 184, 0.25)',
            borderRadius: 8,
            padding: '6px 10px',
            fontSize: 12,
            outline: 'none',
          }}
        />
      </div>
      <div className="olr-sidebar-body">
        {visibleCues.map(({ cue, idx }) => {
          const isCurrent = idx === activeCueIdx;
          const isSavedPhrase = savedPhraseKeys.has(normalizePhraseKey(cue.text, activeLang));
          return (
            <div
              key={cue.id}
              ref={isCurrent && !trimmedSearch ? activeCueElRef : null}
              className={`olr-cue-row ${isCurrent ? 'current' : ''}`}
              onClick={() => seekToCue(idx)}
            >
              <div className="olr-cue-top">
                <div className="olr-cue-text">{cue.text}</div>
                <button
                  className={`olr-btn ${isSavedPhrase ? 'active' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSavePhrase(cue);
                  }}
                  title="Lưu cụm/câu này"
                >
                  {isSavedPhrase ? '★' : '☆'}
                </button>
              </div>
              {settings.showTranslation && cue.translation && (
                <div className="olr-cue-trans">{cue.translation}</div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );

  return (
    <>
      {toast && <div className="olr-toast">{toast}</div>}

      {/* Inject bilingual subtitles + Dictionary popup directly inside YouTube #movie_player */}
      {playerPortalEl && createPortal(playerOverlay, playerPortalEl)}

      {/* Floating edge button when Transcript sidebar is closed */}
      {!sidebarOpen && cues.length > 0 && (
        <button
          className="olr-fab"
          onClick={() => setSidebarOpen(true)}
          title="Mở Transcript bên cạnh video"
        >
          <span>☰</span>
          <span>Sub</span>
        </button>
      )}

      {/* Side-by-side Transcript Sidebar */}
      {sidebarOpen && cues.length > 0 && sidebarElement}
    </>
  );
};

void getItemCompositeKey;
