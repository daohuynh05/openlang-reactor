// Vercel Serverless Function: /api/tts?lang=<en|zh>&text=<text>
// Primary: Microsoft Edge Neural TTS (en-US-AriaNeural / zh-CN-XiaoxiaoNeural) for ultra-natural, smooth speech.
// Fallback: Google Translate TTS MP3 stream if Edge Neural TTS is temporarily unavailable.

import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

function splitIntoChunks(text: string, maxLen = 175): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const chunks: string[] = [];
  let remaining = cleaned;

  while (remaining.length > maxLen) {
    let splitAt = -1;
    for (const sep of ['. ', '! ', '? ', '。', '！', '？', '; ', ', ', '，', ' ']) {
      const idx = remaining.lastIndexOf(sep, maxLen);
      if (idx > Math.floor(maxLen * 0.4)) {
        splitAt = idx + sep.length;
        break;
      }
    }
    if (splitAt <= 0) splitAt = maxLen;
    chunks.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks.slice(0, 6);
}

async function synthesizeEdgeNeural(text: string, lang: string): Promise<Buffer> {
  const voice = lang.startsWith('zh') ? 'zh-CN-XiaoxiaoNeural' : 'en-US-AriaNeural';
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

  const { audioStream } = tts.toStream(text);
  const chunks: Buffer[] = [];

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Edge TTS timeout')), 7000);
    audioStream.on('data', (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    audioStream.on('end', () => {
      clearTimeout(timer);
      resolve();
    });
    audioStream.on('error', (err: Error) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  tts.close();
  const merged = Buffer.concat(chunks);
  if (merged.length < 128) {
    throw new Error('Empty Edge TTS audio');
  }
  return merged;
}

async function synthesizeGoogleFallback(text: string, lang: string): Promise<Buffer> {
  const tl = lang.startsWith('zh') ? 'zh-CN' : 'en';
  const chunks = splitIntoChunks(text, 175);
  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(chunk)}`;
    const upstream = await fetch(ttsUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
        Referer: 'https://translate.google.com/',
      },
    });
    if (!upstream.ok) {
      throw new Error(`Google TTS error (${upstream.status})`);
    }
    const ab = await upstream.arrayBuffer();
    buffers.push(Buffer.from(ab));
  }
  return Buffer.concat(buffers);
}

export default async function handler(
  req: { method?: string; query?: Record<string, string | string[]> },
  res: {
    status: (code: number) => { json: (body: unknown) => void; send: (body: Buffer | string) => void; end: () => void };
    setHeader: (name: string, val: string) => void;
  }
) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const rawText = req.query?.text;
  const text = (Array.isArray(rawText) ? rawText[0] : rawText || '').trim();
  const rawLang = req.query?.lang;
  const lang = (Array.isArray(rawLang) ? rawLang[0] : rawLang || 'en').toLowerCase();

  if (!text) {
    return res.status(400).json({ error: 'Thiếu tham số text.' });
  }
  if (text.length > 900) {
    return res.status(400).json({ error: 'Đoạn văn quá dài (tối đa 900 ký tự).' });
  }

  try {
    let audioBuf: Buffer;
    let engine = 'msedge-neural';
    try {
      audioBuf = await synthesizeEdgeNeural(text, lang);
    } catch {
      engine = 'google-fallback';
      audioBuf = await synthesizeGoogleFallback(text, lang);
    }

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-TTS-Engine', engine);
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800');
    return res.status(200).send(audioBuf);
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Lỗi tạo âm thanh TTS.',
    });
  }
}
