---
trigger: always_on
description: Never swallow or hide runtime/API errors silently; always surface actionable diagnostics so bugs can be identified and fixed immediately.
---

# No Silent Errors & Observable Diagnostics Rule

1. **Never swallow errors silently**: Do NOT write empty `catch {}` blocks or ignore `{ ok: false, error }` responses from APIs, Chrome runtime messages, or async operations in user-facing flows.
2. **Surface real errors to the UI**: When an API call (AI, translation, auth, sync, TTS, etc.) fails, display the concrete error reason (status code / message) to the user instead of silently substituting generic fake/offline placeholder content that hides the root cause.
3. **Structured logging with context**: Always log caught errors with `console.error('[OpenLang][<Module>]', context, err)` so DevTools / Vercel Logs immediately pinpoint what failed and why.
4. **React Hook Safety**: Never place React hooks (`useEffect`, `useMemo`, `useCallback`, `useState`, `useRef`) after a conditional `return` statement, and wrap root UIs in an `ErrorBoundary` so runtime errors are rendered visibly instead of producing blank/unmounted screens.
