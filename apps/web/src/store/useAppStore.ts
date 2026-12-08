import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  SupabaseCloudSync,
  calculateNextReview,
  createSavedItemRecord,
  getItemCompositeKey,
  mergeSavedItems,
  type ReviewRating,
  type SavedItem,
  type UserSettings,
} from '@openlang/shared';
import { createStarterDemoItems } from '../data/frequencyWords';

const LS_ITEMS_KEY = 'olr_web_saved_items_v1';
const LS_SETTINGS_KEY = 'olr_web_settings_v1';
const LS_ACTIVITY_KEY = 'olr_web_daily_activity_v1';

function getDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function loadDailyActivity(): Record<string, number> {
  try {
    const raw = localStorage.getItem(LS_ACTIVITY_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export interface StudyStats {
  streakDays: number;
  reviewedToday: number;
  last7Days: Array<{ date: string; label: string; count: number }>;
}

function computeStudyStats(activity: Record<string, number>): StudyStats {
  const today = new Date();
  const todayKey = getDateKey(today);
  const reviewedToday = activity[todayKey] || 0;

  // Streak: count backwards starting from today (or yesterday if not yet reviewed today)
  let streakDays = 0;
  const cursor = new Date(today);
  if (!activity[todayKey]) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activity[getDateKey(cursor)] > 0) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const last7Days: Array<{ date: string; label: string; count: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = getDateKey(d);
    last7Days.push({
      date: key,
      label: i === 0 ? 'Nay' : dayNames[d.getDay()],
      count: activity[key] || 0,
    });
  }

  return { streakDays, reviewedToday, last7Days };
}

function loadLocalSettings(): UserSettings {
  const envUrl = import.meta.env.VITE_SUPABASE_URL || DEFAULT_SETTINGS.supabaseUrl;
  const envAnon = import.meta.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SETTINGS.supabaseAnonKey;
  try {
    const raw = localStorage.getItem(LS_SETTINGS_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS, supabaseUrl: envUrl, supabaseAnonKey: envAnon };
    }
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      supabaseUrl: parsed.supabaseUrl || envUrl,
      supabaseAnonKey: parsed.supabaseAnonKey || envAnon,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, supabaseUrl: envUrl, supabaseAnonKey: envAnon };
  }
}

function loadLocalItems(): SavedItem[] {
  try {
    const raw = localStorage.getItem(LS_ITEMS_KEY);
    if (!raw) {
      const demo = createStarterDemoItems();
      localStorage.setItem(LS_ITEMS_KEY, JSON.stringify(demo));
      return demo;
    }
    return JSON.parse(raw) as SavedItem[];
  } catch {
    return [];
  }
}

export function useAppStore() {
  const [settings, setSettingsState] = useState<UserSettings>(loadLocalSettings);
  const [items, setItemsState] = useState<SavedItem[]>(loadLocalItems);
  const [dailyActivity, setDailyActivity] = useState<Record<string, number>>(loadDailyActivity);
  const [userEmail, setUserEmail] = useState<string>('');
  const [accessToken, setAccessToken] = useState<string>('');
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [syncMessage, setSyncMessage] = useState<string>('');

  const studyStats = useMemo(() => computeStudyStats(dailyActivity), [dailyActivity]);

  const cloud = useMemo(() => {
    if (!settings.supabaseUrl || !settings.supabaseAnonKey) return null;
    return new SupabaseCloudSync({
      url: settings.supabaseUrl,
      anonKey: settings.supabaseAnonKey,
    });
  }, [settings.supabaseUrl, settings.supabaseAnonKey]);

  const persistItems = useCallback((next: SavedItem[]) => {
    setItemsState(next);
    try {
      localStorage.setItem(LS_ITEMS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota error
    }
  }, []);

  const updateSettings = useCallback((patch: Partial<UserSettings>) => {
    setSettingsState((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const syncNow = useCallback(async () => {
    if (!cloud) return;
    setSyncStatus('syncing');
    try {
      const user = await cloud.getUser();
      if (!user) {
        setUserEmail('');
        setAccessToken('');
        setSyncStatus('idle');
        return;
      }
      setUserEmail(user.email || '');
      const tok = await cloud.getAccessToken();
      setAccessToken(tok);
      const remote = await cloud.fetchAllItems();
      const merged = mergeSavedItems(items, remote);
      persistItems(merged);
      if (merged.length > 0) {
        await cloud.upsertBulk(merged);
      }
      setSyncStatus('synced');
      setSyncMessage(`Đã đồng bộ lúc ${new Date().toLocaleTimeString('vi-VN')}`);
    } catch (err) {
      setSyncStatus('error');
      setSyncMessage(err instanceof Error ? err.message : 'Lỗi đồng bộ');
    }
  }, [cloud, items, persistItems]);

  // Check session on startup
  useEffect(() => {
    if (!cloud) {
      setUserEmail('');
      return;
    }
    cloud
      .getUser()
      .then((user) => {
        if (user?.email) {
          setUserEmail(user.email);
          syncNow();
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud]);

  const upsertItem = useCallback(
    async (
      partial: Partial<SavedItem> & Pick<SavedItem, 'language_code' | 'item_type' | 'text' | 'lemma'>
    ): Promise<SavedItem> => {
      const incoming = createSavedItemRecord(partial);
      const key = getItemCompositeKey(incoming);
      const existing = items.find((i) => getItemCompositeKey(i) === key);

      let saved: SavedItem = existing
        ? {
            ...existing,
            ...partial,
            id: existing.id,
            created_at: existing.created_at,
            updated_at: new Date().toISOString(),
          }
        : incoming;

      const nextList = existing
        ? items.map((i) => (getItemCompositeKey(i) === key ? saved : i))
        : [saved, ...items];

      persistItems(nextList);

      if (cloud && userEmail) {
        try {
          saved = await cloud.upsertItem(saved);
          const refreshed = nextList.map((i) => (getItemCompositeKey(i) === key ? saved : i));
          persistItems(refreshed);
        } catch {
          // keep local optimistic update
        }
      }

      return saved;
    },
    [items, persistItems, cloud, userEmail]
  );

  const deleteItem = useCallback(
    async (id: string) => {
      const next = items.filter((i) => i.id !== id);
      persistItems(next);
      if (cloud && userEmail) {
        try {
          await cloud.deleteItem(id);
        } catch {
          // ignore offline
        }
      }
    },
    [items, persistItems, cloud, userEmail]
  );

  const rateItemSrs = useCallback(
    async (item: SavedItem, rating: ReviewRating) => {
      const srs = calculateNextReview(item, rating);
      const nextStage = rating === 'easy' && srs.srs_reps >= 3 ? 'known' : item.stage;
      await upsertItem({
        ...item,
        ...srs,
        stage: nextStage,
      });

      const key = getDateKey();
      setDailyActivity((prev) => {
        const next = { ...prev, [key]: (prev[key] || 0) + 1 };
        try {
          localStorage.setItem(LS_ACTIVITY_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [upsertItem]
  );

  const importItems = useCallback(
    async (incoming: SavedItem[]) => {
      const merged = mergeSavedItems(items, incoming);
      persistItems(merged);
      if (cloud && userEmail) {
        await cloud.upsertBulk(merged);
      }
      return merged.length;
    },
    [items, persistItems, cloud, userEmail]
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!cloud) throw new Error('Vui lòng nhập Supabase URL & Anon Key trước.');
      const user = await cloud.signIn(email, password);
      setUserEmail(user.email || email);
      await syncNow();
    },
    [cloud, syncNow]
  );

  const signUp = useCallback(
    async (email: string, password: string) => {
      if (!cloud) throw new Error('Vui lòng nhập Supabase URL & Anon Key trước.');
      await cloud.signUp(email, password);
    },
    [cloud]
  );

  const signOut = useCallback(async () => {
    if (cloud) await cloud.signOut();
    setUserEmail('');
    setAccessToken('');
    setSyncStatus('idle');
    setSyncMessage('');
    // Clear local items cache so another user signing in on this browser won't merge previous user's items
    persistItems([]);
  }, [cloud, persistItems]);

  return {
    settings,
    items,
    studyStats,
    userEmail,
    accessToken,
    syncStatus,
    syncMessage,
    updateSettings,
    upsertItem,
    deleteItem,
    rateItemSrs,
    importItems,
    syncNow,
    signIn,
    signUp,
    signOut,
  };
}
