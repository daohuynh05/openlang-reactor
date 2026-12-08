import { createSavedItemRecord, type FrequencyWord, type LanguageCode, type SavedItem } from '@openlang/shared';
import { EN_CORE_WORDS, ZH_CORE_WORDS } from './coreVocab';

export const EN_FREQUENCY_WORDS: FrequencyWord[] = EN_CORE_WORDS;
export const ZH_FREQUENCY_WORDS: FrequencyWord[] = ZH_CORE_WORDS;

export function getFrequencyList(lang: LanguageCode): FrequencyWord[] {
  return lang === 'zh' ? ZH_FREQUENCY_WORDS : EN_FREQUENCY_WORDS;
}

export function createStarterDemoItems(): SavedItem[] {
  return [
    createSavedItemRecord({
      language_code: 'en',
      item_type: 'word',
      text: 'resilient',
      lemma: 'resilient',
      translation: 'kiên cường, bền bỉ',
      phonetic: '/rɪˈzɪl.jənt/',
      stage: 'learning',
      color_tag: 'yellow',
      frequency_rank: 540,
      context_sentence: 'Building small daily habits makes you remarkably resilient.',
      context_translation: 'Xây dựng những thói quen nhỏ hằng ngày giúp bạn trở nên vô cùng kiên cường.',
      video_id: 'PZ7lDrwYdZc',
      video_title: 'Atomic Habits Summary',
      timestamp_sec: 125,
    }),
    createSavedItemRecord({
      language_code: 'en',
      item_type: 'word',
      text: 'consistent',
      lemma: 'consistent',
      translation: 'nhất quán, đều đặn',
      phonetic: '/kənˈsɪs.tənt/',
      stage: 'learning',
      color_tag: 'green',
      frequency_rank: 215,
      context_sentence: 'Being consistent beats being intense every single time.',
      context_translation: 'Đều đặn luôn chiến thắng sự cố gắng nhất thời.',
      video_id: 'PZ7lDrwYdZc',
      video_title: 'Atomic Habits Summary',
      timestamp_sec: 210,
    }),
    createSavedItemRecord({
      language_code: 'en',
      item_type: 'phrase',
      text: 'It boils down to showing up every single day.',
      lemma: 'it boils down to showing up every single day.',
      translation: 'Tóm lại tất cả chỉ quy về việc xuất hiện đều đặn mỗi ngày.',
      phonetic: '',
      stage: 'learning',
      color_tag: 'blue',
      context_sentence: 'It boils down to showing up every single day.',
      context_translation: 'Tóm lại tất cả chỉ quy về việc xuất hiện đều đặn mỗi ngày.',
      video_id: 'PZ7lDrwYdZc',
      video_title: 'Atomic Habits Summary',
      timestamp_sec: 315,
    }),
    createSavedItemRecord({
      language_code: 'zh',
      item_type: 'word',
      text: '坚持',
      lemma: '坚持',
      translation: 'kiên trì, giữ vững',
      phonetic: 'jiānchí',
      stage: 'learning',
      color_tag: 'yellow',
      frequency_rank: 240,
      context_sentence: '学语言最重要的是每天坚持。',
      context_translation: 'Điều quan trọng nhất khi học ngôn ngữ là kiên trì mỗi ngày.',
    }),
  ];
}
