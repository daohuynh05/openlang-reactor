import {
  DEFAULT_SETTINGS,
  SupabaseCloudSync,
  createSavedItemRecord,
  explainAllTabsWithGemini,
  explainWithGemini,
  fetchWordFrequencyRank,
  getItemCompositeKey,
  lookupWord,
  mergeSavedItems,
  translateBatch,
  translateBatchWithGemini,
  translateText,
  type CustomAiPrompt,
  type LanguageCode,
  type NativeLanguageCode,
  type SavedItem,
  type UserSettings,
} from '@openlang/shared';

const rankMemCache = new Map<string, number>();
const transMemCache = new Map<string, string>();

const TOP_COMMON_EN = new Set([
  'the','be','to','of','and','a','in','that','have','i','it','for','not','on','with','he','as','you','do','at',
  'this','but','his','by','from','they','we','say','her','she','or','an','will','my','one','all','would','there',
  'their','what','so','up','out','if','about','who','get','which','go','me','when','make','can','like','time','no',
  'just','him','know','take','person','into','year','your','good','some','could','them','see','other','than','then',
  'now','look','only','come','its','over','think','also','back','after','use','two','how','our','work','first','well',
  'way','even','new','want','because','any','these','give','day','most','us','is','are','was','were','been','has',
  'had','did','does','got','going','don\'t','didn\'t','won\'t','can\'t','it\'s','that\'s','i\'m','you\'re','we\'re',
  'i\'ve','you\'ve','we\'ve','they\'ve','i\'ll','you\'ll','we\'ll','they\'ll','i\'d','you\'d','we\'d','they\'d',
  'isn\'t','aren\'t','wasn\'t','weren\'t','haven\'t','hasn\'t','doesn\'t','wouldn\'t','couldn\'t','shouldn\'t',
  'there\'s','what\'s','let\'s','who\'s','where\'s','here\'s','uh','um','oh','yeah','okay','ok',
  'they\'re','he\'s','she\'s','here','where','why','very','much','more','many','still','right','too','down','off',
  'need','feel','try','leave','call','put','keep','let','begin','seem','help','talk','turn','start','show','hear',
  'play','run','move','live','believe','hold','bring','happen','write','sit','stand','lose','pay','meet','include',
  'continue','set','learn','change','lead','understand','watch','follow','stop','create','speak','read','allow','add',
  'spend','grow','open','walk','win','offer','remember','love','consider','appear','buy','wait','serve','die','send',
  'build','stay','fall','cut','reach','kill','remain','big','small','long','little','own','old','great','high','next',
  'same','able','last','sure','thing','man','woman','child','world','life','hand','part','place','case','week','point',
  'house','home','water','room','mother','area','money','story','fact','month','lot','study','book','eye','job','word',
  'side','kind','head','far','house','friend','father','power','hour','game','line','end','member','law','car','city',
  'name','team','minute','idea','kid','body','back','parent','face','others','level','office','door','health','art',
  'war','history','party','result','morning','reason','girl','guy','food','moment','air','teacher','force','pretty',
  'actually','really','probably','maybe','already','always','never','often','around','through','before','between',
  'under','while','might','must','should','every','each','both','few','those','such','cause',
]);

const STORAGE_KEYS = {
  ITEMS: 'olr_saved_items',
  SETTINGS: 'olr_settings',
  ENABLED: 'olr_enabled',
} as const;

const chromeStorageAdapter = {
  async getItem(key: string): Promise<string | null> {
    const res = await chrome.storage.local.get(key);
    return (res[key] as string | undefined) ?? null;
  },
  async setItem(key: string, value: string): Promise<void> {
    await chrome.storage.local.set({ [key]: value });
  },
  async removeItem(key: string): Promise<void> {
    await chrome.storage.local.remove(key);
  },
};

async function getSettings(): Promise<UserSettings> {
  const res = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  const stored = (res[STORAGE_KEYS.SETTINGS] as Partial<UserSettings> | undefined) ?? {};
  const merged = { ...DEFAULT_SETTINGS, ...stored };
  // Auto-migrate legacy localhost / empty Supabase defaults
  if (!merged.webAppUrl || merged.webAppUrl.includes('localhost:5173')) {
    merged.webAppUrl = DEFAULT_SETTINGS.webAppUrl;
  }
  if (!merged.supabaseUrl) merged.supabaseUrl = DEFAULT_SETTINGS.supabaseUrl;
  if (!merged.supabaseAnonKey) merged.supabaseAnonKey = DEFAULT_SETTINGS.supabaseAnonKey;
  return merged;
}

async function getLocalItems(): Promise<SavedItem[]> {
  const res = await chrome.storage.local.get(STORAGE_KEYS.ITEMS);
  return (res[STORAGE_KEYS.ITEMS] as SavedItem[] | undefined) ?? [];
}

async function setLocalItems(items: SavedItem[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.ITEMS]: items });
}

let cachedCloudKey = '';
let cachedCloudInstance: SupabaseCloudSync | null = null;

async function getCloudSync(existingSettings?: UserSettings): Promise<SupabaseCloudSync | null> {
  const settings = existingSettings ?? (await getSettings());
  if (!settings.supabaseUrl || !settings.supabaseAnonKey) return null;
  const key = `${settings.supabaseUrl}::${settings.supabaseAnonKey}`;
  if (cachedCloudInstance && cachedCloudKey === key) {
    return cachedCloudInstance;
  }
  cachedCloudKey = key;
  cachedCloudInstance = new SupabaseCloudSync(
    { url: settings.supabaseUrl, anonKey: settings.supabaseAnonKey },
    chromeStorageAdapter
  );
  return cachedCloudInstance;
}

async function syncWithCloud(): Promise<{ items: SavedItem[]; synced: boolean; email?: string }> {
  const local = await getLocalItems();
  const cloud = await getCloudSync();
  if (!cloud) return { items: local, synced: false };

  const user = await cloud.getUser();
  if (!user) return { items: local, synced: false };

  const remote = await cloud.fetchAllItems();
  const merged = mergeSavedItems(local, remote);
  await setLocalItems(merged);
  if (merged.length > 0) {
    await cloud.upsertBulk(merged);
  }
  return { items: merged, synced: true, email: user.email };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'GET_STATE': {
          const [settings, items, enabledObj] = await Promise.all([
            getSettings(),
            getLocalItems(),
            chrome.storage.local.get(STORAGE_KEYS.ENABLED),
          ]);
          const enabled = enabledObj[STORAGE_KEYS.ENABLED] !== false;
          let userEmail: string | undefined;
          const cloud = await getCloudSync();
          if (cloud) {
            const user = await cloud.getUser();
            userEmail = user?.email;
          }
          sendResponse({ ok: true, settings, items, enabled, userEmail });
          return;
        }

        case 'UPDATE_SETTINGS': {
          const current = await getSettings();
          const next = { ...current, ...(message.payload as Partial<UserSettings>) };
          await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
          sendResponse({ ok: true, settings: next });
          return;
        }

        case 'SET_ENABLED': {
          await chrome.storage.local.set({ [STORAGE_KEYS.ENABLED]: Boolean(message.enabled) });
          sendResponse({ ok: true });
          return;
        }

        case 'LOOKUP_WORD': {
          const { word, lang, nativeLang } = message.payload as {
            word: string;
            lang: LanguageCode;
            nativeLang: NativeLanguageCode;
          };
          const result = await lookupWord(word, lang, nativeLang);
          if (result.frequencyRank && result.lemma) {
            rankMemCache.set(result.lemma.toLowerCase(), result.frequencyRank);
          }
          sendResponse({ ok: true, result });
          return;
        }

        case 'BATCH_RANK_LOOKUP': {
          const { lemmas, lang } = message.payload as { lemmas: string[]; lang: LanguageCode };
          const ranks: Record<string, number> = {};
          if (lang !== 'en') {
            sendResponse({ ok: true, ranks });
            return;
          }
          const toFetch: string[] = [];
          for (const raw of lemmas) {
            const l = raw.toLowerCase().trim();
            if (!l || l.length <= 2) {
              ranks[l] = 100;
              continue;
            }
            if (TOP_COMMON_EN.has(l)) {
              ranks[l] = 300;
              continue;
            }
            const cached = rankMemCache.get(l);
            if (cached !== undefined) {
              ranks[l] = cached;
            } else {
              toFetch.push(l);
            }
          }
          await Promise.all(
            toFetch.slice(0, 25).map(async (l) => {
              const r = await fetchWordFrequencyRank(l, 'en');
              const val = r ?? 2500;
              rankMemCache.set(l, val);
              ranks[l] = val;
            })
          );
          sendResponse({ ok: true, ranks });
          return;
        }

        case 'TRANSLATE_TEXT': {
          const { text, sourceLang, targetLang } = message.payload as {
            text: string;
            sourceLang: LanguageCode | 'auto';
            targetLang: NativeLanguageCode;
          };
          const cacheKey = `${sourceLang}:${targetLang}:${text}`;
          const cached = transMemCache.get(cacheKey);
          if (cached !== undefined) {
            sendResponse({ ok: true, translation: cached });
            return;
          }
          const translation = await translateText(text, sourceLang, targetLang);
          if (translation) transMemCache.set(cacheKey, translation);
          sendResponse({ ok: true, translation });
          return;
        }

        case 'BATCH_TRANSLATE': {
          const settings = await getSettings();
          const hasByok = Boolean(settings.geminiApiKey?.trim());
          const cloud = hasByok ? null : await getCloudSync(settings);
          const accessToken = cloud ? await cloud.getAccessToken() : '';
          const { items: batchItems, sourceLang, targetLang, videoTitle } = message.payload as {
            items: Array<{ id: number; text: string }>;
            sourceLang: LanguageCode | 'auto';
            targetLang: NativeLanguageCode;
            videoTitle?: string;
          };
          const useGemini = Boolean(settings.geminiApiKey?.trim() || accessToken);
          const enginePrefix = useGemini ? 'gem' : 'gtx';
          const translations: Record<number, string> = {};
          const uncached: Array<{ id: number; text: string; key: string }> = [];

          for (const entry of batchItems) {
            const key = `${enginePrefix}:${sourceLang}:${targetLang}:${entry.text}`;
            const cached = transMemCache.get(key);
            if (cached !== undefined) {
              translations[entry.id] = cached;
            } else {
              uncached.push({ ...entry, key });
            }
          }

          if (uncached.length > 0) {
            const rawLines = uncached.map((u) => u.text);
            let results: string[] | null = null;
            if (useGemini) {
              results = await translateBatchWithGemini(
                rawLines,
                videoTitle || '',
                sourceLang,
                targetLang,
                settings.geminiApiKey,
                accessToken
              );
            }
            if (!results) {
              results = await translateBatch(rawLines, sourceLang, targetLang);
            }
            uncached.forEach((u, idx) => {
              const tr = results?.[idx] || '';
              if (tr) transMemCache.set(u.key, tr);
              translations[u.id] = tr;
            });
          }

          sendResponse({ ok: true, translations });
          return;
        }

        case 'EXPLAIN_AI_ALL': {
          const settings = await getSettings();
          // Skip Supabase session lookup completely when user has a BYOK key (saves extra storage/auth lock)
          const hasByok = Boolean(settings.geminiApiKey?.trim());
          const accessToken = hasByok
            ? ''
            : ((await getCloudSync(settings)) ? await (await getCloudSync(settings))!.getAccessToken() : '');
          const { word, sentence, lang, prompts } = message.payload as {
            word: string;
            sentence: string;
            lang: LanguageCode;
            prompts: CustomAiPrompt[];
          };
          const startedAt = Date.now();
          const explanations = await explainAllTabsWithGemini(
            word,
            sentence,
            lang,
            prompts,
            settings.geminiApiKey,
            accessToken
          );
          const elapsedMs = Date.now() - startedAt;
          console.info(`[OpenLang][AI] EXPLAIN_AI_ALL("${word}") completed in ${elapsedMs}ms`);
          sendResponse({ ok: true, explanations, elapsedMs });
          return;
        }

        case 'EXPLAIN_AI': {
          const settings = await getSettings();
          const cloud = await getCloudSync();
          const accessToken = cloud ? await cloud.getAccessToken() : '';
          const { word, sentence, lang, mode, template } = message.payload as {
            word: string;
            sentence: string;
            lang: LanguageCode;
            mode?: 'explain' | 'examples' | 'grammar';
            template?: string;
          };
          const explanation = await explainWithGemini(
            word,
            sentence,
            lang,
            settings.geminiApiKey,
            mode ?? 'explain',
            template,
            accessToken
          );
          sendResponse({ ok: true, explanation });
          return;
        }

        case 'SAVE_ITEM': {
          const items = await getLocalItems();
          const incoming = createSavedItemRecord(message.payload);
          const key = getItemCompositeKey(incoming);
          const existingIdx = items.findIndex((i) => getItemCompositeKey(i) === key);

          let saved: SavedItem;
          if (existingIdx >= 0) {
            saved = {
              ...items[existingIdx],
              ...incoming,
              id: items[existingIdx].id,
              created_at: items[existingIdx].created_at,
              updated_at: new Date().toISOString(),
            };
            items[existingIdx] = saved;
          } else {
            saved = incoming;
            items.unshift(saved);
          }

          const cloud = await getCloudSync();
          if (cloud) {
            const user = await cloud.getUser();
            if (user) {
              if (saved.screenshot_url?.startsWith('data:image/')) {
                saved.screenshot_url = await cloud.uploadScreenshotDataUrl(saved.screenshot_url, saved.id);
              }
              try {
                saved = await cloud.upsertItem(saved);
                const idx = items.findIndex((i) => getItemCompositeKey(i) === key);
                if (idx >= 0) items[idx] = saved;
              } catch {
                // Keep local copy even if cloud fails
              }
            }
          }

          await setLocalItems(items);
          sendResponse({ ok: true, item: saved, items });
          return;
        }

        case 'DELETE_ITEM': {
          const id = message.id as string;
          const items = (await getLocalItems()).filter((i) => i.id !== id);
          await setLocalItems(items);
          const cloud = await getCloudSync();
          if (cloud) {
            try {
              await cloud.deleteItem(id);
            } catch {
              // ignore offline
            }
          }
          sendResponse({ ok: true, items });
          return;
        }

        case 'CLOUD_SIGN_IN': {
          const cloud = await getCloudSync();
          if (!cloud) throw new Error('Vui lòng nhập Supabase URL và Anon Key trước.');
          const user = await cloud.signIn(message.email, message.password);
          const syncRes = await syncWithCloud();
          sendResponse({ ok: true, email: user.email, items: syncRes.items });
          return;
        }

        case 'CLOUD_SIGN_UP': {
          const cloud = await getCloudSync();
          if (!cloud) throw new Error('Vui lòng nhập Supabase URL và Anon Key trước.');
          const user = await cloud.signUp(message.email, message.password);
          sendResponse({ ok: true, email: user?.email });
          return;
        }

        case 'CLOUD_SIGN_OUT': {
          const cloud = await getCloudSync();
          if (cloud) await cloud.signOut();
          await setLocalItems([]);
          sendResponse({ ok: true });
          return;
        }

        case 'CLOUD_SYNC_NOW': {
          const syncRes = await syncWithCloud();
          sendResponse({ ok: true, ...syncRes });
          return;
        }

        case 'SYNC_WEBAPP_SESSION': {
          const cloud = await getCloudSync();
          if (!cloud) {
            sendResponse({ ok: false });
            return;
          }
          const { access_token, refresh_token } = message.payload as {
            access_token: string;
            refresh_token: string;
          };
          const user = await cloud.setSession(access_token, refresh_token);
          if (user) {
            const syncRes = await syncWithCloud();
            sendResponse({ ok: true, email: user.email, items: syncRes.items });
          } else {
            sendResponse({ ok: false });
          }
          return;
        }

        default:
          sendResponse({ ok: false, error: 'Unknown message type' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  })();

  return true;
});
