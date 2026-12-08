import React, { useMemo, useState } from 'react';
import {
  buildYouTubeTimestampUrl,
  calculateNextReview,
  isDueForReview,
  speakText,
  type LanguageCode,
  type ReviewRating,
  type SavedItem,
} from '@openlang/shared';
import { CheckCircle2, ExternalLink, Flame, Headphones, Layers, RotateCcw, Volume2 } from 'lucide-react';
import { getFrequencyList } from '../data/frequencyWords';
import type { StudyStats } from '../store/useAppStore';

interface ReviewPageProps {
  studyLang: LanguageCode;
  ttsRate: number;
  items: SavedItem[];
  studyStats: StudyStats;
  onRate: (item: SavedItem, rating: ReviewRating) => Promise<void>;
}

type DrillMode = 'flashcard' | 'cloze';

function formatIntervalLabel(item: SavedItem, rating: ReviewRating): string {
  if (rating === 'again') return '10 phút';
  const { srs_interval: days } = calculateNextReview(item, rating);
  if (days < 30) return `${days} ngày`;
  const months = Math.round((days / 30) * 10) / 10;
  return `${months} tháng`;
}

function maskTargetInSentence(sentence: string, target: string): string {
  if (!sentence || !target) return sentence;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, 'gi');
  if (regex.test(sentence)) {
    return sentence.replace(regex, '______');
  }
  return sentence;
}

export const ReviewPage: React.FC<ReviewPageProps> = ({
  studyLang,
  ttsRate,
  items,
  studyStats,
  onRate,
}) => {
  const [mode, setMode] = useState<DrillMode>('flashcard');
  const [revealed, setRevealed] = useState(false);
  const [typedAnswer, setTypedAnswer] = useState('');
  const [clozeResult, setClozeResult] = useState<'idle' | 'correct' | 'wrong'>('idle');

  const langItems = useMemo(
    () => items.filter((i) => i.language_code === studyLang),
    [items, studyLang]
  );

  const knownCount = useMemo(() => langItems.filter((i) => i.stage === 'known').length, [langItems]);
  const learningCount = useMemo(() => langItems.filter((i) => i.stage === 'learning').length, [langItems]);

  const dueQueue = useMemo(() => {
    return langItems
      .filter((i) => isDueForReview(i))
      .sort((a, b) => new Date(a.next_review_at).getTime() - new Date(b.next_review_at).getTime());
  }, [langItems]);

  const current = dueQueue[0] || null;

  // Build 4 deterministic multiple-choice options for Cloze Listening mode
  const clozeOptions = useMemo(() => {
    if (!current) return [];
    const pool = getFrequencyList(studyLang)
      .map((w) => w.word)
      .filter((w) => w.toLowerCase() !== current.text.toLowerCase());

    // Deterministic pseudo-shuffle seeded by current item id
    let seed = 0;
    for (let i = 0; i < current.id.length; i++) seed = (seed * 31 + current.id.charCodeAt(i)) % 997;

    const distractors: string[] = [];
    for (let i = 0; i < pool.length && distractors.length < 3; i++) {
      const candidate = pool[(seed + i * 7) % pool.length];
      if (!distractors.includes(candidate)) distractors.push(candidate);
    }

    const opts = [current.text, ...distractors];
    // Deterministic position shuffle
    return opts.sort((a, b) => {
      const ha = (a.charCodeAt(0) + seed) % 17;
      const hb = (b.charCodeAt(0) + seed) % 17;
      return ha - hb;
    });
  }, [current, studyLang]);

  const maxBar = Math.max(5, ...studyStats.last7Days.map((d) => d.count));

  const handleRate = async (rating: ReviewRating) => {
    if (!current) return;
    setRevealed(false);
    setTypedAnswer('');
    setClozeResult('idle');
    await onRate(current, rating);
  };

  const checkClozeAnswer = (answer: string) => {
    if (!current || clozeResult !== 'idle') return;
    const isCorrect = answer.trim().toLowerCase() === current.text.trim().toLowerCase();
    setClozeResult(isCorrect ? 'correct' : 'wrong');
    speakText(current.context_sentence || current.text, current.language_code, ttsRate);
  };

  const ytUrl = current ? buildYouTubeTimestampUrl(current.video_id, current.timestamp_sec) : '';

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 overflow-y-auto p-4 pb-24 md:py-6">
      {/* Streak + 7-Day Activity & Vocab Stats Card */}
      <div className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:grid-cols-2">
        <div className="flex items-center justify-between sm:flex-col sm:items-start sm:justify-center sm:gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
              <Flame className="h-5 w-5" />
            </div>
            <div>
              <div className="text-lg font-extrabold text-white">
                {studyStats.streakDays} ngày Streak
              </div>
              <div className="text-xs text-slate-400">
                Hôm nay: <strong className="text-violet-300">{studyStats.reviewedToday}</strong> thẻ
              </div>
            </div>
          </div>

          <div className="flex gap-2 text-xs">
            <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-300">
              Known: {knownCount}
            </span>
            <span className="rounded-lg bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-300">
              Learning: {learningCount}
            </span>
          </div>
        </div>

        {/* 7-Day Mini Bar Chart */}
        <div className="flex items-end justify-between gap-1.5 rounded-xl bg-slate-950/60 px-3 py-2.5">
          {studyStats.last7Days.map((day) => {
            const pct = Math.max(8, Math.round((day.count / maxBar) * 100));
            return (
              <div key={day.date} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-[10px] font-semibold text-slate-400">{day.count || ''}</span>
                <div className="flex h-12 w-full items-end justify-center">
                  <div
                    className={`w-full max-w-[20px] rounded-t-md transition-all ${
                      day.count > 0 ? 'bg-violet-500' : 'bg-slate-800'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <span className="text-[10px] text-slate-500">{day.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex rounded-xl border border-slate-800 bg-slate-900 p-1">
          <button
            onClick={() => {
              setMode('flashcard');
              setRevealed(false);
              setClozeResult('idle');
            }}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              mode === 'flashcard' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" /> Flashcard
          </button>
          <button
            onClick={() => {
              setMode('cloze');
              setRevealed(false);
              setClozeResult('idle');
              setTypedAnswer('');
            }}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              mode === 'cloze' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Headphones className="h-3.5 w-3.5" /> Nghe & Điền từ
          </button>
        </div>

        <span className="text-xs text-slate-400">
          Đến hạn: <strong className="text-violet-300">{dueQueue.length}</strong>
        </span>
      </div>

      {/* Empty Queue State */}
      {!current ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-3xl border border-dashed border-slate-800 p-10 text-center">
          <CheckCircle2 className="h-14 w-14 text-emerald-400" />
          <h2 className="mt-4 text-xl font-bold text-white">Hoàn thành mục tiêu hôm nay!</h2>
          <p className="mt-2 max-w-sm text-sm text-slate-400">
            Không còn thẻ nào đến hạn ôn tập cho ngôn ngữ <strong>{studyLang.toUpperCase()}</strong>. Hãy xem thêm video YouTube hoặc thêm từ mới từ tab <strong>All Words</strong>!
          </p>
        </div>
      ) : mode === 'flashcard' ? (
        /* ==================== FLASHCARD MODE ==================== */
        <>
          <div
            onClick={() => !revealed && setRevealed(true)}
            className="flex flex-1 flex-col justify-between rounded-3xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl transition active:scale-[0.99]"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-violet-600/20 px-3 py-1 text-xs font-semibold text-violet-300">
                {current.item_type === 'phrase' ? '★ Saved Phrase' : '📖 Saved Word'}
              </span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  speakText(current.text, current.language_code, ttsRate);
                }}
                className="rounded-full bg-violet-600 p-3 text-white shadow-lg shadow-violet-600/30 hover:bg-violet-500"
                title="Nghe phát âm"
              >
                <Volume2 className="h-5 w-5" />
              </button>
            </div>

            <div className="my-6 space-y-3 text-center">
              {current.screenshot_url && (
                <img
                  src={current.screenshot_url}
                  alt="Context"
                  className="mx-auto max-h-44 rounded-2xl border border-slate-800 object-cover"
                />
              )}
              <div className="text-2xl font-bold text-white sm:text-3xl">{current.text}</div>
              {current.phonetic && <div className="text-sm text-violet-300">{current.phonetic}</div>}
              {current.context_sentence && current.item_type === 'word' && (
                <p className="rounded-xl bg-slate-950/70 p-3 text-sm text-slate-300">
                  “{current.context_sentence}”
                </p>
              )}
            </div>

            {revealed ? (
              <div className="space-y-2 border-t border-slate-800 pt-4 text-center">
                <div className="text-xl font-bold text-emerald-300">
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
                    className="inline-flex items-center gap-1 pt-1 text-xs text-violet-400 hover:underline"
                  >
                    Xem lại đoạn video YouTube <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-center gap-1.5 border-t border-slate-800/80 pt-4 text-xs font-medium text-slate-500">
                <RotateCcw className="h-3.5 w-3.5" /> Chạm vào thẻ để xem nghĩa tiếng Việt
              </div>
            )}
          </div>

          {!revealed ? (
            <button
              onClick={() => {
                speakText(current.text, current.language_code, ttsRate);
                setRevealed(true);
              }}
              className="w-full rounded-2xl bg-violet-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-violet-600/25 hover:bg-violet-500"
            >
              Hiện đáp án
            </button>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              <button
                onClick={() => handleRate('again')}
                className="rounded-2xl border border-rose-500/40 bg-rose-500/15 py-3 text-xs font-bold text-rose-300 hover:bg-rose-500/25"
              >
                Quên<br /><span className="font-normal opacity-80">{formatIntervalLabel(current, 'again')}</span>
              </button>
              <button
                onClick={() => handleRate('hard')}
                className="rounded-2xl border border-amber-500/40 bg-amber-500/15 py-3 text-xs font-bold text-amber-300 hover:bg-amber-500/25"
              >
                Khó<br /><span className="font-normal opacity-80">{formatIntervalLabel(current, 'hard')}</span>
              </button>
              <button
                onClick={() => handleRate('good')}
                className="rounded-2xl border border-emerald-500/40 bg-emerald-500/15 py-3 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
              >
                Nhớ<br /><span className="font-normal opacity-80">{formatIntervalLabel(current, 'good')}</span>
              </button>
              <button
                onClick={() => handleRate('easy')}
                className="rounded-2xl border border-sky-500/40 bg-sky-500/15 py-3 text-xs font-bold text-sky-300 hover:bg-sky-500/25"
              >
                Rất dễ<br /><span className="font-normal opacity-80">{formatIntervalLabel(current, 'easy')}</span>
              </button>
            </div>
          )}
        </>
      ) : (
        /* ==================== CLOZE LISTENING MODE (PhrasePump) ==================== */
        <div className="flex flex-1 flex-col justify-between gap-4 rounded-3xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-sky-500/20 px-3 py-1 text-xs font-semibold text-sky-300">
              🎧 Nghe & Điền từ (PhrasePump)
            </span>
            <button
              onClick={() =>
                speakText(current.context_sentence || current.text, current.language_code, ttsRate)
              }
              className="flex items-center gap-1.5 rounded-full bg-violet-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-violet-500"
            >
              <Volume2 className="h-4 w-4" /> Nghe câu
            </button>
          </div>

          <div className="space-y-3 text-center">
            <p className="text-lg font-semibold leading-relaxed text-white sm:text-xl">
              {current.context_sentence && current.item_type === 'word'
                ? clozeResult === 'idle'
                  ? maskTargetInSentence(current.context_sentence, current.text)
                  : current.context_sentence
                : clozeResult === 'idle'
                  ? 'Nghe phát âm và chọn từ/cụm từ đúng bên dưới'
                  : current.text}
            </p>
            <p className="text-sm text-emerald-300">
              Gợi ý nghĩa: <strong>{current.translation || current.context_translation || '—'}</strong>
            </p>
          </div>

          {clozeResult === 'idle' ? (
            <div className="space-y-3">
              {/* 4-Choice Buttons (1-hand mobile friendly) */}
              <div className="grid grid-cols-2 gap-2">
                {clozeOptions.map((opt) => (
                  <button
                    key={opt}
                    onClick={() => checkClozeAnswer(opt)}
                    className="rounded-2xl border border-slate-700 bg-slate-950 px-3 py-3 text-sm font-semibold text-slate-100 transition hover:border-violet-500 hover:bg-violet-600/15"
                  >
                    {opt}
                  </button>
                ))}
              </div>

              {/* Or Type Answer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (typedAnswer.trim()) checkClozeAnswer(typedAnswer);
                }}
                className="flex gap-2"
              >
                <input
                  value={typedAnswer}
                  onChange={(e) => setTypedAnswer(e.target.value)}
                  placeholder="Hoặc tự gõ đáp án tại đây..."
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-violet-500"
                >
                  Kiểm tra
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-3">
              <div
                className={`rounded-2xl border p-4 text-center text-sm font-bold ${
                  clozeResult === 'correct'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                }`}
              >
                {clozeResult === 'correct'
                  ? `✓ Chính xác! "${current.text}" (${current.translation})`
                  : `✕ Chưa đúng — Đáp án là: "${current.text}" (${current.translation})`}
              </div>

              <button
                onClick={() => handleRate(clozeResult === 'correct' ? 'good' : 'again')}
                className="w-full rounded-2xl bg-violet-600 py-3.5 text-sm font-bold text-white hover:bg-violet-500"
              >
                Câu tiếp theo →
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
