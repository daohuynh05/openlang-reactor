import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  normalizePhraseKey,
  speakText,
  tokenizeText,
  translateBatch,
  translateBatchWithGemini,
  type LanguageCode,
  type SavedItem,
  type SubtitleCue,
} from '@openlang/shared';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  Star,
  Youtube,
} from 'lucide-react';

interface WatchPageProps {
  studyLang: LanguageCode;
  ttsRate: number;
  geminiApiKey: string;
  accessToken?: string;
  items: SavedItem[];
  onSelectWord: (item: SavedItem | null, query: string, contextCue?: { text: string; translation: string; videoId: string; videoTitle: string; startSec: number }) => void;
  onSavePhrase: (
    partial: Partial<SavedItem> & Pick<SavedItem, 'language_code' | 'item_type' | 'text' | 'lemma'>
  ) => Promise<SavedItem>;
}

interface YTPlayerInstance {
  getCurrentTime: () => number;
  getPlayerState: () => number;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: { onReady?: () => void };
        }
      ) => YTPlayerInstance;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const TONE_COLOR_CLASS: Record<number, string> = {
  1: 'text-rose-400',
  2: 'text-emerald-400',
  3: 'text-sky-400',
  4: 'text-violet-400',
  5: 'text-slate-300',
};

function extractYouTubeId(input: string): string {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.replace(/^\//, '').slice(0, 11);
    }
    const v = u.searchParams.get('v');
    if (v && v.length >= 11) return v.slice(0, 11);
    const match = u.pathname.match(/\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];
  } catch {
    const m = trimmed.match(/([a-zA-Z0-9_-]{11})/);
    if (m) return m[1];
  }
  return '';
}

function loadYouTubeIframeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  return new Promise((resolve) => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      resolve();
    };
    if (!existing) {
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(s);
    }
  });
}

function findActiveIdx(cues: SubtitleCue[], t: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].startSec <= t) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best >= 0 && t <= cues[best].endSec + 0.15 ? best : -1;
}

export const WatchPage: React.FC<WatchPageProps> = ({
  studyLang,
  ttsRate,
  geminiApiKey,
  accessToken,
  items,
  onSelectWord,
  onSavePhrase,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [videoId, setVideoId] = useState('');
  const [videoTitle, setVideoTitle] = useState('');
  const [detectedLang, setDetectedLang] = useState<LanguageCode>(studyLang);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [autoPause, setAutoPause] = useState(false);
  const [blurTrans, setBlurTrans] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const lastPausedCueRef = useRef<number>(-1);
  const requestedTransRef = useRef<Set<number>>(new Set());

  const savedWordMap = useMemo(() => {
    const map = new Map<string, SavedItem>();
    for (const item of items) {
      if (item.language_code === detectedLang && item.item_type === 'word') {
        map.set(item.lemma, item);
      }
    }
    return map;
  }, [items, detectedLang]);

  const loadVideo = useCallback(
    async (rawInput: string) => {
      const id = extractYouTubeId(rawInput);
      if (!id) {
        setError('Link YouTube chưa đúng định dạng. Hãy dán link youtube.com/watch?v=... hoặc youtu.be/...');
        return;
      }

      setError('');
      setLoading(true);
      setVideoId(id);
      setCues([]);
      setActiveIdx(-1);
      requestedTransRef.current.clear();
      lastPausedCueRef.current = -1;

      try {
        const res = await fetch(`/api/yt-captions?v=${encodeURIComponent(id)}&lang=${studyLang}`);
        const data = (await res.json()) as {
          title?: string;
          lang?: LanguageCode;
          cues?: SubtitleCue[];
          error?: string;
        };
        if (!res.ok || !data.cues) {
          setError(data.error || 'Không tải được phụ đề cho video này.');
          setVideoTitle(data.title || '');
        } else {
          setVideoTitle(data.title || '');
          setDetectedLang(data.lang || studyLang);
          setCues(data.cues);
        }
      } catch {
        setError('Lỗi mạng khi tải phụ đề YouTube.');
      } finally {
        setLoading(false);
      }
    },
    [studyLang]
  );

  // Mount YouTube IFrame Player with playsinline=1 for iOS Safari
  useEffect(() => {
    if (!videoId || !playerContainerRef.current) return;
    let disposed = false;

    loadYouTubeIframeApi().then(() => {
      if (disposed || !playerContainerRef.current || !window.YT?.Player) return;
      playerRef.current?.destroy();
      playerContainerRef.current.innerHTML = '';
      const mountDiv = document.createElement('div');
      playerContainerRef.current.appendChild(mountDiv);

      playerRef.current = new window.YT.Player(mountDiv, {
        videoId,
        playerVars: {
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          cc_load_policy: 0,
        },
      });
    });

    return () => {
      disposed = true;
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, [videoId]);

  // Sync active subtitle cue & Auto-Pause
  useEffect(() => {
    if (!videoId || cues.length === 0) return;
    const timer = window.setInterval(() => {
      const p = playerRef.current;
      if (!p || typeof p.getCurrentTime !== 'function') return;
      const t = p.getCurrentTime();
      const idx = findActiveIdx(cues, t);
      if (idx !== activeIdx) {
        setActiveIdx(idx);
      }
      if (autoPause && p.getPlayerState?.() === 1 && idx >= 0) {
        const cur = cues[idx];
        if (cur && t >= cur.endSec - 0.15 && lastPausedCueRef.current !== idx) {
          lastPausedCueRef.current = idx;
          p.pauseVideo();
        }
      }
    }, 140);

    return () => window.clearInterval(timer);
  }, [videoId, cues, activeIdx, autoPause]);

  // Batch translate active + next 12 cues
  useEffect(() => {
    if (cues.length === 0) return;
    const start = Math.max(0, activeIdx);
    const batch = cues
      .slice(start, start + 12)
      .filter((c) => !c.translation && !requestedTransRef.current.has(c.id));
    if (batch.length === 0) return;
    batch.forEach((c) => requestedTransRef.current.add(c.id));

    let cancelled = false;
    (async () => {
      const lines = batch.map((c) => c.text);
      let translated: string[] | null = null;
      if (geminiApiKey.trim() || accessToken?.trim()) {
        translated = await translateBatchWithGemini(
          lines,
          videoTitle,
          detectedLang,
          'vi',
          geminiApiKey,
          accessToken
        );
      }
      if (!translated) {
        translated = await translateBatch(lines, detectedLang, 'vi');
      }
      if (cancelled || !translated) return;
      const map = new Map<number, string>();
      batch.forEach((c, i) => {
        if (translated?.[i]) map.set(c.id, translated[i]);
      });
      setCues((prev) => prev.map((c) => (map.has(c.id) ? { ...c, translation: map.get(c.id)! } : c)));
    })();

    return () => {
      cancelled = true;
    };
  }, [activeIdx, cues, detectedLang, geminiApiKey, videoTitle]);

  const seekToCue = (idx: number) => {
    if (idx < 0 || idx >= cues.length) return;
    lastPausedCueRef.current = -1;
    playerRef.current?.seekTo(cues[idx].startSec + 0.02, true);
    playerRef.current?.playVideo();
    setActiveIdx(idx);
  };

  const activeCue = activeIdx >= 0 ? cues[activeIdx] : null;
  const activeTokens = activeCue ? tokenizeText(activeCue.text, detectedLang) : [];

  const handleSaveCurrentPhrase = async (cue: SubtitleCue) => {
    await onSavePhrase({
      language_code: detectedLang,
      item_type: 'phrase',
      text: cue.text,
      lemma: normalizePhraseKey(cue.text, detectedLang),
      translation: cue.translation,
      stage: 'learning',
      color_tag: 'yellow',
      context_sentence: cue.text,
      context_translation: cue.translation,
      video_id: videoId,
      video_title: videoTitle,
      timestamp_sec: cue.startSec,
    });
    setSavedNotice('Đã lưu câu vào Saved Phrases ★');
    setTimeout(() => setSavedNotice(''), 2000);
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 overflow-y-auto p-3 pb-24 sm:p-5">
      {/* URL Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadVideo(urlInput);
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <Youtube className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-rose-500" />
          <input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Dán link YouTube để xem song ngữ trên điện thoại..."
            className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="shrink-0 rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          {loading ? 'Đang tải...' : 'Mở video'}
        </button>
      </form>

      {!videoId && (
        <div className="space-y-3 rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-6 text-center">
          <Youtube className="mx-auto h-10 w-10 text-rose-500" />
          <h2 className="text-base font-bold text-white">Xem YouTube Song Ngữ ngay trên iPhone</h2>
          <p className="mx-auto max-w-md text-xs text-slate-400">
            Dán bất kỳ link YouTube nào (có phụ đề) để xem video kèm phụ đề song ngữ, chạm vào từng từ để tra nghĩa & lưu thẳng lên Supabase!
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <button
              onClick={() => {
                const sample = 'https://www.youtube.com/watch?v=UF8uR6Z6KLc';
                setUrlInput(sample);
                loadVideo(sample);
              }}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-violet-500"
            >
              🎬 Thử video tiếng Anh (Steve Jobs)
            </button>
            <button
              onClick={() => {
                const sample = 'https://www.youtube.com/watch?v=PZ7lDrwYdZc';
                setUrlInput(sample);
                loadVideo(sample);
              }}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-violet-500"
            >
              🎬 Thử video Atomic Habits
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      {savedNotice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-center text-xs font-semibold text-emerald-300">
          {savedNotice}
        </div>
      )}

      {/* Responsive 16:9 YouTube Player */}
      {videoId && (
        <div className="aspect-video w-full overflow-hidden rounded-2xl border border-slate-800 bg-black">
          <div ref={playerContainerRef} className="h-full w-full [&>iframe]:h-full [&>iframe]:w-full" />
        </div>
      )}

      {/* Active Bilingual Clickable Subtitle Card */}
      {videoId && cues.length > 0 && (
        <>
          <div className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 text-center shadow-lg">
            {activeCue ? (
              <>
                <div className="flex flex-wrap items-end justify-center gap-x-1 gap-y-1.5 text-lg font-semibold leading-snug text-white sm:text-xl">
                  {activeTokens.map((tok, i) => {
                    if (!tok.isWord) return <span key={i}>{tok.text}</span>;
                    const saved = savedWordMap.get(tok.lemma);
                    const toneCls = detectedLang === 'zh' && tok.tone ? TONE_COLOR_CLASS[tok.tone] : '';
                    return (
                      <button
                        key={i}
                        onClick={() => {
                          playerRef.current?.pauseVideo();
                          speakText(tok.text, detectedLang, ttsRate);
                          onSelectWord(saved || null, tok.text, {
                            text: activeCue.text,
                            translation: activeCue.translation,
                            videoId,
                            videoTitle,
                            startSec: activeCue.startSec,
                          });
                        }}
                        className={`inline-flex flex-col items-center rounded-md px-1 py-0.5 transition hover:bg-violet-600/30 ${
                          saved?.stage === 'learning'
                            ? 'bg-amber-500/20 text-amber-300 underline decoration-amber-400'
                            : saved?.stage === 'known'
                              ? 'text-emerald-300'
                              : toneCls
                        }`}
                      >
                        {detectedLang === 'zh' && tok.pinyin && (
                          <span className="text-[10px] font-normal leading-none opacity-85">{tok.pinyin}</span>
                        )}
                        <span>{tok.text}</span>
                      </button>
                    );
                  })}
                </div>
                {activeCue.translation && (
                  <p
                    onClick={() => blurTrans && setBlurTrans(false)}
                    className={`text-sm text-slate-300 transition ${
                      blurTrans ? 'cursor-pointer blur-xs select-none' : ''
                    }`}
                  >
                    {activeCue.translation}
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-slate-500">Bấm phát video để hiện phụ đề song ngữ (chạm vào bất kỳ từ nào để tra nghĩa)</p>
            )}
          </div>

          {/* Mobile Thumb Controls */}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <button
              onClick={() => seekToCue(Math.max(0, activeIdx - 1))}
              className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-violet-500"
            >
              <ChevronLeft className="h-4 w-4" /> Trước
            </button>
            <button
              onClick={() => seekToCue(Math.max(0, activeIdx))}
              className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-violet-500"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Lặp
            </button>
            <button
              onClick={() => seekToCue(Math.min(cues.length - 1, activeIdx + 1))}
              className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-violet-500"
            >
              Sau <ChevronRight className="h-4 w-4" />
            </button>
            <button
              onClick={() => setAutoPause((v) => !v)}
              className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold ${
                autoPause ? 'bg-violet-600 text-white' : 'border border-slate-800 bg-slate-900 text-slate-300'
              }`}
            >
              {autoPause ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />} Auto-Pause
            </button>
            <button
              onClick={() => setBlurTrans((v) => !v)}
              className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold ${
                blurTrans ? 'bg-violet-600 text-white' : 'border border-slate-800 bg-slate-900 text-slate-300'
              }`}
            >
              {blurTrans ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} Mờ dịch
            </button>
            {activeCue && (
              <button
                onClick={() => handleSaveCurrentPhrase(activeCue)}
                className="flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-300"
              >
                <Star className="h-3.5 w-3.5" /> Lưu câu
              </button>
            )}
          </div>

          {/* Compact Scrollable Transcript */}
          <div className="space-y-1.5 rounded-2xl border border-slate-800 bg-slate-900/50 p-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Transcript ({cues.length} câu)
            </div>
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {cues.map((c, idx) => (
                <div
                  key={c.id}
                  onClick={() => seekToCue(idx)}
                  className={`cursor-pointer rounded-xl px-3 py-2 text-xs transition ${
                    idx === activeIdx
                      ? 'border border-violet-500/50 bg-violet-600/20 text-white'
                      : 'bg-slate-950/60 text-slate-300 hover:bg-slate-800/70'
                  }`}
                >
                  <div className="font-medium">{c.text}</div>
                  {c.translation && <div className="mt-0.5 text-[11px] text-slate-400">{c.translation}</div>}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
