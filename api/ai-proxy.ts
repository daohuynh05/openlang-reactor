// Vercel Serverless Function: POST /api/ai-proxy
// Fast multi-provider AI router (all keys encrypted in Vercel Env, never exposed to browser/GitHub):
// 1. CEREBRAS_API_KEY (qwen-3-32b, ~0.3s) if configured
// 2. GROQ_API_KEY (llama-3.3-70b-versatile, ~0.45s) if configured
// 3. GEMINI_API_KEY (gemini-2.5-flash-lite with thinkingBudget: 0, ~0.7-1.1s, fallback to gemini-2.5-flash)
// Security layers: Supabase JWT verification + per-user rate limit (40 req / 10 min) + prompt length cap.

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://plxqbfgzaekviothmgrw.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_z2u0qN2Av48O_FSQlYZmew_l6c2M2gI';

const WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_REQUESTS_PER_WINDOW = 40;
const userHits = new Map<string, number[]>();
const verifiedTokenCache = new Map<string, { id: string; email?: string; exp: number }>();
let preferredGeminiModel: 'gemini-3.5-flash-lite' | 'gemini-3.1-flash-lite' = 'gemini-3.5-flash-lite';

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
  const cached = verifiedTokenCache.get(accessToken);
  if (cached && cached.exp > Date.now()) {
    return { id: cached.id, email: cached.email };
  }
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: SUPABASE_ANON_KEY,
      },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: string; email?: string };
    if (!user?.id) return null;
    verifiedTokenCache.set(accessToken, { id: user.id, email: user.email, exp: Date.now() + 5 * 60 * 1000 });
    return { id: user.id, email: user.email };
  } catch (err) {
    console.error('[OpenLang][ai-proxy] verifySupabaseUser failed:', err);
    return null;
  }
}

async function callOpenAiCompatible(
  endpoint: string,
  apiKey: string,
  model: string,
  prompt: string,
  jsonMode: boolean,
  extraBody?: Record<string, unknown>
): Promise<string> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      temperature: jsonMode ? 0.2 : 0.4,
      max_tokens: 2048,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      ...(extraBody || {}),
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`${model} lỗi (${res.status}): ${errText.slice(0, 140)}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() || '';
}

async function callGeminiFast(
  apiKey: string,
  model: string,
  prompt: string,
  jsonMode: boolean
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: 640,
    ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini ${model} lỗi (${res.status}): ${errText.slice(0, 160)}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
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

  const cerebrasKey = process.env.CEREBRAS_API_KEY?.trim();
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (!cerebrasKey && !groqKey && !geminiKey) {
    return res.status(503).json({ error: 'Server chưa cấu hình AI API Key.' });
  }

  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const user = await verifySupabaseUser(token);
  if (!user) {
    return res.status(401).json({
      error: 'Vui lòng đăng nhập tài khoản để sử dụng AI miễn phí (hoặc nhập API Key riêng trong Cài đặt).',
    });
  }

  const rl = checkRateLimit(user.id);
  if (!rl.allowed) {
    return res.status(429).json({
      error: 'Bạn đã vượt giới hạn 40 lượt AI / 10 phút. Vui lòng đợi vài phút hoặc nhập API Key riêng.',
    });
  }

  const prompt = String(req.body?.prompt || '').trim();
  const jsonMode = Boolean(req.body?.jsonMode);

  if (!prompt || prompt.length > 4500) {
    return res.status(400).json({ error: 'Prompt không hợp lệ hoặc quá dài (tối đa 4500 ký tự).' });
  }

  const startedAt = Date.now();
  const errors: string[] = [];

  // 1. Cerebras (fastest: ~0.3s, qwen-3-32b)
  if (cerebrasKey) {
    try {
      const text = await callOpenAiCompatible(
        'https://api.cerebras.ai/v1/chat/completions',
        cerebrasKey,
        'qwen-3-32b',
        prompt,
        jsonMode
      );
      if (text) {
        return res.status(200).json({
          text,
          provider: 'cerebras-qwen3',
          elapsedMs: Date.now() - startedAt,
          remaining: rl.remaining,
        });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('[OpenLang][ai-proxy] Cerebras failed:', msg);
      errors.push(msg);
    }
  }

  // 2. Groq (~0.6s): openai/gpt-oss-120b (flagship quality, no 429) -> fallback gpt-oss-20b -> qwen3.8-27b
  if (groqKey) {
    const groqModels: Array<{ id: string; extra: Record<string, unknown> }> = [
      { id: 'openai/gpt-oss-120b', extra: { reasoning_effort: 'low' } },
      { id: 'openai/gpt-oss-20b', extra: { reasoning_effort: 'low' } },
      { id: 'qwen/qwen3.8-27b', extra: { reasoning_effort: 'none' } },
    ];
    for (const gm of groqModels) {
      try {
        const text = await callOpenAiCompatible(
          'https://api.groq.com/openai/v1/chat/completions',
          groqKey,
          gm.id,
          prompt,
          jsonMode,
          gm.extra
        );
        if (text) {
          return res.status(200).json({
            text,
            provider: `groq:${gm.id}`,
            elapsedMs: Date.now() - startedAt,
            remaining: rl.remaining,
          });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`[OpenLang][ai-proxy] Groq ${gm.id} failed:`, msg);
        errors.push(msg);
      }
    }
  }

  // 3. Gemini (remembers fastest working model to avoid repeated failed roundtrips)
  if (geminiKey) {
    const order: Array<'gemini-3.5-flash-lite' | 'gemini-3.1-flash-lite'> =
      preferredGeminiModel === 'gemini-3.5-flash-lite'
        ? ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
        : ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];

    for (const model of order) {
      try {
        const text = await callGeminiFast(geminiKey, model, prompt, jsonMode);
        if (text) {
          preferredGeminiModel = model;
          return res.status(200).json({
            text,
            provider: model,
            elapsedMs: Date.now() - startedAt,
            remaining: rl.remaining,
          });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`[OpenLang][ai-proxy] ${model} failed:`, msg);
        errors.push(msg);
      }
    }
  }

  return res.status(502).json({
    error: errors[0] || 'Không thể kết nối máy chủ AI lúc này.',
  });
}
