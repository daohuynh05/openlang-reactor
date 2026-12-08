# OpenLang Reactor

Hệ thống học ngôn ngữ tự chủ (chi phí **$0/tháng**) gồm **Chrome Extension MV3 cho YouTube** + **Web App Mobile-first (PWA)** đồng bộ đám mây qua **Supabase Free Tier**. Hỗ trợ **Tiếng Anh (EN → VI)** và **Tiếng Trung (ZH → VI + Pinyin)**.

## Cấu trúc dự án

- `packages/shared`: Bộ xử lý ngôn ngữ (EN Lemmatizer, ZH `Intl.Segmenter` + Pinyin), tra từ điển, thuật toán Flashcard SM-2, exporter Anki/CSV/JSON, Supabase Cloud Sync.
- `apps/extension`: Chrome Extension MV3 cho YouTube (phụ đề song ngữ, phím tắt `A/S/D/Q`, Auto-Pause, click tra từ, highlight từ đã lưu, chụp ảnh khung hình).
- `apps/web`: Web App responsive học trên máy tính & điện thoại (`/saved-items`, Flashcard SRS, Export Anki).
- `supabase/schema.sql`: Script SQL tạo bảng Postgres + Row Level Security + Storage Bucket.

## Hướng dẫn chạy nhanh

```bash
# 1. Cài dependencies
pnpm install

# 2. Chạy unit tests
pnpm test

# 3. Build toàn bộ (Shared + Extension + Web App)
pnpm build

# 4. Chạy Web App ở chế độ dev
pnpm dev:web
```

## Cài Chrome Extension lên trình duyệt

1. Chạy `pnpm build:ext` (tạo thư mục `apps/extension/dist`).
2. Mở Chrome → truy cập `chrome://extensions/`.
3. Bật **Developer mode** (góc trên bên phải) → bấm **Load unpacked** → chọn thư mục `apps/extension/dist`.
4. Mở bất kỳ video YouTube nào có phụ đề để sử dụng!

## Bật đồng bộ đám mây miễn phí & mở trên điện thoại

1. Tạo 1 project miễn phí tại [supabase.com](https://supabase.com).
2. Vào **SQL Editor** → dán toàn bộ nội dung file `supabase/schema.sql` → bấm **Run**.
3. Copy **Project URL** và **Anon Public Key** (trong *Settings → API*).
4. Deploy thư mục `apps/web` lên **Vercel** hoặc **Cloudflare Pages** (miễn phí, chọn root directory `apps/web` hoặc build command `pnpm build:web` từ root, output `apps/web/dist`).
5. Dán `Supabase URL` & `Anon Key` vào cả Extension Popup và Web App Settings, đăng nhập cùng 1 email → mọi từ vựng & ảnh chụp video sẽ tự đồng bộ giữa máy tính và điện thoại!
