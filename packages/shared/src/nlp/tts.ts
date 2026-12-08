import type { LanguageCode } from '../types.js';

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

  // 1. Prefer high-quality natural voices by name (e.g. Samantha, Daniel, Tingting, Google US English)
  for (const keyword of preferredList) {
    const match = cleanVoices.find((v) => v.name.toLowerCase().includes(keyword));
    if (match) return match;
  }

  // 2. Next prefer exact locale default voice
  const localeDefault = cleanVoices.find((v) => v.default && v.lang.toLowerCase().startsWith(targetLocale));
  if (localeDefault) return localeDefault;

  // 3. Otherwise let the OS pick its own default natural voice for utterance.lang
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

  // Avoid unnecessary cancel() on iOS Safari when idle, as rapid cancel+speak can clip/warp audio
  if (synth.speaking || synth.pending) {
    synth.cancel();
    window.setTimeout(() => synth.speak(utterance), 60);
  } else {
    synth.speak(utterance);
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

  // Play real human dictionary pronunciation audio when available (crystal clear on iOS)
  if (audioUrl && audioUrl.startsWith('http')) {
    try {
      const audio = new Audio(audioUrl);
      audio.playbackRate = Math.min(1.5, Math.max(0.6, rate));
      activeAudioEl = audio;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          speakViaSynthesis(cleaned, lang, rate);
        });
      }
      return;
    } catch {
      // Fall through to Web Speech synthesis
    }
  }

  speakViaSynthesis(cleaned, lang, rate);
}
