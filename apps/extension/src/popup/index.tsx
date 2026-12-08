import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  DEFAULT_AI_PROMPTS,
  DEFAULT_SETTINGS,
  type LanguageCode,
  type SubtitleThemePreset,
  type UserSettings,
} from '@openlang/shared';

const THEME_PRESETS: Array<{
  id: SubtitleThemePreset;
  label: string;
  desc: string;
  patch: Partial<UserSettings>;
}> = [
  {
    id: 'cinema',
    label: '🎬 Cinema Dark',
    desc: 'Kính mờ tối • 28px',
    patch: {
      subtitleTheme: 'cinema',
      primaryFontSize: 28,
      transFontSize: 19,
      primaryColor: '#ffffff',
      transColor: '#e2e8f0',
      bgOpacity: 0.78,
    },
  },
  {
    id: 'netflix',
    label: '🍿 Netflix Viền Đen',
    desc: 'Không hộp • 30px',
    patch: {
      subtitleTheme: 'netflix',
      primaryFontSize: 30,
      transFontSize: 20,
      primaryColor: '#fef08a',
      transColor: '#ffffff',
      bgOpacity: 0,
    },
  },
  {
    id: 'contrast',
    label: '⚡ Siêu Rõ (To)',
    desc: 'Nền đậm • 34px',
    patch: {
      subtitleTheme: 'contrast',
      primaryFontSize: 34,
      transFontSize: 22,
      primaryColor: '#ffffff',
      transColor: '#fde68a',
      bgOpacity: 0.92,
    },
  },
  {
    id: 'light',
    label: '☀️ Sáng Thanh Lịch',
    desc: 'Kính sáng • 27px',
    patch: {
      subtitleTheme: 'light',
      primaryFontSize: 27,
      transFontSize: 18,
      primaryColor: '#0f172a',
      transColor: '#334155',
      bgOpacity: 0.88,
    },
  },
];

const PRIMARY_COLOR_SWATCHES = ['#ffffff', '#fef08a', '#e0f2fe', '#d1fae5', '#0f172a'];
const TRANS_COLOR_SWATCHES = ['#e2e8f0', '#fde68a', '#bae6fd', '#cbd5e1', '#334155'];

function sendMsg<T>(message: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (res) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(res as T);
    });
  });
}

const Popup: React.FC = () => {
  const [enabled, setEnabled] = useState(true);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [itemCount, setItemCount] = useState(0);
  const [userEmail, setUserEmail] = useState<string>('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState('');
  const [showAppearance, setShowAppearance] = useState(true);
  const [showCloudConfig, setShowCloudConfig] = useState(false);

  const loadState = async () => {
    const res = await sendMsg<{
      ok: boolean;
      settings: UserSettings;
      items: unknown[];
      enabled: boolean;
      userEmail?: string;
    }>({ type: 'GET_STATE' });
    if (res?.ok) {
      setSettings(res.settings);
      setItemCount(res.items.length);
      setEnabled(res.enabled);
      setUserEmail(res.userEmail || '');
    }
  };

  useEffect(() => {
    loadState();
  }, []);

  const updateSettings = async (patch: Partial<UserSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await sendMsg({ type: 'UPDATE_SETTINGS', payload: patch });
  };

  const toggleEnabled = async () => {
    const next = !enabled;
    setEnabled(next);
    await sendMsg({ type: 'SET_ENABLED', enabled: next });
  };

  const handleAuth = async (mode: 'CLOUD_SIGN_IN' | 'CLOUD_SIGN_UP') => {
    setStatus('Đang xử lý...');
    const res = await sendMsg<{ ok: boolean; email?: string; error?: string }>({
      type: mode,
      email,
      password,
    });
    if (res.ok) {
      setStatus(mode === 'CLOUD_SIGN_IN' ? 'Đăng nhập & đồng bộ thành công!' : 'Đã đăng ký! Hãy kiểm tra email xác nhận.');
      await loadState();
    } else {
      setStatus(`Lỗi: ${res.error}`);
    }
  };

  const handleSync = async () => {
    setStatus('Đang đồng bộ...');
    const res = await sendMsg<{ ok: boolean; synced?: boolean; items?: unknown[]; error?: string }>({
      type: 'CLOUD_SYNC_NOW',
    });
    if (res.ok && res.synced) {
      setItemCount(res.items?.length ?? itemCount);
      setStatus('Đã đồng bộ đám mây!');
    } else {
      setStatus(res.error || 'Chưa đăng nhập Supabase.');
    }
  };

  const handleSignOut = async () => {
    await sendMsg({ type: 'CLOUD_SIGN_OUT' });
    setUserEmail('');
    setStatus('Đã đăng xuất.');
  };

  const openWebApp = () => {
    const url = (settings.webAppUrl || 'http://localhost:5173').replace(/\/$/, '') + '/saved-items';
    chrome.tabs.create({ url });
  };

  return (
    <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>OpenLang Reactor</div>
          <div style={{ fontSize: 11, color: '#94a3b8' }}>
            {itemCount} từ/cụm từ đã lưu • {userEmail ? `☁️ ${userEmail}` : '💾 Local Mode'}
          </div>
        </div>
        <button
          onClick={toggleEnabled}
          style={{
            padding: '5px 10px',
            borderRadius: 999,
            border: 'none',
            background: enabled ? '#7c3aed' : '#334155',
            color: '#fff',
            fontWeight: 600,
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          {enabled ? 'Đang BẬT' : 'Đang TẮT'}
        </button>
      </div>

      {/* Quick Open Web App */}
      <button
        onClick={openWebApp}
        style={{
          width: '100%',
          padding: '10px 12px',
          borderRadius: 10,
          border: 'none',
          background: 'linear-gradient(135deg, #7c3aed, #6366f1)',
          color: '#fff',
          fontWeight: 700,
          fontSize: 13,
          cursor: 'pointer',
        }}
      >
        📚 Mở trang Saved Items & Ôn tập ↗
      </button>

      {/* Study Language & Options */}
      <div style={{ background: '#1e293b', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: '#cbd5e1' }}>Ngôn ngữ đang học</span>
          <select
            value={settings.studyLang}
            onChange={(e) => updateSettings({ studyLang: e.target.value as LanguageCode })}
            style={{ background: '#0f172a', color: '#fff', border: '1px solid #334155', borderRadius: 6, padding: '4px 8px', fontSize: 12 }}
          >
            <option value="en">🇬🇧 Tiếng Anh (EN)</option>
            <option value="zh">🇨🇳 Tiếng Trung (ZH)</option>
          </select>
        </div>

        <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#cbd5e1', cursor: 'pointer' }}>
          <span>Hiện bản dịch tiếng Việt</span>
          <input
            type="checkbox"
            checked={settings.showTranslation}
            onChange={(e) => updateSettings({ showTranslation: e.target.checked })}
          />
        </label>

        <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#cbd5e1', cursor: 'pointer' }}>
          <span>Làm mờ bản dịch luyện nghe (E)</span>
          <input
            type="checkbox"
            checked={settings.blurTranslation}
            onChange={(e) => updateSettings({ blurTranslation: e.target.checked })}
          />
        </label>

        <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#cbd5e1', cursor: 'pointer' }}>
          <span>Hiện Pinyin (Tiếng Trung)</span>
          <input
            type="checkbox"
            checked={settings.showPinyin}
            onChange={(e) => updateSettings({ showPinyin: e.target.checked })}
          />
        </label>

        <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#cbd5e1', cursor: 'pointer' }}>
          <span>Auto-Pause cuối mỗi câu (Q)</span>
          <input
            type="checkbox"
            checked={settings.autoPause}
            onChange={(e) => updateSettings({ autoPause: e.target.checked })}
          />
        </label>
      </div>

      {/* Subtitle Appearance & Presets */}
      <button
        onClick={() => setShowAppearance((v) => !v)}
        style={{
          background: '#1e293b',
          border: '1px solid #334155',
          color: '#e2e8f0',
          borderRadius: 8,
          padding: '7px 10px',
          fontSize: 12,
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        🎨 Giao diện phụ đề (Theme & Cỡ chữ) {showAppearance ? '▲' : '▼'}
      </button>

      {showAppearance && (
        <div style={{ background: '#1e293b', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* 4 Preset Theme Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            {THEME_PRESETS.map((preset) => {
              const active = settings.subtitleTheme === preset.id;
              return (
                <button
                  key={preset.id}
                  onClick={() => updateSettings(preset.patch)}
                  style={{
                    textAlign: 'left',
                    padding: '7px 8px',
                    borderRadius: 8,
                    border: active ? '1.5px solid #a78bfa' : '1px solid #334155',
                    background: active ? 'rgba(124, 58, 237, 0.22)' : '#0f172a',
                    color: '#f8fafc',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 11.5, fontWeight: 700 }}>{preset.label}</div>
                  <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>{preset.desc}</div>
                </button>
              );
            })}
          </div>

          {/* Font Size Sliders */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#cbd5e1' }}>
              <span>Cỡ chữ phụ đề chính</span>
              <strong>{settings.primaryFontSize}px</strong>
            </div>
            <input
              type="range"
              min={18}
              max={42}
              value={settings.primaryFontSize}
              onChange={(e) => updateSettings({ primaryFontSize: Number(e.target.value) })}
              style={{ width: '100%', accentColor: '#7c3aed' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#cbd5e1' }}>
              <span>Cỡ chữ bản dịch</span>
              <strong>{settings.transFontSize}px</strong>
            </div>
            <input
              type="range"
              min={13}
              max={30}
              value={settings.transFontSize}
              onChange={(e) => updateSettings({ transFontSize: Number(e.target.value) })}
              style={{ width: '100%', accentColor: '#7c3aed' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#cbd5e1' }}>
              <span>Độ đậm nền khung</span>
              <strong>{Math.round((settings.bgOpacity ?? 0.78) * 100)}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={95}
              value={Math.round((settings.bgOpacity ?? 0.78) * 100)}
              onChange={(e) => updateSettings({ bgOpacity: Number(e.target.value) / 100 })}
              style={{ width: '100%', accentColor: '#7c3aed' }}
            />
          </div>

          {/* Text Color Swatches */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#cbd5e1' }}>
            <span>Màu chữ chính</span>
            <div style={{ display: 'flex', gap: 5 }}>
              {PRIMARY_COLOR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  onClick={() => updateSettings({ primaryColor: hex })}
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 999,
                    background: hex,
                    border: settings.primaryColor === hex ? '2px solid #a78bfa' : '1px solid #475569',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#cbd5e1' }}>
            <span>Màu chữ dịch</span>
            <div style={{ display: 'flex', gap: 5 }}>
              {TRANS_COLOR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  onClick={() => updateSettings({ transColor: hex })}
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 999,
                    background: hex,
                    border: settings.transColor === hex ? '2px solid #a78bfa' : '1px solid #475569',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Cloud Sync & AI Key Toggle */}
      <button
        onClick={() => setShowCloudConfig((v) => !v)}
        style={{
          background: '#1e293b',
          border: '1px solid #334155',
          color: '#e2e8f0',
          borderRadius: 8,
          padding: '7px 10px',
          fontSize: 12,
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        ☁️ Tài khoản Đồng bộ & AI Key {showCloudConfig ? '▲' : '▼'}
      </button>

      {showCloudConfig && (
        <div style={{ background: '#1e293b', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <input
            placeholder="Gemini API Key (tùy chọn cho AI dịch & giải thích)"
            type="password"
            value={settings.geminiApiKey}
            onChange={(e) => updateSettings({ geminiApiKey: e.target.value })}
            style={inputStyle}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>AI Prompts (&lt;WORD&gt;, &lt;CONTEXT&gt;)</span>
            <button
              onClick={() => updateSettings({ aiPrompts: DEFAULT_AI_PROMPTS })}
              style={{ border: 'none', background: 'transparent', color: '#a78bfa', fontSize: 10, cursor: 'pointer' }}
            >
              Mặc định
            </button>
          </div>
          <textarea
            rows={4}
            value={settings.aiPrompts ?? DEFAULT_AI_PROMPTS}
            onChange={(e) => updateSettings({ aiPrompts: e.target.value })}
            style={{ ...inputStyle, fontFamily: 'monospace', fontSize: 11, resize: 'vertical' }}
          />

          {userEmail ? (
            <div style={{ display: 'flex', gap: 6 }}>
              <button onClick={handleSync} style={{ ...btnStyle, background: '#16a34a', flex: 1 }}>
                ↻ Đồng bộ ngay
              </button>
              <button onClick={handleSignOut} style={{ ...btnStyle, background: '#475569' }}>
                Đăng xuất
              </button>
            </div>
          ) : (
            <>
              <input
                placeholder="Email tài khoản"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={inputStyle}
              />
              <input
                placeholder="Mật khẩu"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={inputStyle}
              />
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={() => handleAuth('CLOUD_SIGN_IN')} style={{ ...btnStyle, background: '#7c3aed', flex: 1 }}>
                  Đăng nhập
                </button>
                <button onClick={() => handleAuth('CLOUD_SIGN_UP')} style={{ ...btnStyle, background: '#334155', flex: 1 }}>
                  Đăng ký
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {status && <div style={{ fontSize: 11, color: '#a78bfa', textAlign: 'center' }}>{status}</div>}
    </div>
  );
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '6px 8px',
  borderRadius: 6,
  border: '1px solid #334155',
  background: '#0f172a',
  color: '#f8fafc',
  fontSize: 12,
};

const btnStyle: React.CSSProperties = {
  padding: '7px 10px',
  borderRadius: 6,
  border: 'none',
  color: '#fff',
  fontWeight: 600,
  fontSize: 12,
  cursor: 'pointer',
};

const root = createRoot(document.getElementById('root')!);
root.render(<Popup />);
