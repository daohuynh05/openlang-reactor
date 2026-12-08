import { describe, it, expect } from 'vitest';
import {
  lemmatizeWord,
  tokenizeText,
  getPinyin,
  calculateNextReview,
  exportToCsv,
  exportToAnkiTsv,
  exportToJson,
  parseJsonBackup,
  createSavedItemRecord,
  mergeSavedItems,
} from '../index.js';

describe('NLP Lemmatizer & Tokenizer', () => {
  it('lemmatizes English irregular verbs and inflections', () => {
    expect(lemmatizeWord('went', 'en')).toBe('go');
    expect(lemmatizeWord('running', 'en')).toBe('run');
    expect(lemmatizeWord('houses', 'en')).toBe('house');
    expect(lemmatizeWord('studies', 'en')).toBe('study');
    expect(lemmatizeWord('children', 'en')).toBe('child');
  });

  it('tokenizes English sentences preserving punctuation', () => {
    const tokens = tokenizeText("Don't stop running!", 'en');
    const words = tokens.filter((t) => t.isWord);
    expect(words.map((w) => w.text)).toEqual(["Don't", 'stop', 'running']);
    expect(words[2].lemma).toBe('run');
  });

  it('segments Chinese text and attaches Pinyin', () => {
    const tokens = tokenizeText('我喜欢学习中文。', 'zh');
    const words = tokens.filter((t) => t.isWord);
    expect(words.length).toBeGreaterThanOrEqual(3);
    expect(words[0].pinyin).toBeTruthy();
    expect(getPinyin('你好')).toContain('nǐ');
  });
});

describe('SM-2 Spaced Repetition', () => {
  it('schedules intervals correctly for again/good/easy', () => {
    const base = { srs_interval: 0, srs_ease: 2.5, srs_reps: 0 };
    const now = new Date('2026-01-01T00:00:00.000Z');

    const good1 = calculateNextReview(base, 'good', now);
    expect(good1.srs_interval).toBe(1);
    expect(good1.srs_reps).toBe(1);

    const good2 = calculateNextReview(good1, 'good', now);
    expect(good2.srs_interval).toBe(6);
    expect(good2.srs_reps).toBe(2);

    const again = calculateNextReview(good2, 'again', now);
    expect(again.srs_reps).toBe(0);
    expect(again.srs_interval).toBe(1);
  });
});

describe('Exporters & Sync Merge', () => {
  it('exports CSV, Anki TSV, and round-trips JSON backup', () => {
    const item = createSavedItemRecord({
      language_code: 'en',
      item_type: 'word',
      text: 'resilient',
      lemma: 'resilient',
      translation: 'kiên cường, bền bỉ',
      phonetic: '/rɪˈzɪl.jənt/',
      context_sentence: 'She is remarkably resilient.',
      video_id: 'dQw4w9WgXcQ',
      timestamp_sec: 42,
      color_tag: 'green',
    });

    const csv = exportToCsv([item]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('resilient');
    expect(csv).toContain('https://youtu.be/dQw4w9WgXcQ?t=42');

    const tsv = exportToAnkiTsv([item]);
    expect(tsv.split('\t').length).toBe(3);
    expect(tsv).toContain('OpenLangReactor');

    const json = exportToJson([item]);
    const restored = parseJsonBackup(json);
    expect(restored.length).toBe(1);
    expect(restored[0].lemma).toBe('resilient');
  });

  it('merges local and remote items keeping newer updated_at', () => {
    const older = createSavedItemRecord({
      language_code: 'en',
      item_type: 'word',
      text: 'focus',
      lemma: 'focus',
      translation: 'tập trung',
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    const newer = {
      ...older,
      translation: 'sự tập trung, tiêu điểm',
      updated_at: '2026-01-02T00:00:00.000Z',
    };

    const merged = mergeSavedItems([older], [newer]);
    expect(merged.length).toBe(1);
    expect(merged[0].translation).toBe('sự tập trung, tiêu điểm');
  });
});
