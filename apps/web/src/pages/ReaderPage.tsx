import React, { useMemo, useState } from 'react';
import {
  speakText,
  tokenizeText,
  translateText,
  type LanguageCode,
  type SavedItem,
} from '@openlang/shared';
import { BookOpenText, Edit3, Languages, Volume2 } from 'lucide-react';

interface ReaderPageProps {
  studyLang: LanguageCode;
  ttsRate: number;
  items: SavedItem[];
  onSelectWord: (item: SavedItem | null, query: string, contextSentence?: string) => void;
}

const SAMPLE_EN = `Building small daily habits is far more effective than waiting for a huge burst of motivation. When you stay consistent, even fifteen minutes a day compounds into remarkable progress over a year.

Instead of trying to memorize isolated lists, immerse yourself in real stories and conversations. Every time you encounter a familiar word in a fresh context, your brain strengthens that memory naturally.`;

const SAMPLE_ZH = `学习一门新的语言最重要的是每天坚持。哪怕每天只花十五分钟听视频或者读短文，时间长了也会有很大的进步。

不要害怕犯错，多听、多读、多说，慢慢地你就会习惯这种语言的思维方式，觉得越来越简单。`;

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
  const [editing, setEditing] = useState(false);
  const [rawText, setRawText] = useState(studyLang === 'zh' ? SAMPLE_ZH : SAMPLE_EN);
  const [showPinyin, setShowPinyin] = useState(true);
  const [toneColors, setToneColors] = useState(true);
  const [translations, setTranslations] = useState<Record<number, string>>({});
  const [translatingIdx, setTranslatingIdx] = useState<number | null>(null);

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

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 overflow-y-auto p-4 pb-24 md:p-6">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpenText className="h-5 w-5 text-violet-400" />
          <h1 className="text-lg font-bold text-white">Đọc văn bản (Reader)</h1>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => {
              setRawText(studyLang === 'zh' ? SAMPLE_ZH : SAMPLE_EN);
              setTranslations({});
              setEditing(false);
            }}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-violet-500"
          >
            Bài mẫu ({studyLang.toUpperCase()})
          </button>
          {studyLang === 'zh' && (
            <>
              <button
                onClick={() => setShowPinyin((v) => !v)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  showPinyin ? 'bg-violet-600 text-white' : 'border border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                Pinyin
              </button>
              <button
                onClick={() => setToneColors((v) => !v)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  toneColors ? 'bg-violet-600 text-white' : 'border border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                Màu 4 thanh
              </button>
            </>
          )}
          <button
            onClick={() => setEditing((v) => !v)}
            className="flex items-center gap-1 rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Edit3 className="h-3.5 w-3.5" /> {editing ? 'Đọc ngay' : 'Dán văn bản mới'}
          </button>
        </div>
      </div>

      {/* Tone Color Legend for Chinese */}
      {studyLang === 'zh' && toneColors && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2 text-[11px]">
          <span className="font-semibold text-slate-400">Chú thích thanh điệu:</span>
          <span className="font-semibold text-rose-400">Thanh 1 (ā)</span>
          <span className="font-semibold text-emerald-400">Thanh 2 (á)</span>
          <span className="font-semibold text-sky-400">Thanh 3 (ǎ)</span>
          <span className="font-semibold text-violet-400">Thanh 4 (à)</span>
          <span className="text-slate-400">Thanh nhẹ</span>
        </div>
      )}

      {editing ? (
        <div className="space-y-3">
          <textarea
            rows={10}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setTranslations({});
            }}
            placeholder={
              studyLang === 'zh'
                ? 'Dán đoạn văn, bài báo hoặc lời bài hát tiếng Trung vào đây...'
                : 'Dán bài báo, truyện ngắn hoặc đoạn văn tiếng Anh vào đây...'
            }
            className="w-full rounded-2xl border border-slate-700 bg-slate-900 p-4 text-sm leading-relaxed text-slate-100 focus:border-violet-500 focus:outline-none"
          />
          <button
            onClick={() => setEditing(false)}
            className="w-full rounded-xl bg-violet-600 py-2.5 text-sm font-bold text-white hover:bg-violet-500"
          >
            Bắt đầu đọc & tra từ
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {paragraphs.map((para, idx) => {
            const tokens = tokenizeText(para, studyLang);
            return (
              <article
                key={idx}
                className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-end gap-x-0.5 gap-y-2 text-base leading-relaxed text-slate-100 sm:text-lg">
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
                  <p className="rounded-xl bg-slate-950/70 p-3 text-sm text-emerald-200/90">
                    {translations[idx]}
                  </p>
                )}

                <div className="flex items-center gap-2 border-t border-slate-800/80 pt-2.5">
                  <button
                    onClick={() => speakText(para, studyLang, ttsRate)}
                    className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-violet-600 hover:text-white"
                  >
                    <Volume2 className="h-3.5 w-3.5" /> Đọc cả đoạn
                  </button>
                  <button
                    onClick={() => handleTranslatePara(idx, para)}
                    disabled={translatingIdx === idx}
                    className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-violet-600 hover:text-white disabled:opacity-50"
                  >
                    <Languages className="h-3.5 w-3.5" />
                    {translatingIdx === idx
                      ? 'Đang dịch...'
                      : translations[idx]
                        ? 'Ẩn bản dịch'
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
