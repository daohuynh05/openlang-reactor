import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { SavedItem, SupabaseConfig } from './types.js';

export function getItemCompositeKey(
  item: Pick<SavedItem, 'language_code' | 'item_type' | 'lemma'>
): string {
  return `${item.language_code}::${item.item_type}::${item.lemma}`;
}

/**
 * Merges local and remote saved items using latest `updated_at` timestamp.
 */
export function mergeSavedItems(local: SavedItem[], remote: SavedItem[]): SavedItem[] {
  const map = new Map<string, SavedItem>();

  for (const item of [...local, ...remote]) {
    const key = getItemCompositeKey(item);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, item);
      continue;
    }
    const existingTime = new Date(existing.updated_at || existing.created_at || 0).getTime();
    const candidateTime = new Date(item.updated_at || item.created_at || 0).getTime();
    if (candidateTime >= existingTime) {
      map.set(key, item);
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
}

export function createSavedItemRecord(
  partial: Partial<SavedItem> & Pick<SavedItem, 'language_code' | 'item_type' | 'text' | 'lemma'>
): SavedItem {
  const now = new Date().toISOString();
  const id =
    partial.id ||
    (typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `olr_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);

  return {
    id,
    user_id: partial.user_id,
    language_code: partial.language_code,
    item_type: partial.item_type,
    text: partial.text.trim(),
    lemma: partial.lemma.trim(),
    translation: partial.translation ?? '',
    phonetic: partial.phonetic ?? '',
    notes: partial.notes ?? '',
    stage: partial.stage ?? 'learning',
    color_tag: partial.color_tag ?? 'none',
    frequency_rank: partial.frequency_rank ?? null,
    context_sentence: partial.context_sentence ?? '',
    context_translation: partial.context_translation ?? '',
    video_id: partial.video_id ?? '',
    video_title: partial.video_title ?? '',
    timestamp_sec: partial.timestamp_sec ?? 0,
    screenshot_url: partial.screenshot_url ?? '',
    srs_interval: partial.srs_interval ?? 0,
    srs_ease: partial.srs_ease ?? 2.5,
    srs_reps: partial.srs_reps ?? 0,
    next_review_at: partial.next_review_at ?? now,
    created_at: partial.created_at ?? now,
    updated_at: partial.updated_at ?? now,
  };
}

export class SupabaseCloudSync {
  private client: SupabaseClient;

  constructor(config: SupabaseConfig, storageAdapter?: {
    getItem: (key: string) => string | null | Promise<string | null>;
    setItem: (key: string, value: string) => void | Promise<void>;
    removeItem: (key: string) => void | Promise<void>;
  }) {
    this.client = createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storage: storageAdapter,
      },
    });
  }

  async getUser(): Promise<User | null> {
    const { data } = await this.client.auth.getUser();
    return data.user ?? null;
  }

  async getAccessToken(): Promise<string> {
    const { data } = await this.client.auth.getSession();
    return data.session?.access_token ?? '';
  }

  async signIn(email: string, password: string): Promise<User> {
    const { data, error } = await this.client.auth.signInWithPassword({ email, password });
    if (error || !data.user) throw new Error(error?.message || 'Đăng nhập thất bại');
    return data.user;
  }

  async signUp(email: string, password: string): Promise<User | null> {
    const { data, error } = await this.client.auth.signUp({ email, password });
    if (error) throw new Error(error.message);
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('Email này đã được đăng ký rồi! Hãy bấm nút "Đăng nhập & Đồng bộ".');
    }
    return data.user ?? null;
  }

  async signOut(): Promise<void> {
    await this.client.auth.signOut();
  }

  async setSession(access_token: string, refresh_token: string): Promise<User | null> {
    const { data, error } = await this.client.auth.setSession({ access_token, refresh_token });
    if (error) return null;
    return data.user ?? null;
  }

  async fetchAllItems(): Promise<SavedItem[]> {
    const user = await this.getUser();
    if (!user) return [];

    const { data, error } = await this.client
      .from('saved_items')
      .select('*')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false });

    if (error) throw new Error(error.message);
    return (data ?? []) as SavedItem[];
  }

  async upsertItem(item: SavedItem): Promise<SavedItem> {
    const user = await this.getUser();
    if (!user) throw new Error('Chưa đăng nhập Supabase');

    const payload = { ...item, user_id: user.id };
    const { data, error } = await this.client
      .from('saved_items')
      .upsert(payload, { onConflict: 'user_id,language_code,item_type,lemma' })
      .select()
      .single();

    if (error) throw new Error(error.message);
    return data as SavedItem;
  }

  async upsertBulk(items: SavedItem[]): Promise<void> {
    if (items.length === 0) return;
    const user = await this.getUser();
    if (!user) return;

    const payloads = items.map((item) => ({ ...item, user_id: user.id }));
    const { error } = await this.client
      .from('saved_items')
      .upsert(payloads, { onConflict: 'user_id,language_code,item_type,lemma' });

    if (error) throw new Error(error.message);
  }

  async deleteItem(id: string): Promise<void> {
    const user = await this.getUser();
    if (!user) return;

    const { error } = await this.client
      .from('saved_items')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) throw new Error(error.message);
  }

  async uploadScreenshotDataUrl(dataUrl: string, itemId: string): Promise<string> {
    const user = await this.getUser();
    if (!user || !dataUrl.startsWith('data:image/')) return dataUrl;

    try {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const path = `${user.id}/${itemId}.jpg`;
      const { error } = await this.client.storage
        .from('screenshots')
        .upload(path, blob, { contentType: 'image/jpeg', upsert: true });

      if (error) return dataUrl;
      const { data } = this.client.storage.from('screenshots').getPublicUrl(path);
      return data.publicUrl || dataUrl;
    } catch {
      return dataUrl;
    }
  }
}
