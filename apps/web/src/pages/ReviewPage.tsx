import React, { useMemo, useState } from 'react';
import {
  buildYouTubeTimestampUrl,
  calculateNextReview,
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
  ExternalLink,
  Flame,
  Headphones,
  Layers,
  MessageSquare,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Volume2,
} from 'lucide-react';
import { getFrequencyList } from '../data/frequencyWords';
import type { StudyStats } from '../store/useAppStore';

interface ReviewPageProps {
  studyLang: LanguageCode;
  ttsRate: number;
  geminiApiKey: string;
  items: SavedItem[];
  studyStats: StudyStats;
  onRate: (item: SavedItem, rating: ReviewRating) => Promise<void>;
}

type DrillMode = 'flashcard' | 'cloze' | 'shadowing' | 'chat';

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
  return regex.test(sentence) ? sentence.replace(regex, '______') : sentence;
}

export const ReviewPage: React.FC<ReviewPageProps> = ({
  studyLang,
  ttsRate,
  geminiApiKey,
  items,
  studyStats,
  onRate,
}) => {
  const [mode, setMode] = useState<DrillMode>('flashcard');
  const [revealed, setRevealed] = useState(false);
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
    setRevealed(false);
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

    if (!geminiApiKey.trim()) {
      setChatMessages([
        ...nextHistory,
        {
          role: 'assistant',
          text: 'Bạn chưa nhập Gemini API Key miễn phí trong mục Cài đặt. Nhập key để AI trò chuyện và sửa lỗi ngữ pháp cho bạn nhé!',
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

      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiApiKey.trim())}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${systemPrompt}\n\n${transcript}\nTutor:` }] }],
        }),
      });
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const reply = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || 'Không có phản hồi từ AI.';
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap rounded-xl border border-slate-800 bg-slate-900 p-1">
          <button
            onClick={() => {
              setMode('flashcard');
              setRevealed(false);
              setClozeResult('idle');
            }}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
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
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              mode === 'cloze' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Headphones className="h-3.5 w-3.5" /> Nghe & Điền
          </button>
          <button
            onClick={() => {
              setMode('shadowing');
              setSpokenText('');
              setSpeechError('');
            }}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              mode === 'shadowing' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Mic className="h-3.5 w-3.5" /> Shadowing
          </button>
          <button
            onClick={() => setMode('chat')}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              mode === 'chat' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" /> AI Chat
          </button>
        </div>

        <span className="text-xs text-slate-400">
          Đến hạn: <strong className="text-violet-300">{dueQueue.length}</strong>
        </span>
      </div>

      {/* Mode 1: AI Active-Use Chat */}
      {mode === 'chat' ? (
        <div className="flex flex-1 flex-col gap-3 rounded-3xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5">
          <div className="space-y-2 border-b border-slate-800 pb-3">
            <div className="text-xs font-bold uppercase tracking-wider text-violet-300">
              🎯 Nhiệm vụ: Hãy đặt câu dùng các từ đang học sau
            </div>
            <div className="flex flex-wrap gap-1.5">
              {missionWords.length === 0 ? (
                <span className="text-xs text-slate-400">Chưa có từ nào — bạn vẫn có thể chat tự do để luyện phản xạ!</span>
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

          <div className="flex-1 space-y-2.5 overflow-y-auto py-1" style={{ minHeight: 220, maxHeight: 360 }}>
            {chatMessages.length === 0 && (
              <div className="rounded-2xl bg-slate-950/70 p-4 text-xs leading-relaxed text-slate-400">
                Gõ 1 câu bất kỳ bằng <strong>{studyLang === 'zh' ? 'tiếng Trung' : 'tiếng Anh'}</strong> (cố gắng lồng 1 trong các từ mục tiêu ở trên) — AI sẽ trò chuyện tiếp và sửa lỗi ngữ pháp ngắn gọn bằng tiếng Việt!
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

          <form onSubmit={sendAiChat} className="flex gap-2">
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={studyLang === 'zh' ? 'Nhập câu tiếng Trung...' : 'Write a sentence using your words...'}
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={chatLoading}
              className="flex items-center gap-1 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      ) : !current ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-3xl border border-dashed border-slate-800 p-10 text-center">
          <CheckCircle2 className="h-14 w-14 text-emerald-400" />
          <h2 className="mt-4 text-xl font-bold text-white">Hoàn thành mục tiêu hôm nay!</h2>
          <p className="mt-2 max-w-sm text-sm text-slate-400">
            Không còn thẻ nào đến hạn ôn tập cho ngôn ngữ <strong>{studyLang.toUpperCase()}</strong>. Bạn vẫn có thể chuyển sang tab <strong>AI Chat</strong> để luyện đặt câu!
          </p>
        </div>
      ) : mode === 'flashcard' ? (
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
      ) : mode === 'shadowing' ? (
        (() => {
          const targetSentence = current.context_sentence || current.text;
          const scored = spokenText ? scoreShadowing(targetSentence, spokenText, current.language_code) : null;
          return (
            <div className="flex flex-1 flex-col justify-between gap-4 rounded-3xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-rose-500/20 px-3 py-1 text-xs font-semibold text-rose-300">
                  🎙️ Shadowing — Chấm điểm phát âm
                </span>
                <button
                  onClick={() => speakText(targetSentence, current.language_code, ttsRate)}
                  className="flex items-center gap-1.5 rounded-full bg-violet-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-violet-500"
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
                  className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-bold text-white transition ${
                    listening ? 'animate-pulse bg-rose-600' : 'bg-violet-600 hover:bg-violet-500'
                  }`}
                >
                  {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                  {listening ? 'Đang nghe bạn đọc...' : 'Bấm để đọc theo câu trên'}
                </button>

                {scored && (
                  <button
                    onClick={() => handleRate(scored.score >= 75 ? 'good' : 'again')}
                    className="w-full rounded-2xl border border-emerald-500/40 bg-emerald-500/15 py-2.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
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
