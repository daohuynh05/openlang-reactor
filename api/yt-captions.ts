// Vercel Serverless Function: /api/yt-captions?v=<videoId>&lang=<en|zh>
// Fetches YouTube captions via Innertube ANDROID client (no browser POT required) and cleans/merges into sentences.

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: Array<{ utf8?: string; tOffsetMs?: number }>;
}

const ABBREV_END = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e)\.$/i;
const SENTENCE_END = /[.!?。！？]["'”’)\]]*$/;

function cleanNoise(raw: string): string {
  return raw
    .replace(/\n+/g, ' ')
    .replace(/>>+\s*/g, '')
    .replace(/\[[^\]]{1,30}\]/g, '')
    .replace(/\((?:music|laughter|applause|cheering|sighs?|inaudible)\)/gi, '')
    .replace(/[♪♫♬]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAndMergeJson3(events: Json3Event[]) {
  const units: Array<{ startSec: number; endSec: number; text: string }> = [];
  for (const ev of events) {
    if (!ev.segs || ev.tStartMs === undefined) continue;
    const evStart = ev.tStartMs / 1000;
    const evEnd = evStart + Math.max(0.4, (ev.dDurationMs ?? 2500) / 1000);
    const hasOffsets = ev.segs.some((s) => typeof s.tOffsetMs === 'number' && s.tOffsetMs > 0);

    if (hasOffsets) {
      for (let i = 0; i < ev.segs.length; i++) {
        const seg = ev.segs[i];
        const text = cleanNoise(seg.utf8 ?? '');
        if (!text) continue;
        const startSec = (ev.tStartMs + (seg.tOffsetMs ?? 0)) / 1000;
        const nextSeg = ev.segs[i + 1];
        const endSec =
          nextSeg && typeof nextSeg.tOffsetMs === 'number'
            ? Math.max(startSec + 0.08, (ev.tStartMs + nextSeg.tOffsetMs) / 1000)
            : Math.max(startSec + 0.15, evEnd);
        units.push({ startSec, endSec, text });
      }
    } else {
      const full = cleanNoise(ev.segs.map((s) => s.utf8 ?? '').join(''));
      if (!full) continue;
      units.push({ startSec: evStart, endSec: evEnd, text: full });
    }
  }

  units.sort((a, b) => a.startSec - b.startSec);
  const sentences: Array<{ startSec: number; endSec: number; text: string }> = [];

  for (const u of units) {
    const prev = sentences[sentences.length - 1];
    if (!prev) {
      sentences.push({ ...u });
      continue;
    }
    const gap = u.startSec - prev.endSec;
    const prevEnded = SENTENCE_END.test(prev.text) && !ABBREV_END.test(prev.text);
    const combinedLen = prev.text.length + 1 + u.text.length;
    const combinedDur = u.endSec - prev.startSec;

    if (
      prevEnded ||
      gap >= 0.75 ||
      (combinedLen > 105 && prev.text.length >= 25) ||
      (combinedDur > 7.5 && prev.text.length >= 25)
    ) {
      sentences.push({ ...u });
    } else {
      const needsSpace = !/[\u4e00-\u9fff]$/.test(prev.text) && !/^[\u4e00-\u9fff]/.test(u.text);
      prev.text = needsSpace ? `${prev.text} ${u.text}` : `${prev.text}${u.text}`;
      prev.endSec = Math.max(prev.endSec, u.endSec);
    }
  }

  for (let i = 0; i < sentences.length - 1; i++) {
    if (sentences[i].endSec > sentences[i + 1].startSec) {
      sentences[i].endSec = Math.max(sentences[i].startSec + 0.2, sentences[i + 1].startSec);
    }
  }

  return sentences.map((s, id) => ({ id, ...s, translation: '' }));
}

export default async function handler(req: { query?: Record<string, string | string[]> }, res: {
  status: (code: number) => { json: (body: unknown) => void };
  setHeader: (name: string, val: string) => void;
}) {
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');

  const rawV = req.query?.v;
  const videoId = Array.isArray(rawV) ? rawV[0] : rawV || '';
  const rawLang = req.query?.lang;
  const prefLang = (Array.isArray(rawLang) ? rawLang[0] : rawLang || 'en').toLowerCase();

  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: 'Video ID YouTube không hợp lệ.' });
  }

  try {
    // 1. Fetch player response via YouTube Android Innertube client
    const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'ANDROID',
            clientVersion: '20.10.38',
            androidSdkVersion: 34,
            hl: 'en',
            gl: 'US',
          },
        },
        videoId,
      }),
    });

    if (!playerRes.ok) {
      return res.status(502).json({ error: 'Không thể kết nối YouTube để lấy phụ đề.' });
    }

    const playerJson = (await playerRes.json()) as {
      videoDetails?: { title?: string };
      captions?: {
        playerCaptionsTracklistRenderer?: {
          captionTracks?: Array<{
            baseUrl?: string;
            languageCode?: string;
            kind?: string;
          }>;
        };
      };
    };

    const title = playerJson.videoDetails?.title || '';
    const tracks = playerJson.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    if (tracks.length === 0) {
      return res.status(404).json({ error: 'Video này chưa có phụ đề trên YouTube.', title });
    }

    const prefixes = prefLang === 'zh' ? ['zh', 'zh-hans', 'zh-cn', 'zh-hant', 'zh-tw'] : ['en', 'en-us', 'en-gb'];
    const chosen =
      tracks.find(
        (t) => t.kind !== 'asr' && prefixes.some((p) => (t.languageCode || '').toLowerCase().startsWith(p))
      ) ||
      tracks.find((t) => prefixes.some((p) => (t.languageCode || '').toLowerCase().startsWith(p))) ||
      tracks[0];

    if (!chosen?.baseUrl) {
      return res.status(404).json({ error: 'Không tìm thấy URL phụ đề phù hợp.', title });
    }

    const capUrl = new URL(chosen.baseUrl);
    capUrl.searchParams.set('fmt', 'json3');

    const capRes = await fetch(capUrl.toString());
    const capText = await capRes.text();
    if (!capText.trim()) {
      return res.status(502).json({ error: 'YouTube trả về phụ đề rỗng cho video này.', title });
    }

    const capData = JSON.parse(capText) as { events?: Json3Event[] };
    const cues = parseAndMergeJson3(capData.events ?? []);
    const detectedLang = (chosen.languageCode || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';

    return res.status(200).json({
      videoId,
      title,
      lang: detectedLang,
      cues,
    });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Lỗi server khi tải phụ đề YouTube.',
    });
  }
}
