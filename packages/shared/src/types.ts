export type LanguageCode = 'en' | 'zh';
export type NativeLanguageCode = 'vi' | 'en';
export type ItemType = 'word' | 'phrase';
export type WordStage = 'learning' | 'known' | 'ignored';
export type ColorTag = 'none' | 'green' | 'yellow' | 'red' | 'blue';
export type ReviewRating = 'again' | 'hard' | 'good' | 'easy';

export interface SavedItem {
  id: string;
  user_id?: string;
  language_code: LanguageCode;
  item_type: ItemType;
  text: string;
  lemma: string;
  translation: string;
  phonetic: string;
  notes: string;
  stage: WordStage;
  color_tag: ColorTag;
  frequency_rank?: number | null;
  context_sentence: string;
  context_translation: string;
  video_id: string;
  video_title: string;
  timestamp_sec: number;
  screenshot_url: string;
  srs_interval: number;
  srs_ease: number;
  srs_reps: number;
  next_review_at: string;
  created_at: string;
  updated_at: string;
}

export interface SubtitleCue {
  id: number;
  startSec: number;
  endSec: number;
  text: string;
  translation: string;
}

export interface WordToken {
  text: string;
  lemma: string;
  isWord: boolean;
  pinyin?: string;
  tone?: 1 | 2 | 3 | 4 | 5;
}

export interface DictDefinition {
  partOfSpeech: string;
  definition: string;
  example?: string;
}

export interface DictLookupResult {
  word: string;
  lemma: string;
  language: LanguageCode;
  phonetic: string;
  translation: string;
  frequencyRank?: number | null;
  definitions: DictDefinition[];
  audioUrl?: string;
}

export type ExplainMode = 'explain' | 'examples' | 'grammar';

export interface FrequencyWord {
  rank: number;
  word: string;
  lemma: string;
  translation: string;
  phonetic?: string;
  level?: string;
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export type SubtitleThemePreset = 'cinema' | 'netflix' | 'contrast' | 'light';

export const DEFAULT_AI_PROMPTS = [
  'Giải thích: Giải thích thật ngắn gọn (2-3 câu) nghĩa và sắc thái của <WORD> trong câu: <CONTEXT>',
  'Ví dụ: Cho 3 ví dụ ngắn gọn tự nhiên dùng <WORD> giống ngữ cảnh <CONTEXT>, mỗi câu kèm bản dịch tiếng Việt ngay dưới.',
  'Ngữ pháp: Giải thích ngắn gọn (2-3 gạch đầu dòng) từ loại, dạng chia và cấu trúc đi kèm của <WORD> trong câu: <CONTEXT>',
].join('\n');

export interface UserSettings {
  studyLang: LanguageCode;
  nativeLang: NativeLanguageCode;
  autoPause: boolean;
  showTranslation: boolean;
  blurTranslation: boolean;
  showPinyin: boolean;
  playbackRate: number;
  ttsRate: number;
  subtitleTheme: SubtitleThemePreset;
  primaryFontSize: number;
  transFontSize: number;
  primaryColor: string;
  transColor: string;
  bgOpacity: number;
  geminiApiKey: string;
  aiPrompts: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  webAppUrl: string;
}

export const DEFAULT_SETTINGS: UserSettings = {
  studyLang: 'en',
  nativeLang: 'vi',
  autoPause: false,
  showTranslation: true,
  blurTranslation: false,
  showPinyin: true,
  playbackRate: 1,
  ttsRate: 1,
  subtitleTheme: 'cinema',
  primaryFontSize: 28,
  transFontSize: 19,
  primaryColor: '#ffffff',
  transColor: '#e2e8f0',
  bgOpacity: 0.78,
  geminiApiKey: '',
  aiPrompts: DEFAULT_AI_PROMPTS,
  supabaseUrl: 'https://plxqbfgzaekviothmgrw.supabase.co',
  supabaseAnonKey: 'sb_publishable_z2u0qN2Av48O_FSQlYZmew_l6c2M2gI',
  webAppUrl: 'https://openlang-reactor.vercel.app',
};
