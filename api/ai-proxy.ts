// Vercel Serverless Function: POST /api/ai-proxy
// Securely proxies Gemini AI requests using server-side GEMINI_API_KEY (never exposed to browser/GitHub).
// Security layers:
// 1. Verifies Supabase JWT via Authorization: Bearer <token> (only logged-in users allowed)
// 2. Per-user sliding-window rate limit (40 requests / 10 minutes)
// 3. Prompt length & maxOutputTokens caps

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://plxqbfgzaekviothmgrw.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_z2u0qN2Av48O_FSQlYZmew_l6c2M2gI';

const WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_REQUESTS_PER_WINDOW = 40;
const userHits = new Map<string, number[]>();

function checkRateLimit(userId: string): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const prev = (userHits.get(userId) ?? []).filter((ts) => now - ts < WINDOW_MS);
  if (prev.length >= MAX_REQUESTS_PER_WINDOW) {
    userHits.set(userId, prev);
    return { allowed: false, remaining: 0 };
  }
  prev.push(now);
  userHits.set(userId, prev);
  return { allowed: true, remaining: MAX_REQUESTS_PER_WINDOW - prev.length };
}

async function verifySupabaseUser(accessToken: string): Promise<{ id: string; email?: string } | null> {
  if (!accessToken) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: SUPABASE_ANON_KEY,
      },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: string; email?: string };
    return user?.id ? { id: user.id, email: user.email } : null;
  } catch {
    return null;
  }
}

interface ProxyReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: {
    prompt?: string;
    jsonMode?: boolean;
  };
}

interface ProxyRes {
  setHeader: (name: string, val: string) => void;
  status: (code: number) => {
    json: (body: unknown) => void;
    end: () => void;
  };
}

export default async function handler(req: ProxyReq, res: ProxyRes) {
  const origin = String(req.headers.origin || '');
  const allowedOrigin =
    origin === 'https://openlang-reactor.vercel.app' ||
    origin.startsWith('chrome-extension://') ||
    origin.startsWith('http://localhost:')
      ? origin
      : 'https://openlang-reactor.vercel.app';

  res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const serverApiKey = process.env.GEMINI_API_KEY?.trim();
  if (!serverApiKey) {
    return res.status(503).json({ error: 'Server chưa cấu hình GEMINI_API_KEY.' });
  }

  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const user = await verifySupabaseUser(token);
  if (!user) {
    return res.status(401).json({
      error: 'Vui lòng đăng nhập tài khoản để sử dụng AI miễn phí (hoặc nhập Gemini API Key riêng trong Cài đặt).',
    });
  }

  const rl = checkRateLimit(user.id);
  if (!rl.allowed) {
    return res.status(429).json({
      error: 'Bạn đã vượt giới hạn 40 lượt AI / 10 phút. Vui lòng đợi vài phút hoặc nhập Gemini API Key riêng.',
    });
  }

  const prompt = String(req.body?.prompt || '').trim();
  const jsonMode = Boolean(req.body?.jsonMode);

  if (!prompt || prompt.length > 4500) {
    return res.status(400).json({ error: 'Prompt không hợp lệ hoặc quá dài (tối đa 4500 ký tự).' });
  }

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(serverApiKey)}`;
    const geminiRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: jsonMode ? 0.2 : 0.4,
          maxOutputTokens: 1024,
          ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      }),
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return res.status(geminiRes.status).json({
        error: `Gemini API lỗi (${geminiRes.status}): ${errText.slice(0, 180)}`,
      });
    }

    const data = (await geminiRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
    return res.status(200).json({ text, remaining: rl.remaining });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Lỗi kết nối Gemini API.',
    });
  }
}
