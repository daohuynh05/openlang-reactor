import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildYouTubeTimestampUrl,
  calculateNextReview,
  isDueForReview,
  speakText,
  type LanguageCode,
  type ReviewRating,
  type SavedItem,
} from '@openlang/shared';
import { CheckCircle2, ExternalLink, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';

interface FlashcardPageProps {
  studyLang: LanguageCode;
  ttsRate: number;
  items: SavedItem[];
  onRate: (item: SavedItem, rating: ReviewRating) => Promise<void>;
  onToggleTtsRate: () => void;
  onExit: () => void;
}

function formatIntervalLabel(item: SavedItem, rating: ReviewRating): string {
  if (rating === 'again') return '10 phút';
  const { srs_interval: days } = calculateNextReview(item, rating);
  if (days < 30) return `${days} ngày`;
  const months = Math.round((days / 30) * 10) / 10;
  return `${months} tháng`;
}

export const FlashcardPage: React.FC<FlashcardPageProps> = ({
  studyLang,
  ttsRate,
  items,
  onRate,
  onToggleTtsRate,
  onExit,
}) => {
  const [practiceAll, setPracticeAll] = useState(false);
  const [practiceIdx, setPracticeIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [reviewedInSession, setReviewedInSession] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);

  // Tinder/Anki swipe state
  const [dragX, setDragX] = useState(0);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastSpokenIdRef = useRef<string>('');

  const langItems = useMemo(
    () => items.filter((i) => i.language_code === studyLang && i.stage !== 'ignored'),
    [items, studyLang]
  );

  const dueQueue = useMemo(() => {
    return langItems
      .filter((i) => isDueForReview(i))
      .sort((a, b) => new Date(a.next_review_at).getTime() - new Date(b.next_review_at).getTime());
  }, [langItems]);

  const queue = practiceAll ? langItems : dueQueue;
  const current = practiceAll ? queue[practiceIdx % Math.max(1, queue.length)] || null : dueQueue[0] || null;
  const totalInSession = practiceAll ? queue.length : reviewedInSession + dueQueue.length;
  const progressPct =
    totalInSession > 0
      ? Math.min(100, Math.round(((practiceAll ? practiceIdx + 1 : reviewedInSession) / totalInSession) * 100))
      : 100;

  // Auto-pronounce when advancing to a new card
  useEffect(() => {
    if (!current || !autoPlay) return;
    if (lastSpokenIdRef.current === current.id) return;
    lastSpokenIdRef.current = current.id;
    speakText(current.text, current.language_code, ttsRate);
  }, [current, autoPlay, ttsRate]);

  const handleRate = useCallback(
    async (rating: ReviewRating) => {
      if (!current) return;
      setRevealed(false);
      setDragX(0);
      setDragY(0);
      setIsDragging(false);
      setReviewedInSession((c) => c + 1);
      if (practiceAll) {
        setPracticeIdx((idx) => idx + 1);
      }
      await onRate(current, rating);
    },
    [current, practiceAll, onRate]
  );

  // Keyboard shortcuts (Space: flip, 1/2/3/4: rate, R: replay audio, Esc: exit)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onExit();
        return;
      }
      if (!current) return;
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        if (!revealed) {
          setRevealed(true);
          speakText(current.text, current.language_code, ttsRate);
        } else {
          speakText(current.text, current.language_code, ttsRate);
        }
      } else if (e.key.toLowerCase() === 'r') {
        speakText(current.text, current.language_code, ttsRate);
      } else if (revealed) {
        if (e.key === '1') handleRate('again');
        else if (e.key === '2') handleRate('hard');
        else if (e.key === '3') handleRate('good');
        else if (e.key === '4') handleRate('easy');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current, revealed, ttsRate, handleRate, onExit]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!current) return;
    const t = e.touches[0];
    startPosRef.current = { x: t.clientX, y: t.clientY };
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!startPosRef.current || !revealed) return;
    const t = e.touches[0];
    const dx = t.clientX - startPosRef.current.x;
    const dy = t.clientY - startPosRef.current.y;
    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
      setDragX(dx);
      setDragY(dy * 0.2);
    }
  };

  const handleTouchEnd = () => {
    if (!startPosRef.current) return;
    startPosRef.current = null;
    setIsDragging(false);

    if (revealed) {
      if (dragX > 90) {
        handleRate('good');
        return;
      }
      if (dragX < -90) {
        handleRate('again');
        return;
      }
    }
    setDragX(0);
    setDragY(0);
  };

  const swipeIntent = dragX > 35 ? 'good' : dragX < -35 ? 'again' : null;
  const ytUrl = current ? buildYouTubeTimestampUrl(current.video_id, current.timestamp_sec) : '';

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-slate-100 overscroll-contain">
      {/* Top Safe-Area Bar */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/95 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button
          onClick={onExit}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-bold text-slate-200 active:scale-95 hover:border-slate-500"
          aria-label="Thoát chế độ Flashcard"
        >
          <X className="h-4 w-4" /> Thoát
        </button>

        <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
          <div className="text-xs font-bold text-white">
            Flashcard {practiceAll ? `(${Math.min(practiceIdx + 1, queue.length)}/${queue.length})` : `· Còn ${dueQueue.length}`}
          </div>
          <div className="h-1.5 w-full max-w-[150px] overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-violet-500 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setAutoPlay((v) => !v)}
            className={`flex h-11 w-11 items-center justify-center rounded-xl border text-xs font-bold ${
              autoPlay
                ? 'border-violet-500/50 bg-violet-600/20 text-violet-300'
                : 'border-slate-700 bg-slate-950 text-slate-500'
            }`}
            title={autoPlay ? 'Đang bật tự động đọc thẻ mới' : 'Đã tắt tự động đọc'}
            aria-label="Bật tắt tự động đọc"
          >
            {autoPlay ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            onClick={onToggleTtsRate}
            className="flex min-h-[44px] items-center rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs font-bold text-slate-200"
            title="Đổi tốc độ đọc"
          >
            {ttsRate}x
          </button>
        </div>
      </header>

      {/* Main Card Area */}
      <main className="ios-scroll mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col justify-center overflow-hidden px-4 py-5">
        {!current ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center">
            <CheckCircle2 className="h-14 w-14 text-emerald-400" />
            <h2 className="mt-4 text-xl font-bold text-white">Đã hoàn thành tất cả thẻ đến hạn!</h2>
            <p className="mt-2 max-w-sm text-sm text-slate-400">
              Bạn đã ôn xong các thẻ đến hạn của ngôn ngữ <strong>{studyLang.toUpperCase()}</strong>.
            </p>
            <div className="mt-6 flex w-full max-w-xs flex-col gap-2.5">
              {langItems.length > 0 && (
                <button
                  onClick={() => {
                    setPracticeAll(true);
                    setPracticeIdx(0);
                    setRevealed(false);
                  }}
                  className="min-h-[48px] w-full rounded-2xl bg-violet-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-violet-600/25 hover:bg-violet-500"
                >
                  Ôn tự do tất cả ({langItems.length} từ)
                </button>
              )}
              <button
                onClick={onExit}
                className="min-h-[48px] w-full rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-slate-800"
              >
                Quay lại trang Ôn tập
              </button>
            </div>
          </div>
        ) : (
          <div className="relative">
            <div
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onClick={() => {
                if (Math.abs(dragX) < 8 && !revealed) {
                  setRevealed(true);
                  speakText(current.text, current.language_code, ttsRate);
                }
              }}
              style={{
                transform: `translate3d(${dragX}px, ${dragY}px, 0) rotate(${dragX * 0.04}deg)`,
                transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className={`relative flex min-h-[360px] select-none flex-col justify-between rounded-3xl border bg-slate-900/95 p-6 shadow-2xl ${
                swipeIntent === 'good'
                  ? 'border-emerald-400 ring-2 ring-emerald-500/40'
                  : swipeIntent === 'again'
                    ? 'border-rose-400 ring-2 ring-rose-500/40'
                    : 'border-slate-800'
              }`}
            >
              {/* Swipe Stamp Overlays */}
              {swipeIntent === 'good' && (
                <div className="pointer-events-none absolute left-5 top-5 z-10 -rotate-12 rounded-xl border-2 border-emerald-400 bg-emerald-500/20 px-3 py-1 text-sm font-black uppercase tracking-wider text-emerald-300">
                  ✓ TỐT (NHỚ)
                </div>
              )}
              {swipeIntent === 'again' && (
                <div className="pointer-events-none absolute right-5 top-5 z-10 rotate-12 rounded-xl border-2 border-rose-400 bg-rose-500/20 px-3 py-1 text-sm font-black uppercase tracking-wider text-rose-300">
                  ✕ QUÊN
                </div>
              )}

              <div className="flex items-center justify-between">
                <span className="rounded-full bg-violet-600/20 px-3 py-1 text-xs font-semibold text-violet-300">
                  {current.item_type === 'phrase' ? '★ Saved Phrase' : '📖 Saved Word'}
                </span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    speakText(current.text, current.language_code, ttsRate);
                  }}
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-violet-600 text-white shadow-lg shadow-violet-600/30 active:scale-95 hover:bg-violet-500"
                  title="Nghe phát âm (Phím R)"
                  aria-label="Nghe phát âm"
                >
                  <Volume2 className="h-5 w-5" />
                </button>
              </div>

              <div className="my-5 space-y-3 text-center">
                {current.screenshot_url && (
                  <img
                    src={current.screenshot_url}
                    alt="Context"
                    className="mx-auto max-h-36 rounded-2xl border border-slate-800 object-cover"
                  />
                )}
                <div className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                  {current.text}
                </div>
                {current.phonetic && <div className="text-base text-violet-300">{current.phonetic}</div>}
                {current.context_sentence && current.item_type === 'word' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      speakText(current.context_sentence, current.language_code, ttsRate);
                    }}
                    className="w-full rounded-2xl bg-slate-950/80 p-3.5 text-sm leading-relaxed text-slate-300 hover:bg-slate-950"
                    title="Bấm để nghe cả câu ngữ cảnh"
                  >
                    “{current.context_sentence}”
                  </button>
                )}
              </div>

              {revealed ? (
                <div className="space-y-2 border-t border-slate-800 pt-4 text-center">
                  <div className="text-2xl font-bold text-emerald-300">
                    {current.translation || 'Chưa có bản dịch'}
                  </div>
                  {current.context_translation && (
                    <p className="text-sm text-slate-300">{current.context_translation}</p>
                  )}
                  {current.notes && <p className="text-xs italic text-slate-400">Ghi chú: {current.notes}</p>}
                  {ytUrl && (
                    <a
                      href={ytUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 pt-1 text-xs font-medium text-violet-400 hover:underline"
                    >
                      Xem lại đoạn video YouTube <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  <div className="pt-1 text-[11px] text-slate-500">
                    ← Vuốt trái: Quên &nbsp;•&nbsp; Vuốt phải: Tốt →
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-center gap-1.5 border-t border-slate-800/80 pt-4 text-xs font-medium text-slate-500">
                  <RotateCcw className="h-3.5 w-3.5" /> Chạm vào thẻ (hoặc Space) để lật xem đáp án
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Bottom Safe-Area Action Bar */}
      {current && (
        <footer className="ios-bottom-nav shrink-0 border-t border-slate-800/80 bg-slate-900 px-4 pt-3">
          <div className="mx-auto max-w-xl">
            {!revealed ? (
              <button
                onClick={() => {
                  speakText(current.text, current.language_code, ttsRate);
                  setRevealed(true);
                }}
                className="min-h-[52px] w-full rounded-2xl bg-violet-600 py-3.5 text-base font-bold text-white shadow-lg shadow-violet-600/25 active:scale-[0.98] hover:bg-violet-500"
              >
                Hiện đáp án
              </button>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                <button
                  onClick={() => handleRate('again')}
                  className="min-h-[56px] rounded-2xl border border-rose-500/40 bg-rose-500/15 py-2.5 text-xs font-bold text-rose-300 active:scale-95 hover:bg-rose-500/25"
                >
                  Quên
                  <br />
                  <span className="font-normal opacity-80">{formatIntervalLabel(current, 'again')}</span>
                </button>
                <button
                  onClick={() => handleRate('hard')}
                  className="min-h-[56px] rounded-2xl border border-amber-500/40 bg-amber-500/15 py-2.5 text-xs font-bold text-amber-300 active:scale-95 hover:bg-amber-500/25"
                >
                  Khó
                  <br />
                  <span className="font-normal opacity-80">{formatIntervalLabel(current, 'hard')}</span>
                </button>
                <button
                  onClick={() => handleRate('good')}
                  className="min-h-[56px] rounded-2xl border border-emerald-500/40 bg-emerald-500/15 py-2.5 text-xs font-bold text-emerald-300 active:scale-95 hover:bg-emerald-500/25"
                >
                  Tốt
                  <br />
                  <span className="font-normal opacity-80">{formatIntervalLabel(current, 'good')}</span>
                </button>
                <button
                  onClick={() => handleRate('easy')}
                  className="min-h-[56px] rounded-2xl border border-sky-500/40 bg-sky-500/15 py-2.5 text-xs font-bold text-sky-300 active:scale-95 hover:bg-sky-500/25"
                >
                  Dễ
                  <br />
                  <span className="font-normal opacity-80">{formatIntervalLabel(current, 'easy')}</span>
                </button>
              </div>
            )}
          </div>
        </footer>
      )}
    </div>
  );
};
