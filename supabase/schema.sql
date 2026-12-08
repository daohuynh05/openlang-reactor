-- ============================================================================
-- OpenLang Reactor — Supabase PostgreSQL Schema & Row Level Security (RLS)
-- Paste this entire script into Supabase Dashboard -> SQL Editor -> Run
-- ============================================================================

-- 1. Saved Words & Phrases Table
create table if not exists public.saved_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  language_code text not null check (language_code in ('en', 'zh')),
  item_type text not null check (item_type in ('word', 'phrase')),
  text text not null,
  lemma text not null,
  translation text not null default '',
  phonetic text not null default '',
  notes text not null default '',
  stage text not null default 'learning' check (stage in ('learning', 'known', 'ignored')),
  color_tag text not null default 'none' check (color_tag in ('none', 'green', 'yellow', 'red', 'blue')),
  frequency_rank integer,
  context_sentence text not null default '',
  context_translation text not null default '',
  video_id text not null default '',
  video_title text not null default '',
  timestamp_sec real not null default 0,
  screenshot_url text not null default '',
  -- SM-2 Spaced Repetition fields
  srs_interval integer not null default 0,
  srs_ease real not null default 2.5,
  srs_reps integer not null default 0,
  next_review_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Prevent duplicate lemmas per user/language/type
create unique index if not exists saved_items_unique_user_item
  on public.saved_items (user_id, language_code, item_type, lemma);

create index if not exists saved_items_user_lang_idx
  on public.saved_items (user_id, language_code, updated_at desc);

create index if not exists saved_items_review_idx
  on public.saved_items (user_id, language_code, next_review_at asc);

-- 2. User Settings Table
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  study_lang text not null default 'en' check (study_lang in ('en', 'zh')),
  native_lang text not null default 'vi',
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 3. Auto-update updated_at trigger
create or replace function public.handle_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists set_saved_items_updated_at on public.saved_items;
create trigger set_saved_items_updated_at
  before update on public.saved_items
  for each row execute function public.handle_updated_at();

drop trigger if exists set_user_settings_updated_at on public.user_settings;
create trigger set_user_settings_updated_at
  before update on public.user_settings
  for each row execute function public.handle_updated_at();

-- 4. Row Level Security (RLS)
alter table public.saved_items enable row level security;
alter table public.user_settings enable row level security;

drop policy if exists "Users can manage own saved_items" on public.saved_items;
create policy "Users can manage own saved_items"
  on public.saved_items
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can manage own settings" on public.user_settings;
create policy "Users can manage own settings"
  on public.user_settings
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 5. Storage bucket for compressed YouTube video screenshots (optional)
insert into storage.buckets (id, name, public)
values ('screenshots', 'screenshots', true)
on conflict (id) do nothing;

drop policy if exists "Users can upload own screenshots" on storage.objects;
create policy "Users can upload own screenshots"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'screenshots' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users can view screenshots" on storage.objects;
create policy "Users can view screenshots"
  on storage.objects
  for select
  using (bucket_id = 'screenshots');

drop policy if exists "Users can delete own screenshots" on storage.objects;
create policy "Users can delete own screenshots"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'screenshots' and (storage.foldername(name))[1] = auth.uid()::text);
