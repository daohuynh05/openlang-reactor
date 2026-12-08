import type { LanguageCode } from '../types.js';

export function speakText(text: string, lang: LanguageCode, rate = 1): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const cleaned = text.trim();
  if (!cleaned) return;

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(cleaned);
  utterance.lang = lang === 'zh' ? 'zh-CN' : 'en-US';
  utterance.rate = Math.min(2, Math.max(0.5, rate));

  const voices = window.speechSynthesis.getVoices();
  const targetPrefix = lang === 'zh' ? 'zh' : 'en';
  const preferredVoice =
    voices.find((v) => v.lang.toLowerCase().startsWith(utterance.lang.toLowerCase())) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix));
  if (preferredVoice) {
    utterance.voice = preferredVoice;
  }

  window.speechSynthesis.speak(utterance);
}
