// Runs on https://openlang-reactor.vercel.app/*
// Automatically mirrors the Web App's Supabase login session into the Chrome Extension
// so signing in once on the Web App logs in the Extension automatically (like Language Reactor's content_dioco.js).

function readSupabaseSession(): { access_token: string; refresh_token: string } | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { access_token?: string; refresh_token?: string };
      if (parsed.access_token && parsed.refresh_token) {
        return { access_token: parsed.access_token, refresh_token: parsed.refresh_token };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

let lastSentToken = '';

function syncSessionToExtension() {
  const session = readSupabaseSession();
  if (!session) return;
  if (session.access_token === lastSentToken) return;
  lastSentToken = session.access_token;

  chrome.runtime.sendMessage({
    type: 'SYNC_WEBAPP_SESSION',
    payload: session,
  });
}

syncSessionToExtension();
window.addEventListener('storage', syncSessionToExtension);
window.setInterval(syncSessionToExtension, 2500);
