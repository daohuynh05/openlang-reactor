import { pinyin } from 'pinyin-pro';
import type { LanguageCode, WordToken } from '../types.js';
import { lemmatizeWord } from './lemmatizer.js';

const EN_TOKEN_REGEX = /([A-Za-z]+(?:['’][A-Za-z]+)?|[^A-Za-z]+)/g;
const ZH_CHAR_REGEX = /[\u4e00-\u9fff]/;

export function getPinyin(text: string): string {
  if (!ZH_CHAR_REGEX.test(text)) return '';
  try {
    return pinyin(text, { toneType: 'symbol', type: 'string' });
  } catch {
    return '';
  }
}

export function getPinyinTone(pinyinStr?: string): 1 | 2 | 3 | 4 | 5 {
  if (!pinyinStr) return 5;
  const firstSyllable = pinyinStr.trim().split(/\s+/)[0] || '';
  if (/[āōēīūǖ]/.test(firstSyllable)) return 1;
  if (/[áóéíúǘ]/.test(firstSyllable)) return 2;
  if (/[ǎǒěǐǔǚ]/.test(firstSyllable)) return 3;
  if (/[àòèìùǜ]/.test(firstSyllable)) return 4;
  return 5;
}

export function tokenizeText(text: string, lang: LanguageCode): WordToken[] {
  if (!text) return [];

  if (lang === 'zh') {
    if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
      const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
      const tokens: WordToken[] = [];
      for (const seg of segmenter.segment(text)) {
        const isZhWord = Boolean(seg.isWordLike && ZH_CHAR_REGEX.test(seg.segment));
        const py = isZhWord ? getPinyin(seg.segment) : undefined;
        tokens.push({
          text: seg.segment,
          lemma: isZhWord ? seg.segment : '',
          isWord: isZhWord,
          pinyin: py,
          tone: isZhWord ? getPinyinTone(py) : undefined,
        });
      }
      return tokens;
    }
    // Fallback char-by-char if Intl.Segmenter unavailable
    return Array.from(text).map((ch) => {
      const isZh = ZH_CHAR_REGEX.test(ch);
      const py = isZh ? getPinyin(ch) : undefined;
      return {
        text: ch,
        lemma: isZh ? ch : '',
        isWord: isZh,
        pinyin: py,
        tone: isZh ? getPinyinTone(py) : undefined,
      };
    });
  }

  // English tokenizer
  const matches = text.match(EN_TOKEN_REGEX) ?? [];
  return matches.map((part) => {
    const isWord = /^[A-Za-z]/.test(part);
    return {
      text: part,
      lemma: isWord ? lemmatizeWord(part, 'en') : '',
      isWord,
    };
  });
}
