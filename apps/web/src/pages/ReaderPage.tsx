import React, { useEffect, useMemo, useState } from 'react';
import {
  speakText,
  tokenizeText,
  translateBatch,
  translateText,
  type LanguageCode,
  type SavedItem,
} from '@openlang/shared';
import { BookOpenText, Edit3, Languages, Minus, Plus, Sparkles, Volume2 } from 'lucide-react';

interface ReaderPageProps {
  studyLang: LanguageCode;
  ttsRate: number;
  items: SavedItem[];
  onSelectWord: (item: SavedItem | null, query: string, contextSentence?: string) => void;
}

const SAMPLES: Record<LanguageCode, Array<{ title: string; text: string }>> = {
  en: [
    {
      title: 'Thói quen nhỏ',
      text: `Building small daily habits is far more effective than waiting for a huge burst of motivation. When you stay consistent, even fifteen minutes a day compounds into remarkable progress over a year.

Instead of trying to memorize isolated lists, immerse yourself in real stories and conversations. Every time you encounter a familiar word in a fresh context, your brain strengthens that memory naturally.`,
    },
    {
      title: 'Công việc & Tập trung',
      text: `Deep focus has become a rare superpower in a world full of notifications. Whenever you switch tasks, your attention leaves behind a subtle residue that slows down your thinking for several minutes.

Start your morning by choosing one meaningful goal and protecting forty-five uninterrupted minutes for it. You will be surprised how much clarity returns once the noise fades away.`,
    },
  ],
  zh: [
    {
      title: '每天坚持',
      text: `学习一门新的语言最重要的是每天坚持。哪怕每天只花十五分钟听视频或者读短文，时间长了也会有很大的进步。

不要害怕犯错，多听、多读、多说，慢慢地你就会习惯这种语言的思维方式，觉得越来越简单。`,
    },
    {
      title: '周末旅行',
      text: `上个周末我和朋友坐高铁去了一个安静的小镇。那里的空气非常新鲜，街道两旁有很多特色小吃店和咖啡馆。

虽然只待了两天，但是暂时离开忙碌的城市，让我觉得整个人都放松了下来。`,
    },
  ],
};

const TONE_COLOR_CLASS: Record<number, string> = {
  1: 'text-rose-400',     // Thanh 1 (ngang) - Đỏ
  2: 'text-emerald-400',  // Thanh 2 (sắc) - Xanh lá
  3: 'text-sky-400',      // Thanh 3 (hỏi) - Xanh dương
  4: 'text-violet-400',   // Thanh 4 (huyền) - Tím
  5: 'text-slate-300',    // Thanh nhẹ - Xám
};

export const ReaderPage: React.FC<ReaderPageProps> = ({
  studyLang,
  ttsRate,
  items,
  onSelectWord,
}) => {
  const storageKey = `openlang_reader_text_${studyLang}`;
  const [editing, setEditing] = useState(false);
  const [sampleIdx, setSampleIdx] = useState(0);
  const [rawText, setRawText] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved && saved.trim()) return saved;
    } catch {
      // ignore
    }
    return SAMPLES[studyLang][0].text;
  });
  const [fontSize, setFontSize] = useState(18);
  const [showPinyin, setShowPinyin] = useState(true);
  const [toneColors, setToneColors] = useState(true);
  const [translations, setTranslations] = useState<Record<number, string>>({});
  const [translatingIdx, setTranslatingIdx] = useState<number | null>(null);
  const [translatingAll, setTranslatingAll] = useState(false);
  const [readingIdx, setReadingIdx] = useState<number | null>(null);

  // Sync saved article when switching EN <-> ZH
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      setRawText(saved && saved.trim() ? saved : SAMPLES[studyLang][0].text);
    } catch {
      setRawText(SAMPLES[studyLang][0].text);
    }
    setTranslations({});
    setSampleIdx(0);
    setReadingIdx(null);
  }, [studyLang, storageKey]);

  const updateRawText = (next: string) => {
    setRawText(next);
    setTranslations({});
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // ignore
    }
  };

  const savedWordMap = useMemo(() => {
    const map = new Map<string, SavedItem>();
    for (const item of items) {
      if (item.language_code === studyLang && item.item_type === 'word') {
        map.set(item.lemma, item);
      }
    }
    return map;
  }, [items, studyLang]);

  const paragraphs = useMemo(
    () =>
      rawText
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean),
    [rawText]
  );

  const tokenizedParas = useMemo(
    () => paragraphs.map((p) => tokenizeText(p, studyLang)),
    [paragraphs, studyLang]
  );

  // LingQ-style article vocabulary coverage stats
  const vocabStats = useMemo(() => {
    const uniqueLemmas = new Set<string>();
    let known = 0;
    let learning = 0;
    for (const tokens of tokenizedParas) {
      for (const t of tokens) {
        if (!t.isWord || uniqueLemmas.has(t.lemma)) continue;
        uniqueLemmas.add(t.lemma);
        const s = savedWordMap.get(t.lemma);
        if (s?.stage === 'known') known += 1;
        else if (s?.stage === 'learning') learning += 1;
      }
    }
    const total = uniqueLemmas.size;
    return { total, known, learning, unknown: Math.max(0, total - known - learning) };
  }, [tokenizedParas, savedWordMap]);

  const handleTranslatePara = async (idx: number, text: string) => {
    if (translations[idx]) {
      setTranslations((prev) => {
        const next = { ...prev };
        delete next[idx];
        return next;
      });
      return;
    }
    setTranslatingIdx(idx);
    try {
      const tr = await translateText(text, studyLang, 'vi');
      if (tr) setTranslations((prev) => ({ ...prev, [idx]: tr }));
    } finally {
      setTranslatingIdx(null);
    }
  };

  const handleTranslateAll = async () => {
    if (Object.keys(translations).length === paragraphs.length && paragraphs.length > 0) {
      setTranslations({});
      return;
    }
    setTranslatingAll(true);
    try {
      const results = await translateBatch(paragraphs, studyLang, 'vi');
      const next: Record<number, string> = {};
      results.forEach((tr, i) => {
        if (tr) next[i] = tr;
      });
      setTranslations(next);
    } finally {
      setTranslatingAll(false);
    }
  };

  const handleNextSample = () => {
    const list = SAMPLES[studyLang];
    const nextIdx = (sampleIdx + 1) % list.length;
    setSampleIdx(nextIdx);
    updateRawText(list[nextIdx].text);
    setEditing(false);
  };

  return (
    <div className="ios-scroll mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 overflow-y-auto p-4 md:p-6">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpenText className="h-5 w-5 text-violet-400" />
          <h1 className="text-lg font-bold text-white">Đọc văn bản</h1>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={handleNextSample}
            className="min-h-[36px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-violet-500"
          >
            Bài mẫu: {SAMPLES[studyLang][sampleIdx]?.title}
          </button>

          {!editing && paragraphs.length > 0 && (
            <button
              onClick={handleTranslateAll}
              disabled={translatingAll}
              className="flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:border-emerald-500/60 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {translatingAll
                ? 'Đang dịch...'
                : Object.keys(translations).length === paragraphs.length
                  ? 'Ẩn dịch'
                  : 'Dịch cả bài'}
            </button>
          )}

          {/* Font size control */}
          {!editing && (
            <div className="flex items-center rounded-xl border border-slate-700 bg-slate-900">
              <button
                onClick={() => setFontSize((s) => Math.max(14, s - 2))}
                className="flex h-9 w-8 items-center justify-center text-slate-300 hover:text-white"
                aria-label="Giảm cỡ chữ"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="px-1 text-[11px] font-bold text-slate-400">{fontSize}</span>
              <button
                onClick={() => setFontSize((s) => Math.min(28, s + 2))}
                className="flex h-9 w-8 items-center justify-center text-slate-300 hover:text-white"
                aria-label="Tăng cỡ chữ"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {studyLang === 'zh' && (
            <>
              <button
                onClick={() => setShowPinyin((v) => !v)}
                className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  showPinyin ? 'bg-violet-600 text-white' : 'border border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                Pinyin
              </button>
              <button
                onClick={() => setToneColors((v) => !v)}
                className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  toneColors ? 'bg-violet-600 text-white' : 'border border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                4 thanh
              </button>
            </>
          )}

          <button
            onClick={() => setEditing((v) => !v)}
            className="flex min-h-[36px] items-center gap-1 rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Edit3 className="h-3.5 w-3.5" /> {editing ? 'Đọc ngay' : 'Dán bài mới'}
          </button>
        </div>
      </div>

      {/* LingQ-style Vocabulary Coverage Bar */}
      {!editing && vocabStats.total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2 text-xs">
          <span className="text-slate-400">
            Tổng <strong className="text-white">{vocabStats.total}</strong> từ duy nhất
          </span>
          <div className="flex items-center gap-3">
            <span className="font-semibold text-emerald-400">Known: {vocabStats.known}</span>
            <span className="font-semibold text-amber-300">Learning: {vocabStats.learning}</span>
            <span className="font-semibold text-slate-400">Mới: {vocabStats.unknown}</span>
          </div>
        </div>
      )}

      {/* Tone Color Legend for Chinese */}
      {studyLang === 'zh' && toneColors && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2 text-[11px]">
          <span className="font-semibold text-slate-400">Thanh điệu:</span>
          <span className="font-semibold text-rose-400">1 (ā)</span>
          <span className="font-semibold text-emerald-400">2 (á)</span>
          <span className="font-semibold text-sky-400">3 (ǎ)</span>
          <span className="font-semibold text-violet-400">4 (à)</span>
          <span className="text-slate-400">Nhẹ</span>
        </div>
      )}

      {editing ? (
        <div className="space-y-3">
          <textarea
            rows={10}
            value={rawText}
            onChange={(e) => updateRawText(e.target.value)}
            placeholder={
              studyLang === 'zh'
                ? 'Dán đoạn văn, bài báo hoặc lời bài hát tiếng Trung vào đây...'
                : 'Dán bài báo, truyện ngắn hoặc đoạn văn tiếng Anh vào đây...'
            }
            className="w-full rounded-2xl border border-slate-700 bg-slate-900 p-4 text-base leading-relaxed text-slate-100 focus:border-violet-500 focus:outline-none"
          />
          <button
            onClick={() => setEditing(false)}
            className="min-h-[48px] w-full rounded-2xl bg-violet-600 py-3 text-sm font-bold text-white hover:bg-violet-500"
          >
            Bắt đầu đọc & tra từ
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {paragraphs.map((para, idx) => {
            const tokens = tokenizedParas[idx] || [];
            const isReading = readingIdx === idx;
            return (
              <article
                key={idx}
                className={`space-y-3 rounded-2xl border p-4 transition sm:p-5 ${
                  isReading
                    ? 'border-violet-500/60 bg-slate-900 shadow-lg shadow-violet-600/10'
                    : 'border-slate-800 bg-slate-900/70'
                }`}
              >
                <div
                  className="flex flex-wrap items-end gap-x-0.5 gap-y-2 leading-relaxed text-slate-100"
                  style={{ fontSize: `${fontSize}px` }}
                >
                  {tokens.map((tok, i) => {
                    if (!tok.isWord) {
                      return (
                        <span key={i} className="whitespace-pre-wrap">
                          {tok.text}
                        </span>
                      );
                    }
                    const saved = savedWordMap.get(tok.lemma);
                    const toneCls =
                      studyLang === 'zh' && toneColors && tok.tone ? TONE_COLOR_CLASS[tok.tone] : '';
                    return (
                      <button
                        key={i}
                        onClick={() => {
                          speakText(tok.text, studyLang, ttsRate);
                          onSelectWord(saved || null, tok.text, para);
                        }}
                        className={`inline-flex flex-col items-center rounded-md px-0.5 py-0.5 transition hover:bg-violet-600/30 ${
                          saved?.stage === 'learning'
                            ? 'bg-amber-500/20 text-amber-300 underline decoration-amber-400'
                            : saved?.stage === 'known'
                              ? 'text-emerald-300'
                              : toneCls
                        }`}
                      >
                        {studyLang === 'zh' && showPinyin && tok.pinyin && (
                          <span className="text-[10.5px] font-normal leading-none opacity-85">
                            {tok.pinyin}
                          </span>
                        )}
                        <span>{tok.text}</span>
                      </button>
                    );
                  })}
                </div>

                {translations[idx] && (
                  <p className="rounded-xl bg-slate-950/70 p-3 text-sm leading-relaxed text-emerald-200/90">
                    {translations[idx]}
                  </p>
                )}

                <div className="flex items-center gap-2 border-t border-slate-800/80 pt-2.5">
                  <button
                    onClick={() => {
                      setReadingIdx(idx);
                      speakText(para, studyLang, ttsRate);
                    }}
                    className={`flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      isReading
                        ? 'bg-violet-600 text-white'
                        : 'bg-slate-800 text-slate-200 hover:bg-violet-600 hover:text-white'
                    }`}
                  >
                    <Volume2 className="h-3.5 w-3.5" /> Đọc đoạn này
                  </button>
                  <button
                    onClick={() => handleTranslatePara(idx, para)}
                    disabled={translatingIdx === idx}
                    className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-violet-600 hover:text-white disabled:opacity-50"
                  >
                    <Languages className="h-3.5 w-3.5" />
                    {translatingIdx === idx
                      ? 'Đang dịch...'
                      : translations[idx]
                        ? 'Ẩn dịch'
                        : 'Dịch tiếng Việt'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
