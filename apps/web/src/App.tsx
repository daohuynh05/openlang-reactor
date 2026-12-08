import React, { useMemo, useState } from 'react';
import { isDueForReview, type LanguageCode, type SavedItem } from '@openlang/shared';
import {
  BookMarked,
  BookOpenText,
  Brain,
  Cloud,
  Flame,
  Languages,
  PanelRightOpen,
  Settings,
  Volume2,
  Youtube,
} from 'lucide-react';
import { DictionaryDrawer } from './components/DictionaryDrawer';
import { ReaderPage } from './pages/ReaderPage';
import { ReviewPage } from './pages/ReviewPage';
import { SavedItemsPage } from './pages/SavedItemsPage';
import { SettingsPage } from './pages/SettingsPage';
import { WatchPage } from './pages/WatchPage';
import { useAppStore } from './store/useAppStore';

type MainRoute = 'saved' | 'watch' | 'reader' | 'review' | 'settings';

export const App: React.FC = () => {
  const store = useAppStore();
  const [route, setRoute] = useState<MainRoute>('saved');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [drawerQuery, setDrawerQuery] = useState('');

  const selectedItem: SavedItem | null = useMemo(() => {
    if (!selectedItemId) return null;
    return store.items.find((i) => i.id === selectedItemId) || null;
  }, [store.items, selectedItemId]);

  const dueCount = useMemo(
    () => store.items.filter((i) => i.language_code === store.settings.studyLang && isDueForReview(i)).length,
    [store.items, store.settings.studyLang]
  );

  const handleSelectItem = (item: SavedItem | null, query?: string) => {
    setSelectedItemId(item?.id ?? null);
    setDrawerQuery(query ?? item?.text ?? '');
    setDrawerOpen(true);
  };

  const toggleTtsRate = () => {
    const next = store.settings.ttsRate === 1 ? 0.8 : 1;
    store.updateSettings({ ttsRate: next });
  };

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Desktop Left Sidebar (matching Language Reactor) */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-slate-800 bg-slate-900/80 p-3 md:flex">
        <div className="space-y-4">
          {/* Brand */}
          <div className="flex items-center gap-2.5 px-2 py-1">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-600 font-black text-white shadow-lg shadow-violet-600/30">
              OL
            </div>
            <div>
              <div className="text-sm font-bold leading-tight text-white">OpenLang Reactor</div>
              <div className="text-[11px] text-slate-400">Free Self-Hosted</div>
            </div>
          </div>

          {/* Language Selector */}
          <div className="px-1">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Ngôn ngữ học
            </label>
            <select
              value={store.settings.studyLang}
              onChange={(e) => store.updateSettings({ studyLang: e.target.value as LanguageCode })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-semibold text-white focus:border-violet-500 focus:outline-none"
            >
              <option value="en">🇬🇧 Tiếng Anh (EN)</option>
              <option value="zh">🇨🇳 Tiếng Trung (ZH)</option>
            </select>
          </div>

          {/* Nav Links */}
          <nav className="space-y-1">
            <button
              onClick={() => setRoute('saved')}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                route === 'saved'
                  ? 'bg-violet-600/20 text-violet-300 ring-1 ring-violet-500/40'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <BookMarked className="h-4 w-4" /> Saved Items
            </button>
            <button
              onClick={() => setRoute('watch')}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                route === 'watch'
                  ? 'bg-violet-600/20 text-violet-300 ring-1 ring-violet-500/40'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Youtube className="h-4 w-4" /> Xem YouTube
            </button>
            <button
              onClick={() => setRoute('reader')}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                route === 'reader'
                  ? 'bg-violet-600/20 text-violet-300 ring-1 ring-violet-500/40'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <BookOpenText className="h-4 w-4" /> Đọc văn bản
            </button>
            <button
              onClick={() => setRoute('review')}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                route === 'review'
                  ? 'bg-violet-600/20 text-violet-300 ring-1 ring-violet-500/40'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Brain className="h-4 w-4" /> Ôn tập & Luyện nói
              </span>
              {dueCount > 0 && (
                <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[11px] text-white">
                  {dueCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setRoute('settings')}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                route === 'settings'
                  ? 'bg-violet-600/20 text-violet-300 ring-1 ring-violet-500/40'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Settings className="h-4 w-4" /> Cài đặt & Cloud
            </button>
          </nav>
        </div>

        {/* Cloud Sync Pill */}
        <button
          onClick={() => setRoute('settings')}
          className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2.5 text-left text-xs text-slate-400 hover:border-violet-500/50"
        >
          <Cloud className={`h-4 w-4 shrink-0 ${store.userEmail ? 'text-emerald-400' : 'text-slate-500'}`} />
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-200">
              {store.userEmail ? store.userEmail : 'Chế độ Local'}
            </div>
            <div className="text-[11px] text-slate-500">
              {store.userEmail ? 'Đã kết nối Supabase' : 'Bấm để bật Cloud Sync'}
            </div>
          </div>
        </button>
      </aside>

      {/* Center Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Global Top Bar */}
        <header className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-4 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))]">
          <div className="flex items-center gap-2 md:hidden">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-600 text-xs font-black text-white">
              OL
            </div>
            <select
              value={store.settings.studyLang}
              onChange={(e) => store.updateSettings({ studyLang: e.target.value as LanguageCode })}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-semibold text-white"
            >
              <option value="en">🇬🇧 EN</option>
              <option value="zh">🇨🇳 ZH</option>
            </select>
          </div>

          <div className="hidden text-sm font-semibold text-slate-300 md:block">
            {route === 'saved'
              ? 'Saved Items & Từ vựng'
              : route === 'watch'
                ? 'Xem YouTube Song Ngữ'
                : route === 'reader'
                  ? 'Đọc văn bản & Tô màu thanh điệu'
                  : route === 'review'
                    ? 'Ôn tập Flashcard, Shadowing & AI Chat'
                    : 'Cài đặt, Export Anki & Cloud Sync'}
          </div>

          {/* Right Utility Controls (Streak + 1x speed + Dictionary drawer toggle) */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setRoute('review')}
              className="flex items-center gap-1 rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-500/20"
              title="Chuỗi ngày học liên tiếp (Streak)"
            >
              <Flame className="h-3.5 w-3.5" />
              {store.studyStats.streakDays}
            </button>
            <button
              onClick={toggleTtsRate}
              className="flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:border-violet-500"
              title="Đổi tốc độ phát âm (1x / 0.8x)"
            >
              <Volume2 className="h-3.5 w-3.5 text-violet-400" />
              {store.settings.ttsRate}x
            </button>
            <button
              onClick={() => setDrawerOpen((v) => !v)}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                drawerOpen
                  ? 'bg-violet-600 text-white'
                  : 'border border-slate-700 bg-slate-950 text-slate-200 hover:border-violet-500'
              }`}
            >
              <Languages className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Từ điển</span>
              <PanelRightOpen className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Main Content + Right Dictionary Drawer */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {route === 'saved' && (
            <SavedItemsPage
              studyLang={store.settings.studyLang}
              ttsRate={store.settings.ttsRate}
              items={store.items}
              onSelectItem={handleSelectItem}
              onQuickSave={store.upsertItem}
            />
          )}
          {route === 'watch' && (
            <WatchPage
              studyLang={store.settings.studyLang}
              ttsRate={store.settings.ttsRate}
              geminiApiKey={store.settings.geminiApiKey}
              accessToken={store.accessToken}
              items={store.items}
              onSelectWord={(item, query) => handleSelectItem(item, query)}
              onSavePhrase={store.upsertItem}
            />
          )}
          {route === 'reader' && (
            <ReaderPage
              studyLang={store.settings.studyLang}
              ttsRate={store.settings.ttsRate}
              items={store.items}
              onSelectWord={(item, query) => handleSelectItem(item, query)}
            />
          )}
          {route === 'review' && (
            <ReviewPage
              studyLang={store.settings.studyLang}
              ttsRate={store.settings.ttsRate}
              geminiApiKey={store.settings.geminiApiKey}
              accessToken={store.accessToken}
              items={store.items}
              studyStats={store.studyStats}
              onRate={store.rateItemSrs}
            />
          )}
          {route === 'settings' && (
            <SettingsPage
              settings={store.settings}
              items={store.items}
              userEmail={store.userEmail}
              syncStatus={store.syncStatus}
              syncMessage={store.syncMessage}
              onUpdateSettings={store.updateSettings}
              onSignIn={store.signIn}
              onSignUp={store.signUp}
              onSignOut={store.signOut}
              onSyncNow={store.syncNow}
              onImport={store.importItems}
            />
          )}

          <DictionaryDrawer
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            studyLang={store.settings.studyLang}
            ttsRate={store.settings.ttsRate}
            geminiApiKey={store.settings.geminiApiKey}
            accessToken={store.accessToken}
            aiPrompts={store.settings.aiPrompts}
            selectedItem={selectedItem}
            initialQuery={drawerQuery}
            onSave={async (partial) => {
              const saved = await store.upsertItem(partial);
              setSelectedItemId(saved.id);
              return saved;
            }}
            onDelete={store.deleteItem}
          />
        </div>
      </div>

      {/* Mobile Bottom Navigation Bar (iOS Home Indicator safe-area aware) */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t border-slate-800 bg-slate-900/95 px-1 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
        <button
          onClick={() => setRoute('saved')}
          className={`flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10px] font-semibold ${
            route === 'saved' ? 'text-violet-400' : 'text-slate-400'
          }`}
        >
          <BookMarked className="h-5 w-5" /> Saved
        </button>
        <button
          onClick={() => setRoute('watch')}
          className={`flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10px] font-semibold ${
            route === 'watch' ? 'text-violet-400' : 'text-slate-400'
          }`}
        >
          <Youtube className="h-5 w-5" /> YouTube
        </button>
        <button
          onClick={() => setRoute('reader')}
          className={`flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10px] font-semibold ${
            route === 'reader' ? 'text-violet-400' : 'text-slate-400'
          }`}
        >
          <BookOpenText className="h-5 w-5" /> Đọc
        </button>
        <button
          onClick={() => setRoute('review')}
          className={`relative flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10px] font-semibold ${
            route === 'review' ? 'text-violet-400' : 'text-slate-400'
          }`}
        >
          <Brain className="h-5 w-5" /> Ôn tập
          {dueCount > 0 && (
            <span className="absolute right-0.5 top-0 rounded-full bg-violet-600 px-1.5 text-[9px] text-white">
              {dueCount}
            </span>
          )}
        </button>
        <button
          onClick={() => setRoute('settings')}
          className={`flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10px] font-semibold ${
            route === 'settings' ? 'text-violet-400' : 'text-slate-400'
          }`}
        >
          <Settings className="h-5 w-5" /> Cài đặt
        </button>
      </nav>
    </div>
  );
};
