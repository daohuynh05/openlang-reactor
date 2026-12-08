import React, { useEffect, useMemo, useState } from 'react';
import {
  buildYouTubeTimestampUrl,
  explainAllTabsWithGemini,
  lemmatizeWord,
  lookupWord,
  parseAiPrompts,
  speakText,
  type ColorTag,
  type DictLookupResult,
  type LanguageCode,
  type SavedItem,
  type WordStage,
} from '@openlang/shared';
import { BookOpen, Check, ExternalLink, Search, Sparkles, Trash2, Volume2, X, Ban } from 'lucide-react';

interface DictionaryDrawerProps {
  open: boolean;
  onClose: () => void;
  studyLang: LanguageCode;
  ttsRate: number;
  geminiApiKey: string;
  accessToken?: string;
  aiPrompts?: string;
  selectedItem: SavedItem | null;
  initialQuery?: string;
  onSave: (
    partial: Partial<SavedItem> & Pick<SavedItem, 'language_code' | 'item_type' | 'text' | 'lemma'>
  ) => Promise<SavedItem>;
  onDelete: (id: string) => Promise<void>;
}

const COLORS: Array<{ key: ColorTag; bg: string; label: string }> = [
  { key: 'none', bg: 'bg-slate-600', label: 'Không thẻ' },
  { key: 'green', bg: 'bg-emerald-500', label: 'Xanh lá' },
  { key: 'yellow', bg: 'bg-amber-400', label: 'Vàng' },
  { key: 'red', bg: 'bg-rose-500', label: 'Đỏ' },
  { key: 'blue', bg: 'bg-sky-500', label: 'Xanh dương' },
];

const AI_CACHE_STORAGE_KEY = 'olr_ai_cache_v2';
const MAX_AI_CACHE_ENTRIES = 300;

const lookupCache = new Map<string, DictLookupResult>();
const aiExplainCache = new Map<string, Record<string, string>>((() => {
  try {
    const raw = localStorage.getItem(AI_CACHE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<[string, Record<string, string>]>;
    return Array.isArray(parsed) ? parsed.slice(-MAX_AI_CACHE_ENTRIES) : [];
  } catch {
    return [];
  }
})());

function saveAiCacheToStorage() {
  try {
    const entries = Array.from(aiExplainCache.entries()).slice(-MAX_AI_CACHE_ENTRIES);
    localStorage.setItem(AI_CACHE_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore quota errors
  }
}

function getRankVisual(rank?: number | null): { pct: number; color: string; label: string } {
  if (!rank) return { pct: 0, color: '#64748b', label: '—' };
  const pct = Math.min(100, Math.max(12, Math.round((Math.log10(rank + 5) / 4.5) * 100)));
  const color = rank <= 1000 ? '#22c55e' : rank <= 3000 ? '#f59e0b' : '#a855f7';
  return { pct, color, label: String(rank) };
}

export const DictionaryDrawer: React.FC<DictionaryDrawerProps> = ({
  open,
  onClose,
  studyLang,
  ttsRate,
  geminiApiKey,
  accessToken,
  aiPrompts,
  selectedItem,
  initialQuery = '',
  onSave,
  onDelete,
}) => {
  const [tab, setTab] = useState<'dict' | 'ai'>('dict');
  const [query, setQuery] = useState(initialQuery);
  const [lookup, setLookup] = useState<DictLookupResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState('');
  const [activePromptIdx, setActivePromptIdx] = useState(0);
  const [aiResults, setAiResults] = useState<Record<string, string>>({});
  const [aiError, setAiError] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  const customPrompts = useMemo(() => parseAiPrompts(aiPrompts), [aiPrompts]);

  const targetText = selectedItem?.text || initialQuery || '';
  const targetLang = selectedItem?.language_code || studyLang;
  const targetItemId = selectedItem?.id || '';

  // Sync notes only when switching to a different saved item
  useEffect(() => {
    setNotes(selectedItem?.notes || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetItemId]);

  // Only fetch dictionary lookup when the actual word or language changes (NOT on stage/color edits!)
  useEffect(() => {
    if (!open) return;
    setQuery(targetText);
    setAiError('');
    if (!targetText) {
      setLookup(null);
      setAiResults({});
      return;
    }

    const cacheKey = `${targetLang}::${targetText.toLowerCase()}`;
    const cached = lookupCache.get(cacheKey);
    if (cached) {
      setLookup(cached);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    lookupWord(targetText, targetLang, 'vi')
      .then((res) => {
        lookupCache.set(cacheKey, res);
        if (!cancelled) setLookup(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [targetText, targetLang, open]);

  const activeLang = selectedItem?.language_code || studyLang;
  const activeWord = selectedItem?.text || query.trim();

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    try {
      const res = await lookupWord(query.trim(), studyLang, 'vi');
      setLookup(res);
    } finally {
      setLoading(false);
    }
  };

  const handleQuickSave = async (stage: WordStage, colorTag?: ColorTag) => {
    if (!activeWord) return;
    await onSave({
      ...(selectedItem || {}),
      language_code: activeLang,
      item_type: selectedItem?.item_type || (activeWord.includes(' ') ? 'phrase' : 'word'),
      text: activeWord,
      lemma: selectedItem?.lemma || lemmatizeWord(activeWord, activeLang),
      translation: selectedItem?.translation || lookup?.translation || '',
      phonetic: selectedItem?.phonetic || lookup?.phonetic || '',
      stage,
      color_tag: colorTag ?? selectedItem?.color_tag ?? 'none',
      notes,
    });
  };

  const handleAskAiAll = async (wordOverride?: string, langOverride?: LanguageCode) => {
    const word = wordOverride || activeWord;
    const lang = langOverride || activeLang;
    if (!word || !customPrompts.length) return;

    const cacheKey = `${lang}::${word.toLowerCase()}::${selectedItem?.context_sentence || ''}`;
    const cached = aiExplainCache.get(cacheKey);
    if (cached) {
      setAiResults(cached);
      setAiError('');
      return;
    }

    setAiLoading(true);
    setAiError('');
    try {
      const res = await explainAllTabsWithGemini(
        word,
        selectedItem?.context_sentence || '',
        lang,
        customPrompts,
        geminiApiKey,
        accessToken
      );
      aiExplainCache.set(cacheKey, res);
      saveAiCacheToStorage();
      setAiResults(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Lỗi gọi Gemini API.');
    } finally {
      setAiLoading(false);
    }
  };

  // Auto-load ALL 3 AI tabs ("Giải thích | Ví dụ | Ngữ pháp") in 1 single prompt when opening a word
  useEffect(() => {
    if (!open || !targetText) return;
    setActivePromptIdx(0);
    const cacheKey = `${targetLang}::${targetText.toLowerCase()}::${selectedItem?.context_sentence || ''}`;
    const cached = aiExplainCache.get(cacheKey);
    if (cached) {
      setAiResults(cached);
      setAiError('');
      return;
    }
    setAiResults({});
    if (geminiApiKey.trim() || accessToken?.trim()) {
      handleAskAiAll(targetText, targetLang);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetText, targetLang, open]);

  if (!open) return null;

  const activePromptObj = customPrompts[activePromptIdx] || customPrompts[0];
  const aiText = (activePromptObj ? aiResults[activePromptObj.id] : '') || aiError;

  const ytUrl = selectedItem ? buildYouTubeTimestampUrl(selectedItem.video_id, selectedItem.timestamp_sec) : '';

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Từ điển"
      className="fixed inset-0 z-50 flex justify-end bg-black/60 overscroll-contain md:static md:inset-auto md:z-auto md:bg-transparent"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-[min(24rem,92vw)] flex-col border-l border-slate-800 bg-slate-900 shadow-2xl md:w-96"
      >
        {/* Header Tabs */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:pt-3">
          <div className="flex gap-1 rounded-lg bg-slate-950 p-1">
            <button
              onClick={() => setTab('dict')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'dict' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Từ điển
            </button>
            <button
              onClick={() => setTab('ai')}
              className={`flex min-h-[36px] items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'ai' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" /> AI Giải thích
            </button>
          </div>
          <button
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Đóng từ điển"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search Input */}
        <form onSubmit={handleSearch} className="border-b border-slate-800 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nhập từ hoặc cụm từ để tra..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pl-9 pr-9 text-sm text-slate-100 placeholder-slate-500 focus:border-violet-500 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-2.5 text-slate-500 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </form>

        {/* Body */}
        <div className="ios-scroll flex-1 space-y-4 overflow-y-auto p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {!activeWord ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Chọn một từ trong danh sách hoặc nhập từ để tra nghĩa nhanh.
            </div>
          ) : tab === 'dict' ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-2xl font-bold text-white">{activeWord}</h3>
                  {(selectedItem?.phonetic || lookup?.phonetic) && (
                    <p className="text-sm text-violet-300">{selectedItem?.phonetic || lookup?.phonetic}</p>
                  )}
                </div>
                <button
                  onClick={() => speakText(activeWord, activeLang, ttsRate, lookup?.audioUrl)}
                  className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-600/20 text-violet-300 hover:bg-violet-600 hover:text-white"
                  title="Nghe phát âm"
                  aria-label="Nghe phát âm"
                >
                  <Volume2 className="h-5 w-5" />
                </button>
              </div>

              <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-3 text-base font-semibold text-violet-100">
                {loading ? 'Đang tra nghĩa...' : selectedItem?.translation || lookup?.translation || 'Chưa có bản dịch'}
              </div>

              {/* Frequency Rank Progress Bar */}
              {(() => {
                const rankVis = getRankVisual(lookup?.frequencyRank ?? selectedItem?.frequency_rank);
                return (
                  <div className="flex items-center gap-2.5" title="Xếp hạng tần suất từ vựng">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${rankVis.pct}%`, backgroundColor: rankVis.color }}
                      />
                    </div>
                    <span className="font-mono text-xs font-bold text-slate-400">
                      {rankVis.label !== '—' ? `#${rankVis.label}` : 'Rank —'}
                    </span>
                  </div>
                );
              })()}

              {/* Stage controls */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => handleQuickSave('learning')}
                  className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-xs font-semibold transition ${
                    selectedItem?.stage === 'learning'
                      ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" /> Learning
                </button>
                <button
                  onClick={() => handleQuickSave('known')}
                  className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-xs font-semibold transition ${
                    selectedItem?.stage === 'known'
                      ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Check className="h-3.5 w-3.5" /> Known
                </button>
                <button
                  onClick={() => handleQuickSave('ignored')}
                  className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-xs font-semibold transition ${
                    selectedItem?.stage === 'ignored'
                      ? 'border-slate-500 bg-slate-700 text-white'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Ban className="h-3.5 w-3.5" /> Bỏ qua
                </button>
              </div>

              {/* Color Tags */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Thẻ màu:</span>
                {COLORS.map((c) => (
                  <button
                    key={c.key}
                    onClick={() => handleQuickSave(selectedItem?.stage || 'learning', c.key)}
                    title={c.label}
                    className={`h-6 w-6 rounded-full ${c.bg} transition ${
                      (selectedItem?.color_tag || 'none') === c.key ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : 'opacity-70 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>

              {/* Inline 3-Tab AI Box (Giải thích | Ví dụ | Ngữ pháp) right inside Dictionary! */}
              <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950/80">
                <div className="flex flex-wrap border-b border-slate-800 bg-slate-900/80">
                  {customPrompts.map((p, idx) => (
                    <button
                      key={p.id}
                      onClick={() => setActivePromptIdx(idx)}
                      className={`flex-1 px-2.5 py-2 text-xs font-semibold transition ${
                        activePromptIdx === idx
                          ? 'border-b-2 border-sky-400 bg-slate-800/50 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="p-3 text-xs leading-relaxed text-slate-200">
                  {aiLoading ? (
                    <span className="text-violet-300">✨ Gemini đang phân tích cả 3 mục...</span>
                  ) : aiText ? (
                    <div className="whitespace-pre-wrap">{aiText}</div>
                  ) : (
                    <button
                      onClick={() => handleAskAiAll()}
                      className="flex items-center gap-1.5 font-semibold text-violet-400 hover:underline"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> Bấm để AI phân tích (Giải thích / Ví dụ / Ngữ pháp)
                    </button>
                  )}
                </div>
              </div>

              {/* Video Context & Screenshot */}
              {selectedItem?.context_sentence && (
                <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Ngữ cảnh từ video</div>
                  {selectedItem.screenshot_url && (
                    <img
                      src={selectedItem.screenshot_url}
                      alt="Video frame"
                      className="w-full rounded-lg border border-slate-800 object-cover"
                    />
                  )}
                  <p className="text-sm text-slate-100">{selectedItem.context_sentence}</p>
                  {selectedItem.context_translation && (
                    <p className="text-xs text-slate-400">{selectedItem.context_translation}</p>
                  )}
                  {ytUrl && (
                    <a
                      href={ytUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-violet-400 hover:underline"
                    >
                      Mở lại đúng giây trên YouTube <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              )}

              {/* English Definitions */}
              {lookup && lookup.definitions.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Định nghĩa chi tiết</div>
                  {lookup.definitions.map((d, i) => (
                    <div key={i} className="rounded-lg bg-slate-950/70 p-2.5 text-xs text-slate-300">
                      <span className="font-semibold text-violet-400">{d.partOfSpeech}</span> — {d.definition}
                      {d.example && <div className="mt-1 italic text-slate-500">“{d.example}”</div>}
                    </div>
                  ))}
                </div>
              )}

              {/* Notes */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-400">Ghi chú cá nhân</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  onBlur={() => {
                    if (selectedItem) handleQuickSave(selectedItem.stage, selectedItem.color_tag);
                  }}
                  placeholder="Ghi chú cách nhớ, ví dụ tự đặt..."
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-200 focus:border-violet-500 focus:outline-none"
                />
              </div>

              {selectedItem && (
                <button
                  onClick={async () => {
                    await onDelete(selectedItem.id);
                    onClose();
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Xóa khỏi danh sách đã lưu
                </button>
              )}
            </>
          ) : (
            <div className="space-y-3">
              {/* Custom Prompt Tabs */}
              <div className="flex flex-wrap gap-1.5">
                {customPrompts.map((p, idx) => (
                  <button
                    key={p.id}
                    onClick={() => setActivePromptIdx(idx)}
                    disabled={aiLoading}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      activePromptIdx === idx
                        ? 'bg-violet-600 text-white'
                        : 'border border-slate-700 bg-slate-950 text-slate-300 hover:border-violet-500'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => handleAskAiAll()}
                disabled={aiLoading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {aiLoading
                  ? 'Gemini đang phân tích cả 3 mục...'
                  : `Phân tích AI cho "${activeWord}"`}
              </button>
              {aiText ? (
                <div className="whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-200">
                  {aiText}
                </div>
              ) : !geminiApiKey.trim() && !accessToken?.trim() ? (
                <p className="text-xs text-slate-500">
                  Đăng nhập tài khoản (hoặc nhập API Key trong Cài đặt) để AI phân tích sắc thái từ theo đúng ngữ cảnh.
                </p>
              ) : null}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
