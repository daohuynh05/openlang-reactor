import React, { useRef, useState } from 'react';
import {
  exportToAnkiTsv,
  exportToCsv,
  exportToJson,
  parseJsonBackup,
  type SavedItem,
  type UserSettings,
} from '@openlang/shared';
import { Cloud, Download, LogOut, RefreshCw, Sparkles, Upload } from 'lucide-react';

interface SettingsPageProps {
  settings: UserSettings;
  items: SavedItem[];
  userEmail: string;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  syncMessage: string;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (email: string, password: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onImport: (items: SavedItem[]) => Promise<number>;
}

function downloadFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  items,
  userEmail,
  syncStatus,
  syncMessage,
  onUpdateSettings,
  onSignIn,
  onSignUp,
  onSignOut,
  onSyncNow,
  onImport,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [feedback, setFeedback] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleAuth = async (mode: 'in' | 'up') => {
    setFeedback('');
    try {
      if (mode === 'in') {
        await onSignIn(email, password);
        setFeedback('Đăng nhập & đồng bộ thành công!');
      } else {
        await onSignUp(email, password);
        setFeedback('Đăng ký thành công! Hãy kiểm tra email xác nhận của Supabase.');
      }
    } catch (err) {
      setFeedback(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseJsonBackup(text);
      const total = await onImport(parsed);
      setFeedback(`Đã nhập backup thành công! Tổng cộng ${total} mục.`);
    } catch (err) {
      setFeedback(`Lỗi import: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl flex-1 space-y-6 overflow-y-auto p-4 pb-24 md:p-8">
      <h1 className="text-2xl font-bold text-white">Cài đặt & Đồng bộ Đám mây</h1>

      {/* Cloud Sync Section */}
      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cloud className="h-5 w-5 text-violet-400" />
            <h2 className="font-bold text-white">Supabase Cloud Sync ($0 Free Tier)</h2>
          </div>
          {userEmail && (
            <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
              {userEmail}
            </span>
          )}
        </div>

        <p className="text-xs leading-relaxed text-slate-400">
          Dán Project URL và Anon Key từ dự án Supabase miễn phí của bạn (đã chạy file{' '}
          <code className="text-violet-300">supabase/schema.sql</code>) để đồng bộ từ vựng giữa YouTube Extension trên PC và điện thoại.
        </p>

        <div className="grid gap-3">
          <input
            value={settings.supabaseUrl}
            onChange={(e) => onUpdateSettings({ supabaseUrl: e.target.value })}
            placeholder="https://your-project.supabase.co"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
          />
          <input
            type="password"
            value={settings.supabaseAnonKey}
            onChange={(e) => onUpdateSettings({ supabaseAnonKey: e.target.value })}
            placeholder="Supabase Anon Public Key"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
          />
        </div>

        {userEmail ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              onClick={onSyncNow}
              disabled={syncStatus === 'syncing'}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
              Đồng bộ ngay
            </button>
            <button
              onClick={onSignOut}
              className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" /> Đăng xuất
            </button>
            {syncMessage && <span className="text-xs text-slate-400">{syncMessage}</span>}
          </div>
        ) : (
          <div className="space-y-2.5 border-t border-slate-800 pt-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email đăng nhập"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mật khẩu (tối thiểu 6 ký tự)"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => handleAuth('in')}
                className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
              >
                Đăng nhập & Đồng bộ
              </button>
              <button
                onClick={() => handleAuth('up')}
                className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                Tạo tài khoản mới
              </button>
            </div>
          </div>
        )}
      </section>

      {/* AI Key Section */}
      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-amber-400" />
          <h2 className="font-bold text-white">Trợ lý AI giải thích ngữ cảnh (Tùy chọn)</h2>
        </div>
        <input
          type="password"
          value={settings.geminiApiKey}
          onChange={(e) => onUpdateSettings({ geminiApiKey: e.target.value })}
          placeholder="Dán Gemini API Key miễn phí (từ aistudio.google.com)"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
        />
      </section>

      {/* Export / Import Section */}
      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <h2 className="font-bold text-white">Xuất Anki / Excel & Sao lưu ({items.length} mục)</h2>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => downloadFile(exportToAnkiTsv(items), 'openlang-anki.tsv', 'text/tab-separated-values;charset=utf-8')}
            className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Download className="h-3.5 w-3.5" /> Export Anki (.tsv)
          </button>
          <button
            onClick={() => downloadFile(exportToCsv(items), 'openlang-vocab.csv', 'text/csv;charset=utf-8')}
            className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" /> Export Excel (.csv)
          </button>
          <button
            onClick={() => downloadFile(exportToJson(items), 'openlang-backup.json', 'application/json')}
            className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" /> Backup JSON
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1.5 rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-200 hover:border-violet-500"
          >
            <Upload className="h-3.5 w-3.5" /> Import JSON
          </button>
          <input ref={fileRef} type="file" accept=".json" onChange={handleFileImport} className="hidden" />
        </div>
      </section>

      {feedback && (
        <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-3 text-sm text-violet-200">
          {feedback}
        </div>
      )}
    </div>
  );
};
