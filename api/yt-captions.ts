// Vercel Serverless Function: /api/yt-captions?v=<videoId>&lang=<en|zh>
// Fetches YouTube captions using resilient multi-client cascade:
// 1) Innertube IOS -> 2) Innertube ANDROID -> 3) Innertube ANDROID_VR -> 4) Watch HTML ytInitialPlayerResponse
// Supports both json3 (word-level tOffsetMs) and XML timedtext fallback, and cleans/merges into natural sentences.

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: Array<{ utf8?: string; tOffsetMs?: number }>;
}

interface CaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
}

interface PlayerResponseShape {
  playabilityStatus?: { status?: string; reason?: string };
  videoDetails?: { title?: string };
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: CaptionTrack[];
    };
  };
}

const ABBREV_END = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e)\.$/i;
const SENTENCE_END = /[.!?。！？]["'”’)\]]*$/;

function cleanNoise(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/\n+/g, ' ')
    .replace(/>>+\s*/g, '')
    .replace(/\[[^\]]{1,30}\]/g, '')
    .replace(/\((?:music|laughter|applause|cheering|sighs?|inaudible)\)/gi, '')
    .replace(/[♪♫♬]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function mergeUnitsToSentences(units: Array<{ startSec: number; endSec: number; text: string }>) {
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
  return mergeUnitsToSentences(units);
}

function parseAndMergeXml(xml: string) {
  const units: Array<{ startSec: number; endSec: number; text: string }> = [];
  const regex = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    const attrs = match[1];
    const startMatch = attrs.match(/start="([\d.]+)"/);
    const durMatch = attrs.match(/dur="([\d.]+)"/);
    if (!startMatch) continue;
    const startSec = parseFloat(startMatch[1]);
    const durSec = durMatch ? parseFloat(durMatch[1]) : 2.5;
    const text = cleanNoise(match[2].replace(/<[^>]+>/g, ''));
    if (!text) continue;
    units.push({ startSec, endSec: startSec + Math.max(0.3, durSec), text });
  }
  return mergeUnitsToSentences(units);
}

async function fetchViaInnertube(
  videoId: string,
  client: Record<string, unknown>,
  userAgent: string
): Promise<PlayerResponseShape | null> {
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': userAgent,
        'Accept-Language': 'en-US,en;q=0.9',
      },
      body: JSON.stringify({
        context: { client },
        videoId,
      }),
    });
    if (!res.ok) return null;
    return (await res.json()) as PlayerResponseShape;
  } catch {
    return null;
  }
}

async function fetchViaWatchHtml(videoId: string): Promise<PlayerResponseShape | null> {
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+999',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const marker = 'ytInitialPlayerResponse = ';
    const idx = html.indexOf(marker);
    if (idx < 0) return null;
    const jsonStart = html.indexOf('{', idx);
    if (jsonStart < 0) return null;

    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = jsonStart; i < html.length; i++) {
      const ch = html[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            return JSON.parse(html.slice(jsonStart, i + 1)) as PlayerResponseShape;
          }
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchPlayerTracks(videoId: string): Promise<{
  title: string;
  tracks: CaptionTrack[];
  lastStatus?: string;
}> {
  const strategies: Array<() => Promise<PlayerResponseShape | null>> = [
    () =>
      fetchViaInnertube(
        videoId,
        {
          clientName: 'IOS',
          clientVersion: '20.10.4',
          deviceMake: 'Apple',
          deviceModel: 'iPhone16,2',
          hl: 'en',
          gl: 'US',
        },
        'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)'
      ),
    () =>
      fetchViaInnertube(
        videoId,
        {
          clientName: 'ANDROID',
          clientVersion: '20.10.38',
          androidSdkVersion: 34,
          hl: 'en',
          gl: 'US',
        },
        'com.google.android.youtube/20.10.38 (Linux; U; Android 14)'
      ),
    () =>
      fetchViaInnertube(
        videoId,
        {
          clientName: 'ANDROID_VR',
          clientVersion: '1.60.19',
          deviceMake: 'Oculus',
          deviceModel: 'Quest 3',
          hl: 'en',
          gl: 'US',
        },
        'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; Quest 3)'
      ),
    () => fetchViaWatchHtml(videoId),
  ];

  let title = '';
  let lastStatus = '';

  for (const run of strategies) {
    const data = await run();
    if (!data) continue;
    if (!title && data.videoDetails?.title) title = data.videoDetails.title;
    if (data.playabilityStatus?.status) lastStatus = data.playabilityStatus.status;
    const tracks = data.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    if (tracks.length > 0) {
      return { title, tracks, lastStatus };
    }
  }

  return { title, tracks: [], lastStatus };
}

export default async function handler(
  req: { query?: Record<string, string | string[]> },
  res: {
    status: (code: number) => { json: (body: unknown) => void };
    setHeader: (name: string, val: string) => void;
  }
) {
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');

  const rawV = req.query?.v;
  const videoId = Array.isArray(rawV) ? rawV[0] : rawV || '';
  const rawLang = req.query?.lang;
  const prefLang = (Array.isArray(rawLang) ? rawLang[0] : rawLang || 'en').toLowerCase();

  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: 'Video ID YouTube không hợp lệ.' });
  }

  try {
    const { title, tracks, lastStatus } = await fetchPlayerTracks(videoId);
    if (tracks.length === 0) {
      const hint =
        lastStatus === 'LOGIN_REQUIRED'
          ? 'YouTube tạm chặn IP server cho video này. Hãy thử video khác hoặc xem trên máy tính bằng Chrome Extension.'
          : 'Video này chưa có phụ đề trên YouTube.';
      return res.status(404).json({ error: hint, title, status: lastStatus });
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

    const detectedLang = (chosen.languageCode || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';

    // Try json3 first for exact word-level timestamps
    const jsonUrl = new URL(chosen.baseUrl);
    jsonUrl.searchParams.set('fmt', 'json3');
    const jsonRes = await fetch(jsonUrl.toString());
    const jsonText = await jsonRes.text();

    if (jsonText.trim().startsWith('{')) {
      const capData = JSON.parse(jsonText) as { events?: Json3Event[] };
      const cues = parseAndMergeJson3(capData.events ?? []);
      if (cues.length > 0) {
        return res.status(200).json({ videoId, title, lang: detectedLang, cues });
      }
    }

    // Fallback to raw XML timedtext if json3 was empty
    const xmlUrl = new URL(chosen.baseUrl);
    xmlUrl.searchParams.delete('fmt');
    const xmlRes = await fetch(xmlUrl.toString());
    const xmlText = await xmlRes.text();
    if (xmlText.includes('<text')) {
      const cues = parseAndMergeXml(xmlText);
      if (cues.length > 0) {
        return res.status(200).json({ videoId, title, lang: detectedLang, cues });
      }
    }

    return res.status(502).json({ error: 'YouTube trả về phụ đề rỗng cho video này.', title });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Lỗi server khi tải phụ đề YouTube.',
    });
  }
}
