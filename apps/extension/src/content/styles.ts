export const SHADOW_STYLES = `
:host {
  all: initial;
  font-family: "YouTube Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  color: #f8fafc;
  -webkit-font-smoothing: antialiased;
}

* {
  box-sizing: border-box;
}

/* In-player subtitle overlay (mounted inside #movie_player, safely bounded between top & YouTube's scrubber bar) */
.olr-player-overlay {
  position: absolute;
  top: 8px;
  left: 50%;
  bottom: 64px;
  transform: translateX(-50%);
  z-index: 60;
  max-width: min(860px, 90%);
  width: max-content;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
  user-select: text;
}

/* Unified cinema-grade bilingual subtitle box with customizable CSS vars */
.olr-sub-card {
  flex-shrink: 0;
  pointer-events: auto;
  background: var(--olr-bg, rgba(10, 12, 16, 0.78));
  backdrop-filter: blur(var(--olr-blur, 8px));
  -webkit-backdrop-filter: blur(var(--olr-blur, 8px));
  border: 1px solid var(--olr-border, rgba(255, 255, 255, 0.08));
  border-radius: 10px;
  padding: 9px 20px 10px;
  box-shadow: var(--olr-shadow, 0 8px 28px rgba(0, 0, 0, 0.45));
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  transition: background 0.18s ease, border-color 0.18s ease;
}

.olr-sub-card.theme-netflix {
  background: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  border-color: transparent;
  box-shadow: none;
  padding: 4px 12px;
}

.olr-sub-card.theme-netflix .olr-line-primary {
  text-shadow:
    0 2px 6px rgba(0, 0, 0, 0.98),
    0 0 3px rgba(0, 0, 0, 0.95),
    1px 1px 0 rgba(0, 0, 0, 0.9),
    -1px -1px 0 rgba(0, 0, 0, 0.9);
}

.olr-sub-card.theme-netflix .olr-line-trans {
  text-shadow:
    0 2px 5px rgba(0, 0, 0, 0.98),
    0 0 3px rgba(0, 0, 0, 0.95);
}

.olr-sub-card.theme-light {
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.25);
}

.olr-sub-card.theme-light .olr-line-primary,
.olr-sub-card.theme-light .olr-line-trans {
  text-shadow: none;
}

.olr-line-primary {
  font-size: var(--olr-primary-size, 28px);
  line-height: 1.38;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--olr-primary-color, #ffffff);
  text-align: center;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: flex-end;
  gap: 1px;
}

.olr-line-trans {
  font-size: var(--olr-trans-size, 19px);
  line-height: 1.38;
  font-weight: 400;
  color: var(--olr-trans-color, rgba(226, 232, 240, 0.9));
  text-align: center;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.7);
  transition: filter 0.16s ease, opacity 0.16s ease;
}

.olr-line-trans.blurred {
  filter: blur(7px);
  opacity: 0.72;
  cursor: pointer;
}

.olr-line-trans.blurred:hover {
  filter: blur(0);
  opacity: 1;
}

.olr-word {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  padding: 0 3px;
  border-radius: 5px;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease, transform 0.1s ease;
}

.olr-word:hover {
  background: rgba(255, 255, 255, 0.16);
  color: #fde047;
}

/* Automatic frequency rank tinting (unsaved words) */
.olr-word.rank-mid {
  color: #fdba74;
}

.olr-word.rank-rare {
  color: #d8b4fe;
}

.olr-word.stage-learning {
  color: #fdba74;
  background: rgba(245, 158, 11, 0.18);
  box-shadow: inset 0 -2px 0 #f59e0b;
}

.olr-word.stage-known {
  color: #86efac;
}

.olr-word.tag-green { color: #86efac; background: rgba(34, 197, 94, 0.22); }
.olr-word.tag-yellow { color: #fde047; background: rgba(234, 179, 8, 0.22); }
.olr-word.tag-red { color: #fca5a5; background: rgba(239, 68, 68, 0.24); }
.olr-word.tag-blue { color: #c4b5fd; background: rgba(139, 92, 246, 0.25); }

.olr-pinyin {
  font-size: 10.5px;
  font-weight: 500;
  color: #c4b5fd;
  line-height: 1.1;
}

.olr-punct {
  white-space: pre-wrap;
}

/* Sleek auto-hiding controls bar (only fades in when hovering subtitle area) */
.olr-controls-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  background: rgba(15, 18, 24, 0.86);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 999px;
  padding: 3px 6px;
  font-size: 11px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
  opacity: 0;
  transform: translateY(4px);
  pointer-events: none;
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.olr-player-overlay:hover .olr-controls-bar,
.olr-controls-bar.always-show {
  opacity: 1;
  transform: translateY(0);
  pointer-events: auto;
}

.olr-divider {
  width: 1px;
  height: 14px;
  background: rgba(255, 255, 255, 0.12);
  margin: 0 3px;
}

.olr-btn {
  border: none;
  background: transparent;
  color: #cbd5e1;
  padding: 4px 8px;
  border-radius: 999px;
  cursor: pointer;
  font-size: 11px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: background 0.14s ease, color 0.14s ease;
}

.olr-btn:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}

.olr-btn.active {
  background: rgba(139, 92, 246, 0.3);
  color: #e9d5ff;
  box-shadow: inset 0 0 0 1px rgba(167, 139, 250, 0.45);
}

/* Docked Right Transcript Sidebar (sits in the reserved 360px right strip — works in BOTH Normal & Theater mode!) */
.olr-sidebar {
  position: fixed;
  top: 56px;
  right: 0;
  bottom: 0;
  width: 360px;
  z-index: 2147483635;
  background: #12141a;
  border-left: 1px solid rgba(255, 255, 255, 0.1);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: #e5e7eb;
}

.olr-sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: #0e1015;
  font-size: 13px;
  font-weight: 700;
  color: #f8fafc;
}

/* Dictionary Popup floating right above the subtitle inside #movie_player (auto-fits player height!) */
.olr-dict-popup {
  flex: 0 1 auto;
  min-height: 0;
  width: 390px;
  max-width: 92vw;
  max-height: min(440px, 100%);
  pointer-events: auto;
  background: rgba(20, 22, 28, 0.96);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(167, 139, 250, 0.35);
  border-radius: 14px;
  box-shadow: 0 20px 55px rgba(0, 0, 0, 0.72);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: #e5e7eb;
  margin-bottom: 6px;
}

.olr-dict-popup-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(14, 16, 21, 0.85);
  font-size: 12px;
  font-weight: 700;
  color: #cbd5e1;
}

.olr-dict-popup-body {
  flex: 1;
  overflow-y: auto;
  padding: 9px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.olr-dict-popup-body > * {
  flex-shrink: 0;
}

/* Floating launcher pill on right edge when sidebar is closed */
.olr-fab {
  position: fixed;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  z-index: 2147483630;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-right: none;
  background: rgba(15, 18, 26, 0.88);
  backdrop-filter: blur(10px);
  color: #e2e8f0;
  padding: 10px 8px 10px 10px;
  border-radius: 12px 0 0 12px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 700;
  box-shadow: -4px 4px 20px rgba(0, 0, 0, 0.4);
  transition: background 0.15s ease, padding-right 0.15s ease;
}

.olr-fab:hover {
  background: rgba(124, 58, 237, 0.92);
  color: #ffffff;
  padding-right: 12px;
}

.olr-sidebar-tabs {
  display: flex;
  align-items: center;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(14, 16, 21, 0.8);
}

.olr-tab-btn {
  flex: 1;
  border: none;
  background: transparent;
  color: #94a3b8;
  padding: 12px 10px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition: color 0.15s ease, border-color 0.15s ease;
}

.olr-tab-btn:hover {
  color: #e2e8f0;
}

.olr-tab-btn.active {
  color: #ffffff;
  border-bottom-color: #a78bfa;
  background: rgba(139, 92, 246, 0.08);
}

.olr-sidebar-body {
  flex: 1;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* Dictionary Panel */
.olr-dict-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}

.olr-dict-word {
  font-size: 19px;
  font-weight: 700;
  color: #fde047;
  line-height: 1.15;
}

.olr-dict-phonetic {
  font-size: 12px;
  color: #a78bfa;
  margin-top: 2px;
}

.olr-dict-trans {
  font-size: 14px;
  font-weight: 500;
  color: #f1f5f9;
  margin-top: 4px;
}

/* Frequency Rank Bar */
.olr-rank-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.olr-rank-track {
  flex: 1;
  height: 5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.olr-rank-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.25s ease;
}

.olr-rank-num {
  font-size: 11px;
  font-weight: 600;
  color: #94a3b8;
  font-family: ui-monospace, SFMono-Regular, monospace;
}

/* Stage + Color Tags */
.olr-stage-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.olr-stage-group {
  display: flex;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
}

.olr-stage-icon-btn {
  border: none;
  background: transparent;
  color: #94a3b8;
  padding: 6px 12px;
  font-size: 13px;
  cursor: pointer;
  border-right: 1px solid rgba(255, 255, 255, 0.08);
  transition: background 0.12s ease, color 0.12s ease;
}

.olr-stage-icon-btn:last-child { border-right: none; }
.olr-stage-icon-btn:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
.olr-stage-icon-btn.sel-known { background: rgba(34, 197, 94, 0.22); color: #4ade80; }
.olr-stage-icon-btn.sel-learning { background: rgba(245, 158, 11, 0.24); color: #fbbf24; }
.olr-stage-icon-btn.sel-ignored { background: rgba(148, 163, 184, 0.22); color: #cbd5e1; }

.olr-tags-inline {
  display: flex;
  align-items: center;
  gap: 5px;
}

.olr-dot {
  width: 16px;
  height: 16px;
  border-radius: 999px;
  border: 2px solid transparent;
  cursor: pointer;
  transition: transform 0.12s ease;
}

.olr-dot.active {
  border-color: #ffffff;
  transform: scale(1.15);
}

/* 3 AI Study Tabs: Giải thích | Ví dụ | Ngữ pháp */
.olr-study-card {
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(167, 139, 250, 0.25);
  border-radius: 10px;
  overflow: hidden;
}

.olr-study-tabs {
  display: flex;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(0, 0, 0, 0.2);
}

.olr-study-tab {
  flex: 1;
  border: none;
  background: transparent;
  color: #94a3b8;
  padding: 8px 6px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  border-bottom: 2px solid transparent;
}

.olr-study-tab.active {
  color: #ffffff;
  border-bottom-color: #38bdf8;
}

.olr-study-body {
  padding: 10px 12px;
  font-size: 12.5px;
  line-height: 1.55;
  color: #e2e8f0;
  white-space: pre-wrap;
}

/* POS Definitions */
.olr-pos-section {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 10px;
  font-size: 12.5px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.olr-pos-tag {
  color: #94a3b8;
  font-style: italic;
  margin-right: 4px;
}

.olr-ext-links {
  display: flex;
  gap: 10px;
  padding-top: 4px;
  font-size: 12px;
  font-weight: 600;
}

.olr-ext-links a {
  text-decoration: none;
}

.olr-ext-links a:hover {
  text-decoration: underline;
}

/* Examples: Current text */
.olr-examples-box {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.olr-examples-title {
  font-size: 11px;
  font-weight: 700;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  background: rgba(255, 255, 255, 0.05);
  padding: 5px 8px;
  border-radius: 6px;
}

.olr-example-item {
  font-size: 12.5px;
  line-height: 1.45;
  color: #cbd5e1;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
}

.olr-example-item:hover {
  background: rgba(255, 255, 255, 0.07);
}

.olr-example-hl {
  background: rgba(168, 85, 247, 0.3);
  color: #f5d0fe;
  padding: 0 3px;
  border-radius: 3px;
  font-weight: 600;
}

/* Transcript list */
.olr-cue-row {
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid transparent;
  cursor: pointer;
  transition: background 0.12s ease;
}

.olr-cue-row:hover {
  background: rgba(255, 255, 255, 0.07);
}

.olr-cue-row.current {
  background: rgba(139, 92, 246, 0.18);
  border-color: rgba(167, 139, 250, 0.5);
}

.olr-cue-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 6px;
}

.olr-cue-text {
  font-size: 13px;
  line-height: 1.45;
  color: #f8fafc;
}

.olr-cue-trans {
  font-size: 12px;
  color: #94a3b8;
  margin-top: 3px;
}

.olr-badge {
  background: rgba(139, 92, 246, 0.85);
  color: #fff;
  font-size: 10px;
  padding: 2px 7px;
  border-radius: 999px;
  font-weight: 600;
}

.olr-toast {
  position: fixed;
  top: 72px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2147483647;
  background: rgba(15, 23, 42, 0.92);
  border: 1px solid rgba(167, 139, 250, 0.45);
  color: #f8fafc;
  padding: 7px 14px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
`;
