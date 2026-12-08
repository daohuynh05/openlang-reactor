import React, { useMemo, useState } from 'react';
import {
  callGeminiPrompt,
  isDueForReview,
  lemmatizeWord,
  speakText,
  tokenizeText,
  type LanguageCode,
  type ReviewRating,
  type SavedItem,
} from '@openlang/shared';
import {
  CheckCircle2,
  ChevronRight,
  Flame,
  Headphones,
  Layers,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  Volume2,
  X,
} from 'lucide-react';
import { getFrequencyList } from '../data/frequencyWords';
import type { StudyStats } from '../store/useAppStore';

interface ReviewPageProps {
  studyLang: LanguageCode;
  ttsRate: number;
  geminiApiKey: string;
  accessToken?: string;
  items: SavedItem[];
  studyStats: StudyStats;
  onRate: (item: SavedItem, rating: ReviewRating) => Promise<void>;
  onOpenFlashcards: () => void;
}

type FullscreenMode = null | 'cloze' | 'shadowing' | 'chat';

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function scoreShadowing(target: string, spoken: string, lang: LanguageCode) {
  const targetTokens = tokenizeText(target, lang).filter((t) => t.isWord);
  const spokenTokens = tokenizeText(spoken, lang).filter((t) => t.isWord);
  const spokenSet = new Set(spokenTokens.map((t) => t.text.toLowerCase()));
  const spokenLemmas = new Set(spokenTokens.map((t) => t.lemma.toLowerCase()));

  let matched = 0;
  const results = targetTokens.map((t) => {
    const ok =
      spokenSet.has(t.text.toLowerCase()) ||
      (Boolean(t.lemma) && spokenLemmas.has(t.lemma.toLowerCase()));
    if (ok) matched += 1;
    return { text: t.text, ok };
  });

  const score = targetTokens.length > 0 ? Math.round((matched / targetTokens.length) * 100) : 0;
  return { results, score };
}

function maskTargetInSentence(sentence: string, target: string): string {
  if (!sentence || !target) return sentence;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, 'gi');
  return regex.test(sentence) ? sentence.replace(regex, '______') : sentence;
}

export const ReviewPage: React.FC<ReviewPageProps> = ({
  studyLang,
  ttsRate,
  geminiApiKey,
  accessToken,
  items,
  studyStats,
  onRate,
  onOpenFlashcards,
}) => {
  const [activeMode, setActiveMode] = useState<FullscreenMode>(null);
  const [typedAnswer, setTypedAnswer] = useState('');
  const [clozeResult, setClozeResult] = useState<'idle' | 'correct' | 'wrong'>('idle');

  const [listening, setListening] = useState(false);
  const [spokenText, setSpokenText] = useState('');
  const [speechError, setSpeechError] = useState('');

  const [chatMessages, setChatMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [usedLemmas, setUsedLemmas] = useState<Set<string>>(new Set());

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

  const missionWords = useMemo(() => {
    const learning = langItems.filter((i) => i.item_type === 'word' && i.stage === 'learning');
    const source = learning.length > 0 ? learning : langItems.filter((i) => i.item_type === 'word');
    return source.slice(0, 5);
  }, [langItems]);

  const clozeOptions = useMemo(() => {
    if (!current) return [];
    const pool = getFrequencyList(studyLang)
      .map((w) => w.word)
      .filter((w) => w.toLowerCase() !== current.text.toLowerCase());

    let seed = 0;
    for (let i = 0; i < current.id.length; i++) seed = (seed * 31 + current.id.charCodeAt(i)) % 997;

    const distractors: string[] = [];
    for (let i = 0; i < pool.length && distractors.length < 3; i++) {
      const candidate = pool[(seed + i * 7) % pool.length];
      if (!distractors.includes(candidate)) distractors.push(candidate);
    }

    return [current.text, ...distractors].sort((a, b) => {
      const ha = (a.charCodeAt(0) + seed) % 17;
      const hb = (b.charCodeAt(0) + seed) % 17;
      return ha - hb;
    });
  }, [current, studyLang]);

  const maxBar = Math.max(5, ...studyStats.last7Days.map((d) => d.count));

  const handleRate = async (rating: ReviewRating) => {
    if (!current) return;
    setTypedAnswer('');
    setClozeResult('idle');
    setSpokenText('');
    setSpeechError('');
    await onRate(current, rating);
  };

  const checkClozeAnswer = (answer: string) => {
    if (!current || clozeResult !== 'idle') return;
    const isCorrect = answer.trim().toLowerCase() === current.text.trim().toLowerCase();
    setClozeResult(isCorrect ? 'correct' : 'wrong');
    speakText(current.context_sentence || current.text, current.language_code, ttsRate);
  };

  const startShadowingMic = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechError('Trình duyệt hiện tại chưa hỗ trợ nhận diện giọng nói (hãy dùng Chrome hoặc Safari iOS mới nhất).');
      return;
    }
    setSpeechError('');
    setSpokenText('');
    const rec = new Ctor();
    rec.lang = studyLang === 'zh' ? 'zh-CN' : 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      setSpokenText(transcript);
    };
    rec.onerror = (ev) => {
      setSpeechError(`Lỗi mic: ${ev.error}. Hãy kiểm tra quyền micro của trình duyệt.`);
      setListening(false);
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const sendAiChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || chatLoading) return;

    const userTokens = tokenizeText(text, studyLang).filter((t) => t.isWord);
    const nextUsed = new Set(usedLemmas);
    for (const mw of missionWords) {
      if (
        text.toLowerCase().includes(mw.text.toLowerCase()) ||
        userTokens.some((t) => t.lemma.toLowerCase() === lemmatizeWord(mw.text, studyLang).toLowerCase())
      ) {
        nextUsed.add(mw.lemma);
      }
    }
    setUsedLemmas(nextUsed);

    const nextHistory: ChatMsg[] = [...chatMessages, { role: 'user', text }];
    setChatMessages(nextHistory);
    setChatInput('');

    if (!geminiApiKey.trim() && !accessToken?.trim()) {
      setChatMessages([
        ...nextHistory,
        {
          role: 'assistant',
          text: 'Hãy đăng nhập tài khoản để dùng AI miễn phí có sẵn (hoặc nhập Gemini API Key riêng trong Cài đặt)!',
        },
      ]);
      return;
    }

    setChatLoading(true);
    try {
      const targetList = missionWords.map((w) => `"${w.text}" (${w.translation})`).join(', ');
      const langName = studyLang === 'zh' ? 'Chinese (with Pinyin)' : 'English';
      const systemPrompt = [
        `You are a friendly ${langName} conversation partner helping a Vietnamese learner practice these target words: ${targetList || 'general conversation'}.`,
        `1. Reply naturally in 1-2 short ${langName} sentences and ask a follow-up question that nudges them to use one of the remaining target words.`,
        `2. On a new line starting with "💡 Góp ý:", briefly correct any grammar mistake in their message in Vietnamese (or praise if natural).`,
      ].join('\n');

      const transcript = nextHistory
        .slice(-8)
        .map((m) => `${m.role === 'user' ? 'Learner' : 'Tutor'}: ${m.text}`)
        .join('\n');

      const reply =
        (await callGeminiPrompt(`${systemPrompt}\n\n${transcript}\nTutor:`, {
          apiKey: geminiApiKey,
          accessToken,
        })) || 'Không có phản hồi từ AI.';
      setChatMessages([...nextHistory, { role: 'assistant', text: reply }]);
    } catch (err) {
      setChatMessages([
        ...nextHistory,
        { role: 'assistant', text: `Lỗi gọi Gemini: ${err instanceof Error ? err.message : String(err)}` },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  // Full-Screen Session Overlay for Cloze / Shadowing / AI Chat
  if (activeMode !== null) {
    const modeTitle =
      activeMode === 'cloze'
        ? '🎧 Nghe & Điền từ'
        : activeMode === 'shadowing'
          ? '🎙️ Luyện nói Shadowing'
          : '💬 AI Chat ép dùng từ';

    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-slate-100 overscroll-contain">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-800/80 bg-slate-900/90 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button
            onClick={() => setActiveMode(null)}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-bold text-slate-200 active:scale-95 hover:border-slate-500"
            aria-label="Thoát chế độ ôn tập"
          >
            <X className="h-4 w-4" /> Thoát
          </button>
          <div className="truncate text-sm font-bold text-white">{modeTitle}</div>
          <span className="rounded-lg bg-slate-950 px-2.5 py-1 text-xs font-semibold text-violet-300">
            {activeMode === 'chat' ? `${usedLemmas.size}/${missionWords.length}` : `Còn ${dueQueue.length}`}
          </span>
        </header>

        <main className="ios-scroll mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col overflow-y-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {activeMode === 'chat' ? (
            <div className="flex flex-1 flex-col gap-3 rounded-3xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5">
              <div className="space-y-2 border-b border-slate-800 pb-3">
                <div className="text-xs font-bold uppercase tracking-wider text-violet-300">
                  🎯 Nhiệm vụ: Đặt câu dùng các từ đang học sau
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {missionWords.length === 0 ? (
                    <span className="text-xs text-slate-400">Chưa có từ nào — bạn vẫn có thể chat tự do!</span>
                  ) : (
                    missionWords.map((w) => {
                      const done = usedLemmas.has(w.lemma);
                      return (
                        <span
                          key={w.id}
                          className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                            done
                              ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 line-through'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                          }`}
                        >
                          {done ? '✓ ' : ''}
                          {w.text}
                        </span>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="ios-scroll flex-1 space-y-2.5 overflow-y-auto py-1">
                {chatMessages.length === 0 && (
                  <div className="rounded-2xl bg-slate-950/70 p-4 text-xs leading-relaxed text-slate-400">
                    Gõ 1 câu bất kỳ bằng <strong>{studyLang === 'zh' ? 'tiếng Trung' : 'tiếng Anh'}</strong> (lồng 1 từ mục tiêu ở trên) — AI sẽ trò chuyện tiếp và sửa ngữ pháp ngắn gọn!
                  </div>
                )}
                {chatMessages.map((m, idx) => (
                  <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-violet-600 text-white'
                          : 'border border-slate-800 bg-slate-950 text-slate-200'
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                ))}
                {chatLoading && <div className="text-xs text-slate-400">AI đang phản hồi...</div>}
              </div>

              <form onSubmit={sendAiChat} className="flex gap-2 pt-2">
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={studyLang === 'zh' ? 'Nhập câu tiếng Trung...' : 'Write a sentence...'}
                  className="min-h-[46px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-base text-white focus:border-violet-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={chatLoading}
                  className="flex min-h-[46px] min-w-[48px] items-center justify-center rounded-xl bg-violet-600 px-4 text-white hover:bg-violet-500 disabled:opacity-50"
                  aria-label="Gửi tin nhắn"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          ) : !current ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-3xl border border-dashed border-slate-800 p-8 text-center">
              <CheckCircle2 className="h-14 w-14 text-emerald-400" />
              <h2 className="mt-4 text-xl font-bold text-white">Hoàn thành mục tiêu hôm nay!</h2>
              <p className="mt-2 max-w-sm text-sm text-slate-400">
                Không còn thẻ nào đến hạn ôn tập cho ngôn ngữ <strong>{studyLang.toUpperCase()}</strong>.
              </p>
              <button
                onClick={() => setActiveMode(null)}
                className="mt-6 min-h-[48px] rounded-2xl bg-violet-600 px-6 py-3 text-sm font-bold text-white hover:bg-violet-500"
              >
                Quay lại trang Ôn tập
              </button>
            </div>
          ) : activeMode === 'shadowing' ? (
            (() => {
              const targetSentence = current.context_sentence || current.text;
              const scored = spokenText ? scoreShadowing(targetSentence, spokenText, current.language_code) : null;
              return (
                <div className="flex flex-1 flex-col justify-between gap-4 rounded-3xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl">
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-rose-500/20 px-3 py-1 text-xs font-semibold text-rose-300">
                      Chấm điểm phát âm
                    </span>
                    <button
                      onClick={() => speakText(targetSentence, current.language_code, ttsRate)}
                      className="flex min-h-[44px] items-center gap-1.5 rounded-full bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-500"
                    >
                      <Volume2 className="h-4 w-4" /> Nghe mẫu
                    </button>
                  </div>

                  <div className="space-y-3 text-center">
                    <p className="text-xl font-bold leading-relaxed text-white sm:text-2xl">
                      {scored ? (
                        <span className="flex flex-wrap justify-center gap-x-1.5 gap-y-1">
                          {scored.results.map((r, i) => (
                            <span key={i} className={r.ok ? 'text-emerald-400' : 'text-rose-400 underline'}>
                              {r.text}
                            </span>
                          ))}
                        </span>
                      ) : (
                        targetSentence
                      )}
                    </p>
                    <p className="text-sm text-slate-400">{current.context_translation || current.translation}</p>

                    {scored && (
                      <div className="mx-auto inline-flex items-center gap-2 rounded-2xl border border-slate-700 bg-slate-950 px-4 py-2 text-sm">
                        <span>Độ khớp phát âm:</span>
                        <strong
                          className={
                            scored.score >= 80
                              ? 'text-emerald-400'
                              : scored.score >= 50
                                ? 'text-amber-300'
                                : 'text-rose-400'
                          }
                        >
                          {scored.score}%
                        </strong>
                      </div>
                    )}

                    {spokenText && (
                      <p className="text-xs text-slate-500">
                        Máy nghe được: <span className="italic text-slate-300">“{spokenText}”</span>
                      </p>
                    )}

                    {speechError && (
                      <p className="rounded-xl bg-rose-500/10 p-2.5 text-xs text-rose-300">{speechError}</p>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <button
                      onClick={startShadowingMic}
                      disabled={listening}
                      className={`flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-bold text-white transition ${
                        listening ? 'animate-pulse bg-rose-600' : 'bg-violet-600 hover:bg-violet-500'
                      }`}
                    >
                      {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                      {listening ? 'Đang nghe bạn đọc...' : 'Bấm để đọc theo câu trên'}
                    </button>

                    {scored && (
                      <button
                        onClick={() => handleRate(scored.score >= 75 ? 'good' : 'again')}
                        className="min-h-[48px] w-full rounded-2xl border border-emerald-500/40 bg-emerald-500/15 py-3 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
                      >
                        Lưu kết quả & sang câu tiếp theo →
                      </button>
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="flex flex-1 flex-col justify-between gap-4 rounded-3xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-sky-500/20 px-3 py-1 text-xs font-semibold text-sky-300">
                  PhrasePump
                </span>
                <button
                  onClick={() =>
                    speakText(current.context_sentence || current.text, current.language_code, ttsRate)
                  }
                  className="flex min-h-[44px] items-center gap-1.5 rounded-full bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-500"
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
                  <div className="grid grid-cols-2 gap-2.5">
                    {clozeOptions.map((opt) => (
                      <button
                        key={opt}
                        onClick={() => checkClozeAnswer(opt)}
                        className="min-h-[48px] rounded-2xl border border-slate-700 bg-slate-950 px-3 py-3 text-sm font-semibold text-slate-100 transition active:scale-95 hover:border-violet-500 hover:bg-violet-600/15"
                      >
                        {opt}
                      </button>
                    ))}
                  </div>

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
                      className="min-h-[46px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-base text-white focus:border-violet-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="min-h-[46px] rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-violet-500"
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
                    className="min-h-[52px] w-full rounded-2xl bg-violet-600 py-3.5 text-sm font-bold text-white hover:bg-violet-500"
                  >
                    Câu tiếp theo →
                  </button>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    );
  }

  // Review Hub Home Screen (Mode Picker -> launches Full-Screen!)
  return (
    <div className="ios-scroll mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 overflow-y-auto p-4 md:py-6">
      {/* Streak + 7-Day Activity & Vocab Stats Card */}
      <div className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:grid-cols-2">
        <div className="flex items-center justify-between sm:flex-col sm:items-start sm:justify-center sm:gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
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

      {/* Mode Selection Hub */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400">
            Chọn chế độ luyện tập (Full màn hình)
          </h2>
          <span className="text-xs text-slate-400">
            Đến hạn: <strong className="text-violet-300">{dueQueue.length}</strong>
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {/* Card 1: Dedicated Flashcard Page */}
          <button
            onClick={onOpenFlashcards}
            className="group flex items-center justify-between gap-3 rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-600/20 via-slate-900 to-slate-900 p-4 text-left shadow-lg transition active:scale-[0.98] hover:border-violet-400"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-600 text-white shadow-lg shadow-violet-600/30">
                <Layers className="h-6 w-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-white">Flashcard SRS</span>
                  {dueQueue.length > 0 && (
                    <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[11px] font-bold text-white">
                      {dueQueue.length}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-400">
                  Lật thẻ nhớ sâu theo thuật toán SM-2
                </p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-violet-300" />
          </button>

          {/* Card 2: Cloze Listening */}
          <button
            onClick={() => {
              setTypedAnswer('');
              setClozeResult('idle');
              setActiveMode('cloze');
            }}
            className="group flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 text-left transition active:scale-[0.98] hover:border-sky-500/50"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-500/20 text-sky-400">
                <Headphones className="h-6 w-6" />
              </div>
              <div>
                <div className="text-base font-bold text-white">Nghe & Điền từ</div>
                <p className="mt-0.5 text-xs text-slate-400">
                  Luyện nghe câu thoại & điền từ còn thiếu
                </p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-sky-300" />
          </button>

          {/* Card 3: Shadowing */}
          <button
            onClick={() => {
              setSpokenText('');
              setSpeechError('');
              setActiveMode('shadowing');
            }}
            className="group flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 text-left transition active:scale-[0.98] hover:border-rose-500/50"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
                <Mic className="h-6 w-6" />
              </div>
              <div>
                <div className="text-base font-bold text-white">Luyện nói Shadowing</div>
                <p className="mt-0.5 text-xs text-slate-400">
                  Đọc nhại theo mẫu & chấm % phát âm
                </p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-rose-300" />
          </button>

          {/* Card 4: AI Active-Use Chat */}
          <button
            onClick={() => setActiveMode('chat')}
            className="group flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 text-left transition active:scale-[0.98] hover:border-emerald-500/50"
          >
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-400">
                <MessageSquare className="h-6 w-6" />
              </div>
              <div>
                <div className="text-base font-bold text-white">AI Chat ép dùng từ</div>
                <p className="mt-0.5 text-xs text-slate-400">
                  Hội thoại trực tiếp & sửa ngữ pháp cùng Gemini
                </p>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-emerald-300" />
          </button>
        </div>
      </div>
    </div>
  );
};
