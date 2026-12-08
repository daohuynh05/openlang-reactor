import React, { useMemo, useState } from 'react';
import {
  buildYouTubeTimestampUrl,
  lemmatizeWord,
  normalizePhraseKey,
  speakText,
  type ColorTag,
  type FrequencyWord,
  type LanguageCode,
  type SavedItem,
  type WordStage,
} from '@openlang/shared';
import {
  Bookmark,
  BookOpen,
  Check,
  ExternalLink,
  Grid,
  List,
  Plus,
  Search,
  Star,
  Volume2,
  Ban,
} from 'lucide-react';
import { getFrequencyList } from '../data/frequencyWords';

interface SavedItemsPageProps {
  studyLang: LanguageCode;
  ttsRate: number;
  items: SavedItem[];
  onSelectItem: (item: SavedItem | null, query?: string) => void;
  onQuickSave: (
    partial: Partial<SavedItem> & Pick<SavedItem, 'language_code' | 'item_type' | 'text' | 'lemma'>
  ) => Promise<SavedItem>;
}

type SubTab = 'words' | 'phrases' | 'all';
type SortMode = 'newest' | 'frequency' | 'alpha';
type LayoutMode = 'cells' | 'rows';

const TAG_DOTS: Array<{ key: ColorTag; cls: string; label: string }> = [
  { key: 'none', cls: 'bg-slate-600', label: 'Không thẻ' },
  { key: 'green', cls: 'bg-emerald-500', label: 'Xanh lá' },
  { key: 'yellow', cls: 'bg-amber-400', label: 'Vàng' },
  { key: 'red', cls: 'bg-rose-500', label: 'Đỏ' },
  { key: 'blue', cls: 'bg-sky-500', label: 'Xanh dương' },
];

export const SavedItemsPage: React.FC<SavedItemsPageProps> = ({
  studyLang,
  ttsRate,
  items,
  onSelectItem,
  onQuickSave,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('words');
  const [levelFilter, setLevelFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [layout, setLayout] = useState<LayoutMode>('rows');
  const [stageFilters, setStageFilters] = useState<Record<WordStage, boolean>>({
    learning: true,
    known: true,
    ignored: false,
  });
  const [colorFilters, setColorFilters] = useState<Record<ColorTag, boolean>>({
    none: true,
    green: true,
    yellow: true,
    red: true,
    blue: true,
  });

  // Quick Add modal state
  const [showAdd, setShowAdd] = useState(false);
  const [newText, setNewText] = useState('');
  const [newTrans, setNewTrans] = useState('');
  const [newSentence, setNewSentence] = useState('');

  const langItems = useMemo(
    () => items.filter((i) => i.language_code === studyLang),
    [items, studyLang]
  );

  const savedWordByLemma = useMemo(() => {
    const map = new Map<string, SavedItem>();
    for (const item of langItems) {
      if (item.item_type === 'word') map.set(item.lemma, item);
    }
    return map;
  }, [langItems]);

  const filteredSaved = useMemo(() => {
    const type = subTab === 'phrases' ? 'phrase' : 'word';
    const q = search.trim().toLowerCase();
    const list = langItems.filter((item) => {
      if (item.item_type !== type) return false;
      if (!stageFilters[item.stage]) return false;
      if (!colorFilters[item.color_tag]) return false;
      if (q) {
        return (
          item.text.toLowerCase().includes(q) ||
          item.translation.toLowerCase().includes(q) ||
          item.context_sentence.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'alpha') return a.text.localeCompare(b.text);
      if (sortMode === 'frequency') return (a.frequency_rank ?? 99999) - (b.frequency_rank ?? 99999);
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });
  }, [langItems, subTab, search, stageFilters, colorFilters, sortMode]);

  const allCoreWords = useMemo(() => getFrequencyList(studyLang), [studyLang]);

  const availableLevels = useMemo(() => {
    const set = new Set<string>();
    for (const w of allCoreWords) {
      if (w.level) set.add(w.level);
    }
    return ['ALL', ...Array.from(set)];
  }, [allCoreWords]);

  const vocabProgress = useMemo(() => {
    let known = 0;
    let learning = 0;
    for (const w of allCoreWords) {
      const s = savedWordByLemma.get(w.lemma);
      if (s?.stage === 'known') known += 1;
      else if (s?.stage === 'learning') learning += 1;
    }
    const total = allCoreWords.length || 1;
    return {
      known,
      learning,
      total: allCoreWords.length,
      knownPct: Math.round((known / total) * 100),
      learningPct: Math.round((learning / total) * 100),
    };
  }, [allCoreWords, savedWordByLemma]);

  const frequencyGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allCoreWords.filter((w) => {
      if (levelFilter !== 'ALL' && w.level !== levelFilter) return false;
      if (q && !w.word.toLowerCase().includes(q) && !w.translation.toLowerCase().includes(q)) {
        return false;
      }
      const saved = savedWordByLemma.get(w.lemma);
      if (saved) {
        if (!stageFilters[saved.stage]) return false;
        if (!colorFilters[saved.color_tag]) return false;
      }
      return true;
    });

    const sorted =
      sortMode === 'alpha' ? [...list].sort((a, b) => a.word.localeCompare(b.word)) : list;

    const groups = new Map<string, FrequencyWord[]>();
    for (const w of sorted) {
      const bucket = Math.floor((w.rank - 1) / 100);
      const label = `RANK ${bucket * 100 + 1} – ${(bucket + 1) * 100}`;
      const arr = groups.get(label) || [];
      arr.push(w);
      groups.set(label, arr);
    }
    return Array.from(groups.entries());
  }, [allCoreWords, levelFilter, search, sortMode, savedWordByLemma, stageFilters, colorFilters]);

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newText.trim();
    if (!text) return;
    const isPhrase = subTab === 'phrases' || text.split(/\s+/).length >= 3;
    const saved = await onQuickSave({
      language_code: studyLang,
      item_type: isPhrase ? 'phrase' : 'word',
      text,
      lemma: isPhrase ? normalizePhraseKey(text, studyLang) : lemmatizeWord(text, studyLang),
      translation: newTrans.trim(),
      context_sentence: newSentence.trim(),
      stage: 'learning',
      color_tag: 'yellow',
    });
    setNewText('');
    setNewTrans('');
    setNewSentence('');
    setShowAdd(false);
    onSelectItem(saved);
  };

  const wordCount = langItems.filter((i) => i.item_type === 'word').length;
  const phraseCount = langItems.filter((i) => i.item_type === 'phrase').length;

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Top Sub-Tabs Header (matching languagereactor.com/saved-items) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/70 px-4 py-2.5">
        <div className="flex items-center gap-1">
          <button
            onClick={() => setSubTab('words')}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition sm:text-sm ${
              subTab === 'words'
                ? 'bg-violet-600 text-white shadow-sm'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
            }`}
          >
            <Bookmark className="h-4 w-4" />
            <span>Saved Words</span>
            <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[11px]">{wordCount}</span>
          </button>
          <button
            onClick={() => setSubTab('phrases')}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition sm:text-sm ${
              subTab === 'phrases'
                ? 'bg-violet-600 text-white shadow-sm'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
            }`}
          >
            <Star className="h-4 w-4" />
            <span>Saved Phrases</span>
            <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[11px]">{phraseCount}</span>
          </button>
          <button
            onClick={() => setSubTab('all')}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition sm:text-sm ${
              subTab === 'all'
                ? 'bg-violet-600 text-white shadow-sm'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
            }`}
          >
            <List className="h-4 w-4" />
            <span>All Words</span>
          </button>
        </div>

        <button
          onClick={() => setShowAdd(true)}
          className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500"
        >
          <Plus className="h-4 w-4" /> Thêm mới
        </button>
      </div>

      {/* Toolbar: Search, Sort, Layout, Stage & Color Tag Filters */}
      <div className="space-y-2.5 border-b border-slate-800/80 bg-slate-950/60 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm từ, nghĩa tiếng Việt hoặc câu ví dụ..."
              className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder-slate-500 focus:border-violet-500 focus:outline-none"
            />
          </div>

          <div className="flex rounded-xl border border-slate-800 bg-slate-900 p-0.5 text-xs">
            {(['newest', 'frequency', 'alpha'] as SortMode[]).map((mode) => (
              <button
                key={mode}
                onClick={() => setSortMode(mode)}
                className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                  sortMode === mode ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {mode === 'newest' ? 'Mới nhất' : mode === 'frequency' ? 'Tần suất' : 'A–Z'}
              </button>
            ))}
          </div>

          {subTab !== 'phrases' && (
            <div className="flex rounded-xl border border-slate-800 bg-slate-900 p-0.5">
              <button
                onClick={() => setLayout('cells')}
                className={`rounded-lg p-1.5 ${layout === 'cells' ? 'bg-slate-700 text-white' : 'text-slate-400'}`}
                title="Hiển thị dạng thẻ (Cells)"
              >
                <Grid className="h-4 w-4" />
              </button>
              <button
                onClick={() => setLayout('rows')}
                className={`rounded-lg p-1.5 ${layout === 'rows' ? 'bg-slate-700 text-white' : 'text-slate-400'}`}
                title="Hiển thị dạng bảng (Rows)"
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setStageFilters((s) => ({ ...s, learning: !s.learning }))}
              className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                stageFilters.learning
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                  : 'border-slate-800 bg-slate-900 text-slate-500'
              }`}
            >
              <BookOpen className="h-3 w-3" /> Learning
            </button>
            <button
              onClick={() => setStageFilters((s) => ({ ...s, known: !s.known }))}
              className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                stageFilters.known
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-slate-900 text-slate-500'
              }`}
            >
              <Check className="h-3 w-3" /> Known
            </button>
            <button
              onClick={() => setStageFilters((s) => ({ ...s, ignored: !s.ignored }))}
              className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                stageFilters.ignored
                  ? 'border-slate-500 bg-slate-700 text-slate-100'
                  : 'border-slate-800 bg-slate-900 text-slate-500'
              }`}
            >
              <Ban className="h-3 w-3" /> Bỏ qua
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-500">Thẻ màu:</span>
            {TAG_DOTS.map((dot) => (
              <button
                key={dot.key}
                onClick={() => setColorFilters((c) => ({ ...c, [dot.key]: !c[dot.key] }))}
                title={dot.label}
                className={`h-5 w-5 rounded-full ${dot.cls} transition ${
                  colorFilters[dot.key] ? 'ring-2 ring-white/80' : 'opacity-25'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-4 pb-24 md:pb-6">
        {subTab === 'words' && (
          filteredSaved.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 p-10 text-center text-sm text-slate-400">
              Chưa có từ vựng nào khớp bộ lọc. Hãy xem YouTube với Extension hoặc bấm <strong>+ Thêm mới</strong>!
            </div>
          ) : layout === 'cells' ? (
            <div className="flex flex-wrap gap-2">
              {filteredSaved.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    speakText(item.text, item.language_code, ttsRate);
                    onSelectItem(item);
                  }}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition hover:border-violet-500 ${
                    item.stage === 'known'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-100'
                  }`}
                >
                  <span>{item.text}</span>
                  {item.phonetic && <span className="text-xs font-normal text-slate-400">{item.phonetic}</span>}
                </button>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/50">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Word</th>
                    <th className="px-4 py-3">Nghĩa tiếng Việt</th>
                    <th className="hidden px-4 py-3 sm:table-cell">Ngữ cảnh</th>
                    <th className="px-4 py-3 text-right">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredSaved.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => onSelectItem(item)}
                      className="cursor-pointer transition hover:bg-slate-800/50"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              speakText(item.text, item.language_code, ttsRate);
                            }}
                            className="rounded-lg bg-violet-600/20 p-1.5 text-violet-300 hover:bg-violet-600 hover:text-white"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                          </button>
                          <div>
                            <div className="font-semibold text-white">{item.text}</div>
                            {item.phonetic && <div className="text-xs text-violet-300">{item.phonetic}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-200">{item.translation || '—'}</td>
                      <td className="hidden max-w-xs truncate px-4 py-3 text-xs text-slate-400 sm:table-cell">
                        {item.context_sentence || '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            item.stage === 'known'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : item.stage === 'learning'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-slate-700 text-slate-300'
                          }`}
                        >
                          {item.stage}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {subTab === 'phrases' && (
          filteredSaved.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 p-10 text-center text-sm text-slate-400">
              Chưa có câu/cụm từ nào được lưu. Khi xem YouTube, bấm nút <strong>★ Lưu câu</strong> để lưu cả câu + ảnh chụp video!
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredSaved.map((item) => {
                const ytUrl = buildYouTubeTimestampUrl(item.video_id, item.timestamp_sec);
                return (
                  <div
                    key={item.id}
                    onClick={() => onSelectItem(item)}
                    className="flex cursor-pointer flex-col justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 transition hover:border-violet-500/60"
                  >
                    <div className="space-y-2">
                      {item.screenshot_url && (
                        <img
                          src={item.screenshot_url}
                          alt="Video frame"
                          className="h-36 w-full rounded-xl object-cover"
                        />
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold leading-snug text-white">{item.text}</p>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            speakText(item.text, item.language_code, ttsRate);
                          }}
                          className="shrink-0 rounded-lg bg-violet-600/20 p-1.5 text-violet-300 hover:bg-violet-600 hover:text-white"
                        >
                          <Volume2 className="h-4 w-4" />
                        </button>
                      </div>
                      {item.translation && <p className="text-xs text-slate-300">{item.translation}</p>}
                    </div>

                    <div className="flex items-center justify-between border-t border-slate-800 pt-2 text-[11px] text-slate-500">
                      <span className="truncate">{item.video_title || 'Saved Phrase'}</span>
                      {ytUrl && (
                        <a
                          href={ytUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex shrink-0 items-center gap-1 text-violet-400 hover:underline"
                        >
                          YouTube <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}

        {subTab === 'all' && (
          <div className="space-y-5">
            {/* Vocabulary Coverage Progress + Level Filters */}
            <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Tiến độ từ vựng cốt lõi ({studyLang === 'zh' ? 'HSK 1–4' : 'CEFR A1–C1'})
                  </div>
                  <div className="mt-0.5 text-sm text-slate-200">
                    Đã thuộc <strong className="text-emerald-400">{vocabProgress.known}</strong> • Đang học{' '}
                    <strong className="text-amber-300">{vocabProgress.learning}</strong> / {vocabProgress.total} từ (
                    <strong className="text-violet-300">{vocabProgress.knownPct}%</strong>)
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {availableLevels.map((lv) => (
                    <button
                      key={lv}
                      onClick={() => setLevelFilter(lv)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        levelFilter === lv
                          ? 'bg-violet-600 text-white'
                          : 'bg-slate-950 text-slate-400 hover:text-white'
                      }`}
                    >
                      {lv === 'ALL' ? 'Tất cả' : lv}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-950">
                <div
                  className="bg-emerald-500 transition-all"
                  style={{ width: `${vocabProgress.knownPct}%` }}
                />
                <div
                  className="bg-amber-400 transition-all"
                  style={{ width: `${vocabProgress.learningPct}%` }}
                />
              </div>
            </div>

            {frequencyGroups.map(([label, words]) => (
              <section key={label} className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                  <span>{label}</span>
                  <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                    {words.length}
                  </span>
                </div>

                {layout === 'cells' ? (
                  <div className="flex flex-wrap gap-2">
                    {words.map((w) => {
                      const saved = savedWordByLemma.get(w.lemma);
                      return (
                        <button
                          key={w.rank}
                          onClick={() => {
                            speakText(w.word, studyLang, ttsRate);
                            onSelectItem(saved || null, w.word);
                          }}
                          className={`rounded-xl border px-3 py-1.5 text-sm font-medium transition hover:border-violet-500 ${
                            saved?.stage === 'known'
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                              : saved?.stage === 'learning'
                                ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                                : 'border-slate-800 bg-slate-900 text-slate-200'
                          }`}
                        >
                          {w.word}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/40">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-800 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Word</th>
                          <th className="px-4 py-2.5">Nghĩa</th>
                          <th className="px-4 py-2.5 text-right">Rank</th>
                          <th className="px-4 py-2.5 text-right">Stage</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {words.map((w) => {
                          const saved = savedWordByLemma.get(w.lemma);
                          return (
                            <tr
                              key={w.rank}
                              onClick={() => onSelectItem(saved || null, w.word)}
                              className="cursor-pointer transition hover:bg-slate-800/50"
                            >
                              <td className="px-4 py-2.5">
                                <div className="flex items-center gap-2">
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      speakText(w.word, studyLang, ttsRate);
                                    }}
                                    className="rounded-lg bg-violet-600/20 p-1.5 text-violet-300 hover:bg-violet-600 hover:text-white"
                                  >
                                    <Volume2 className="h-3.5 w-3.5" />
                                  </button>
                                  <div>
                                    <span className="font-semibold text-white">{w.word}</span>
                                    {w.phonetic && (
                                      <span className="ml-2 text-xs text-violet-300">{w.phonetic}</span>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-slate-300">{w.translation}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs text-emerald-400">
                                #{w.rank}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                {saved ? (
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                                      saved.stage === 'known'
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-amber-500/20 text-amber-300'
                                    }`}
                                  >
                                    {saved.stage}
                                  </span>
                                ) : (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onQuickSave({
                                        language_code: studyLang,
                                        item_type: 'word',
                                        text: w.word,
                                        lemma: w.lemma,
                                        translation: w.translation,
                                        phonetic: w.phonetic || '',
                                        frequency_rank: w.rank,
                                        stage: 'learning',
                                        color_tag: 'none',
                                      });
                                    }}
                                    className="rounded-lg border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:border-violet-500 hover:text-white"
                                  >
                                    + Học
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Manual Add Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleManualAdd}
            className="w-full max-w-md space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl"
          >
            <h3 className="text-lg font-bold text-white">
              Thêm từ / cụm từ mới ({studyLang.toUpperCase()})
            </h3>
            <input
              required
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              placeholder={studyLang === 'zh' ? 'Nhập chữ Hán (vd: 坚持)' : 'Nhập từ hoặc câu tiếng Anh'}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
            />
            <input
              value={newTrans}
              onChange={(e) => setNewTrans(e.target.value)}
              placeholder="Nghĩa tiếng Việt"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
            />
            <textarea
              rows={2}
              value={newSentence}
              onChange={(e) => setNewSentence(e.target.value)}
              placeholder="Câu ví dụ ngữ cảnh (tùy chọn)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-400 hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
              >
                Lưu ngay
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
