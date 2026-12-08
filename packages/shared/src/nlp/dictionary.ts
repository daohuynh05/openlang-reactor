import { DEFAULT_AI_PROMPTS, type DictDefinition, type DictLookupResult, type ExplainMode, type LanguageCode, type NativeLanguageCode } from '../types.js';
import { lemmatizeWord } from './lemmatizer.js';
import { getPinyin } from './tokenizer.js';

export interface CustomAiPrompt {
  id: string;
  label: string;
  template: string;
}

export function parseAiPrompts(raw?: string): CustomAiPrompt[] {
  const source = (raw && raw.trim() ? raw : DEFAULT_AI_PROMPTS).split(/\r?\n/);
  const list: CustomAiPrompt[] = [];
  for (let i = 0; i < source.length; i++) {
    const line = source[i].trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const label = line.slice(0, colonIdx).trim();
    const template = line.slice(colonIdx + 1).trim();
    if (label && template) {
      list.push({ id: `p_${i}_${label}`, label, template });
    }
  }
  return list.length > 0
    ? list
    : [{ id: 'p_0_default', label: 'Giải thích', template: 'Vui lòng giải thích cách sử dụng từ <WORD> trong câu này: <CONTEXT>' }];
}

export async function translateText(
  text: string,
  sourceLang: LanguageCode | 'auto',
  targetLang: NativeLanguageCode = 'vi'
): Promise<string> {
  const cleaned = text.trim();
  if (!cleaned) return '';

  const sl = sourceLang === 'zh' ? 'zh-CN' : sourceLang;
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(cleaned)}`;

  try {
    const res = await fetch(url);
    if (!res.ok) return '';
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return '';
    return (data[0] as Array<[string]>).map((seg) => seg[0] ?? '').join('').trim();
  } catch {
    return '';
  }
}

/**
 * Translates a batch of subtitle lines with 1-to-1 alignment.
 * Joins lines with newline; if line count mismatches, falls back per-line so alignment is always exact.
 */
export async function translateBatch(
  texts: string[],
  sourceLang: LanguageCode | 'auto',
  targetLang: NativeLanguageCode = 'vi'
): Promise<string[]> {
  if (texts.length === 0) return [];
  const sanitized = texts.map((t) => t.replace(/\r?\n+/g, ' ').trim());
  const joined = sanitized.join('\n');

  const combined = await translateText(joined, sourceLang, targetLang);
  if (combined) {
    const split = combined.split(/\r?\n/).map((s) => s.trim());
    if (split.length === sanitized.length) {
      return split;
    }
  }

  // Exact per-line fallback if newline count shifted
  return Promise.all(sanitized.map((line) => translateText(line, sourceLang, targetLang)));
}

export const DEFAULT_AI_PROXY_URL = 'https://openlang-reactor.vercel.app/api/ai-proxy';

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function callGeminiPrompt(
  prompt: string,
  opts: { apiKey?: string; accessToken?: string; jsonMode?: boolean; maxTokens?: number; proxyUrl?: string }
): Promise<string> {
  const key = opts.apiKey?.trim();
  const maxTokens = opts.maxTokens ?? 640;
  if (key) {
    // Auto-detect BYOK provider by key prefix (Cerebras / Groq / DeepSeek / Gemini)
    if (key.startsWith('csk-') || key.startsWith('gsk_') || key.startsWith('sk-')) {
      const endpoint = key.startsWith('csk-')
        ? 'https://api.cerebras.ai/v1/chat/completions'
        : key.startsWith('gsk_')
          ? 'https://api.groq.com/openai/v1/chat/completions'
          : 'https://api.deepseek.com/chat/completions';

      const candidates: Array<{ model: string; extra?: Record<string, unknown> }> = key.startsWith('csk-')
        ? [{ model: 'qwen-3-32b' }]
        : key.startsWith('gsk_')
          ? [
              { model: 'openai/gpt-oss-120b', extra: { reasoning_effort: 'low' } },
              { model: 'openai/gpt-oss-20b', extra: { reasoning_effort: 'low' } },
              { model: 'qwen/qwen3.8-27b', extra: { reasoning_effort: 'none' } },
            ]
          : [{ model: 'deepseek-chat' }];

      const timeoutMs = maxTokens > 1024 ? 5000 : 2500;
      let lastErr: Error | null = null;
      for (const c of candidates) {
        try {
          const res = await fetchWithTimeout(
            endpoint,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${key}`,
              },
              body: JSON.stringify({
                model: c.model,
                messages: [{ role: 'user', content: prompt }],
                temperature: opts.jsonMode ? 0.2 : 0.4,
                max_tokens: maxTokens,
                ...(opts.jsonMode ? { response_format: { type: 'json_object' } } : {}),
                ...(c.extra || {}),
              }),
            },
            timeoutMs
          );
          if (res.ok) {
            const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
            const text = data.choices?.[0]?.message?.content?.trim() || '';
            if (text) return text;
          } else {
            const errText = await res.text();
            lastErr = new Error(`AI API lỗi (${res.status}): ${errText.slice(0, 160)}`);
            console.warn(`[OpenLang][AI] ${c.model} failed:`, lastErr.message);
          }
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error(String(err));
          console.warn(`[OpenLang][AI] ${c.model} timeout/error:`, lastErr.message);
        }
      }
      throw lastErr || new Error('Không nhận được phản hồi từ AI API.');
    }

    const callGeminiModel = async (model: string) => {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
      const generationConfig: Record<string, unknown> = {
        maxOutputTokens: maxTokens,
        ...(opts.jsonMode ? { responseMimeType: 'application/json' } : {}),
      };
      const res = await fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig,
          }),
        },
        3500
      );
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Gemini ${model} lỗi (${res.status}): ${errText.slice(0, 160)}`);
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
    };

    try {
      return await callGeminiModel('gemini-3.5-flash-lite');
    } catch (err) {
      console.warn('[OpenLang][AI] gemini-3.5-flash-lite failed, falling back to 3.1-flash-lite:', err);
      return await callGeminiModel('gemini-3.1-flash-lite');
    }
  }

  if (opts.accessToken?.trim()) {
    const proxyRes = await fetchWithTimeout(
      opts.proxyUrl || DEFAULT_AI_PROXY_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${opts.accessToken.trim()}`,
        },
        body: JSON.stringify({ prompt, jsonMode: Boolean(opts.jsonMode), maxTokens }),
      },
      maxTokens > 1024 ? 8000 : 4500
    );
    const data = (await proxyRes.json()) as { text?: string; error?: string };
    if (!proxyRes.ok) {
      throw new Error(data.error || `AI Proxy lỗi (${proxyRes.status})`);
    }
    return data.text?.trim() || '';
  }

  throw new Error('Hãy đăng nhập để dùng AI miễn phí có sẵn, hoặc nhập Gemini API Key riêng trong Cài đặt.');
}

/**
 * Context-aware batch subtitle translation using Gemini 2.5 Flash.
 * Translates consecutive lines together using video title so pronouns & domain terms stay natural and coherent.
 */
export async function translateBatchWithGemini(
  texts: string[],
  videoTitle: string,
  sourceLang: LanguageCode | 'auto',
  targetLang: NativeLanguageCode,
  apiKey: string,
  accessToken?: string
): Promise<string[] | null> {
  if ((!apiKey.trim() && !accessToken?.trim()) || texts.length === 0) return null;

  const srcName = sourceLang === 'zh' ? 'tiếng Trung' : 'tiếng Anh';
  const tgtName = targetLang === 'vi' ? 'tiếng Việt' : 'tiếng Anh';
  const numbered = texts.map((t, i) => `${i + 1}. ${t}`).join('\n');

  const prompt = [
    `Bạn là biên dịch viên phụ đề YouTube dịch từ ${srcName} sang ${tgtName}.`,
    videoTitle ? `Tiêu đề video: "${videoTitle}"` : '',
    `Dịch ĐỘC LẬP TỪNG DÒNG dưới đây sang ${tgtName}.`,
    `QUY TẮC BẮT BUỘC: Mỗi số thứ tự (1..${texts.length}) CHỈ dịch ĐÚNG nội dung của dòng đó. TUYỆT ĐỐI KHÔNG gộp 2 dòng thành 1, KHÔNG đẩy nội dung dòng sau lên dòng trước.`,
    `CHỈ trả về 1 JSON object có đúng các key "1" đến "${texts.length}": {"1": "bản dịch dòng 1", "2": "bản dịch dòng 2", ...}.`,
    numbered,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const rawText = await callGeminiPrompt(prompt, { apiKey, accessToken, jsonMode: true, maxTokens: 2048 });
    if (!rawText) return null;

    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned) as unknown;

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      // Check exact 1..N keyed object first (prevents line shifting!)
      const mapped = texts.map((_, i) => {
        const val = obj[String(i + 1)] ?? obj[String(i)];
        return typeof val === 'string' ? val.trim() : '';
      });
      const filledCount = mapped.filter(Boolean).length;
      if (filledCount === texts.length) {
        return mapped;
      }
      if (Array.isArray(obj.translations) && obj.translations.length === texts.length) {
        return obj.translations.map((s) => String(s ?? '').trim());
      }
    } else if (Array.isArray(parsed) && parsed.length === texts.length) {
      return parsed.map((s) => String(s ?? '').trim());
    }

    console.warn('[OpenLang][translateBatchWithGemini] Output did not match exact 1..N keys:', texts.length);
    return null;
  } catch (err) {
    console.error('[OpenLang][translateBatchWithGemini] Failed:', err);
    return null;
  }
}

export async function fetchWordFrequencyRank(lemma: string, lang: LanguageCode): Promise<number | null> {
  if (lang !== 'en' || !lemma || lemma.includes(' ')) return null;
  try {
    const res = await fetch(
      `https://api.datamuse.com/words?sp=${encodeURIComponent(lemma.toLowerCase())}&md=f&max=1`
    );
    if (!res.ok) return null;
    const arr = (await res.json()) as Array<{ word?: string; tags?: string[] }>;
    const first = arr?.[0];
    if (!first || first.word?.toLowerCase() !== lemma.toLowerCase()) return null;
    const fTag = first.tags?.find((t) => t.startsWith('f:'));
    if (!fTag) return null;
    const freqPerMillion = Number(fTag.slice(2));
    if (!Number.isFinite(freqPerMillion) || freqPerMillion <= 0) return null;
    // Zipf-based conversion from frequency per million words to approximate corpus rank (1..30000)
    const rank = Math.round(Math.pow(10, Math.max(0.2, 4.45 - 0.88 * Math.log10(freqPerMillion + 0.05))));
    return Math.max(1, Math.min(30000, rank));
  } catch {
    return null;
  }
}

export async function lookupWord(
  rawWord: string,
  lang: LanguageCode,
  nativeLang: NativeLanguageCode = 'vi'
): Promise<DictLookupResult> {
  const word = rawWord.trim();
  const lemma = lemmatizeWord(word, lang);

  const [translation, dictInfo, frequencyRank] = await Promise.all([
    translateText(word, lang, nativeLang),
    lang === 'en' ? fetchEnglishDict(word, lemma) : Promise.resolve(null),
    fetchWordFrequencyRank(lemma || word, lang),
  ]);

  const phonetic =
    lang === 'zh'
      ? getPinyin(word)
      : dictInfo?.phonetic ?? '';

  return {
    word,
    lemma,
    language: lang,
    phonetic,
    translation: translation || word,
    frequencyRank,
    definitions: dictInfo?.definitions ?? [],
    audioUrl: dictInfo?.audioUrl,
  };
}

interface FreeDictPhonetic {
  text?: string;
  audio?: string;
}

interface FreeDictMeaning {
  partOfSpeech?: string;
  definitions?: Array<{
    definition?: string;
    example?: string;
  }>;
}

interface FreeDictEntry {
  phonetic?: string;
  phonetics?: FreeDictPhonetic[];
  meanings?: FreeDictMeaning[];
}

async function fetchEnglishDict(
  word: string,
  lemma: string
): Promise<{ phonetic: string; definitions: DictDefinition[]; audioUrl?: string } | null> {
  const tryLookup = async (term: string) => {
    try {
      const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(term.toLowerCase())}`);
      if (!res.ok) return null;
      const entries = (await res.json()) as FreeDictEntry[];
      if (!Array.isArray(entries) || entries.length === 0) return null;

      const first = entries[0];
      const phoneticObj = first.phonetics?.find((p) => p.text) ?? first.phonetics?.[0];
      const audioObj = first.phonetics?.find((p) => p.audio && p.audio.length > 0);
      const phonetic = first.phonetic || phoneticObj?.text || '';
      const definitions: DictDefinition[] = [];

      for (const meaning of first.meanings ?? []) {
        const pos = meaning.partOfSpeech ?? '';
        for (const def of (meaning.definitions ?? []).slice(0, 2)) {
          if (def.definition) {
            definitions.push({
              partOfSpeech: pos,
              definition: def.definition,
              example: def.example,
            });
          }
        }
      }

      return {
        phonetic,
        definitions: definitions.slice(0, 5),
        audioUrl: audioObj?.audio || undefined,
      };
    } catch {
      return null;
    }
  };

  const primary = await tryLookup(word);
  if (primary) return primary;
  if (lemma && lemma !== word.toLowerCase()) {
    return tryLookup(lemma);
  }
  return null;
}

export async function explainAllTabsWithGemini(
  word: string,
  contextSentence: string,
  lang: LanguageCode,
  prompts: CustomAiPrompt[],
  apiKey: string,
  accessToken?: string
): Promise<Record<string, string>> {
  if (!prompts.length) return {};
  const langName = lang === 'zh' ? 'tiếng Trung' : 'tiếng Anh';
  const ctx = contextSentence?.trim() || word;
  const sections = prompts.map((p, i) => {
    const filled = p.template
      .replace(/<WORD>/gi, `"${word}"`)
      .replace(/<CONTEXT>/gi, `"${ctx}"`);
    return `- Key "${i}" (${p.label}): ${filled}`;
  });

  const prompt = [
    `Gia sư ${langName}-Việt. Trả lời SIÊU NGẮN GỌN, đi thẳng trọng tâm cho từ "${word}"${contextSentence ? ` trong câu "${contextSentence}"` : ''}:`,
    ...sections,
    `CHỈ trả JSON object với đúng các key ${prompts.map((_, i) => `"${i}"`).join(', ')}. Mỗi key tối đa 2-3 câu/ví dụ ngắn bằng tiếng Việt (dùng \\n xuống dòng, không markdown).`,
  ].join('\n');

  const raw = await callGeminiPrompt(prompt, { apiKey, accessToken, jsonMode: true, maxTokens: 520 });
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();

  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }
  }

  const out: Record<string, string> = {};
  if (parsed && typeof parsed === 'object') {
    prompts.forEach((p, i) => {
      const val = parsed![String(i)] ?? parsed![p.id] ?? parsed![p.label];
      if (typeof val === 'string' && val.trim()) {
        out[p.id] = val.trim();
      } else if (Array.isArray(val)) {
        out[p.id] = val.map((x) => String(x)).join('\n');
      }
    });
  } else if (raw.trim()) {
    out[prompts[0].id] = raw.trim();
  }
  return out;
}

export async function explainWithGemini(
  word: string,
  contextSentence: string,
  lang: LanguageCode,
  apiKey: string,
  mode: ExplainMode = 'explain',
  customTemplate?: string,
  accessToken?: string
): Promise<string> {
  const langName = lang === 'zh' ? 'tiếng Trung' : 'tiếng Anh';
  let prompt: string;
  if (customTemplate && customTemplate.trim()) {
    const ctx = contextSentence?.trim() || word;
    prompt = customTemplate
      .replace(/<WORD>/gi, `"${word}"`)
      .replace(/<CONTEXT>/gi, `"${ctx}"`);
  } else {
    const taskInstruction =
      mode === 'examples'
        ? `Đưa ra tối đa 5 câu ví dụ sử dụng từ "${word}" được sử dụng trong câu này. Viết mỗi ví dụ bằng ${langName}, sau đó là bản dịch tiếng Việt.`
        : mode === 'grammar'
          ? `Giải thích ngữ pháp của từ "${word}" trong câu này (từ loại, dạng chia, cấu trúc đi kèm).`
          : `Giải thích ngắn gọn, dễ hiểu cách sử dụng từ "${word}" trong ngữ cảnh câu này bằng tiếng Việt.`;

    prompt = [
      `Bạn là gia sư dạy ${langName} cho người Việt. Trả lời ngắn gọn, súc tích.`,
      `- Từ/cụm từ: "${word}"`,
      contextSentence ? `- Câu ngữ cảnh: "${contextSentence}"` : '',
      `- Yêu cầu: ${taskInstruction}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  const text = await callGeminiPrompt(prompt, { apiKey, accessToken });
  return text || 'Không có phản hồi từ AI.';
}
