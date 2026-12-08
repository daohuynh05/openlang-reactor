import type { LanguageCode } from '../types.js';

const DEFAULT_TTS_PROXY_URL = 'https://openlang-reactor.vercel.app/api/tts';

// Apple iOS/macOS novelty & robotic voices that sound distorted/warped when picked first alphabetically
const NOVELTY_VOICE_PATTERN =
  /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|ralph|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|princess|vicki|victoria|deranged|hysterical|pipe organ|agnes|bruce)\b/i;

const PREFERRED_EN_VOICES = [
  'samantha',
  'ava',
  'allison',
  'nicky',
  'aaron',
  'alex',
  'daniel',
  'karen',
  'moira',
  'serena',
  'martha',
  'google us english',
  'google uk english',
  'microsoft aria',
  'microsoft jenny',
  'microsoft guy',
  'natural',
  'enhanced',
  'premium',
];

const PREFERRED_ZH_VOICES = [
  'tingting',
  'ting-ting',
  'meijia',
  'sinji',
  'li-mu',
  'yu-shu',
  'google 普通话',
  'microsoft xiaoxiao',
  'natural',
  'enhanced',
  'premium',
];

let activeAudioEl: HTMLAudioElement | null = null;

function pickNaturalVoice(voices: SpeechSynthesisVoice[], lang: LanguageCode): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const targetPrefix = lang === 'zh' ? 'zh' : 'en';
  const targetLocale = lang === 'zh' ? 'zh-cn' : 'en-us';
  const preferredList = lang === 'zh' ? PREFERRED_ZH_VOICES : PREFERRED_EN_VOICES;

  const cleanVoices = voices.filter(
    (v) => v.lang.toLowerCase().startsWith(targetPrefix) && !NOVELTY_VOICE_PATTERN.test(v.name)
  );
  if (!cleanVoices.length) return null;

  for (const keyword of preferredList) {
    const match = cleanVoices.find((v) => v.name.toLowerCase().includes(keyword));
    if (match) return match;
  }

  const localeDefault = cleanVoices.find((v) => v.default && v.lang.toLowerCase().startsWith(targetLocale));
  if (localeDefault) return localeDefault;

  return null;
}

function speakViaSynthesis(cleaned: string, lang: LanguageCode, rate: number): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const synth = window.speechSynthesis;

  const utterance = new SpeechSynthesisUtterance(cleaned);
  utterance.lang = lang === 'zh' ? 'zh-CN' : 'en-US';
  utterance.rate = Math.min(1.8, Math.max(0.6, rate));
  utterance.pitch = 1;
  utterance.volume = 1;

  const voices = synth.getVoices();
  const preferredVoice = pickNaturalVoice(voices, lang);
  if (preferredVoice) {
    utterance.voice = preferredVoice;
  }

  if (synth.speaking || synth.pending) {
    synth.cancel();
    window.setTimeout(() => synth.speak(utterance), 60);
  } else {
    synth.speak(utterance);
  }
}

function playAudioUrl(url: string, rate: number, onFail: () => void): void {
  try {
    const audio = new Audio(url);
    audio.preload = 'auto';
    audio.playbackRate = Math.min(1.5, Math.max(0.6, rate));
    activeAudioEl = audio;
    audio.onerror = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      onFail();
    };
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        if (activeAudioEl === audio) activeAudioEl = null;
        onFail();
      });
    }
  } catch {
    onFail();
  }
}

export function speakText(text: string, lang: LanguageCode, rate = 1, audioUrl?: string): void {
  if (typeof window === 'undefined') return;
  const cleaned = text.trim();
  if (!cleaned) return;

  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    } catch {
      // ignore
    }
    activeAudioEl = null;
  }

  const proxyUrl = `${DEFAULT_TTS_PROXY_URL}?lang=${encodeURIComponent(lang)}&text=${encodeURIComponent(cleaned.slice(0, 800))}`;

  // 1. Prefer real human dictionary MP3 if explicitly provided
  if (audioUrl && audioUrl.startsWith('http')) {
    playAudioUrl(audioUrl, rate, () => {
      // 2. Fallback to smooth neural-like TTS proxy stream
      playAudioUrl(proxyUrl, rate, () => speakViaSynthesis(cleaned, lang, rate));
    });
    return;
  }

  // 2. Use smooth continuous MP3 stream from /api/tts (natural on iOS Safari & Chrome)
  playAudioUrl(proxyUrl, rate, () => {
    // 3. Offline fallback to filtered Web Speech synthesis
    speakViaSynthesis(cleaned, lang, rate);
  });
}
