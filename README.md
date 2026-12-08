# ⚛️ OpenLang Reactor

**Hệ thống học Tiếng Anh & Tiếng Trung mã nguồn mở (chi phí $0/tháng)** thay thế Language Reactor Pro — gồm **Chrome Extension MV3 cho YouTube** và **Web App Mobile-first (iOS PWA)** đồng bộ đám mây hai chiều qua **Supabase**.

🌐 **Live Web App (iOS PWA):** [https://openlang-reactor.vercel.app](https://openlang-reactor.vercel.app)

![YouTube English Bilingual Subtitles](docs/screenshots/youtube-english-subtitles.jpg)

---

## ✨ Tính năng nổi bật

### 1. 🧩 Chrome Extension cho YouTube (`apps/extension`)
- **Phụ đề song ngữ ngay trong khung video YouTube:** Tự động lọc nhiễu (`[music]`, `[laughter]`, `>>`), tách & gộp câu thông minh theo mốc `tStartMs + tOffsetMs`, dịch khớp 1-1 từng câu (hỗ trợ dịch ngữ cảnh bằng **Gemini 2.5 Flash** hoặc Google Translate miễn phí).
- **Tô màu độ khó theo Rank tần suất:** Tự động phân màu từ thông dụng (trắng), trung cấp (cam ấm), ít gặp (tím lavender) + tự highlight mọi biến thể từ đã lưu (`crack / cracks / cracking`, `go / went`).
- **Popup Từ điển nổi ngay trên phụ đề:** Click 1 từ (hoặc **bôi đen nhiều từ** để tra Phrasal Verb/cụm từ) → tự pause video, xem phiên âm IPA/Pinyin, thanh **Rank tần suất**, 3 trạng thái (`Known / Learning / Bỏ qua`), 5 thẻ màu, **AI Assistant Prompts tùy chỉnh** (`Giải thích | Ví dụ | Ngữ pháp`...) và mục **`Examples: Current text`** lọc toàn bộ câu chứa từ đó trong video. Tự động đóng khi bấm phát tiếp video.
- **Sidebar Transcript bên cạnh video:** Mặc định thu gọn, bật bằng nút nổi `☰ Sub`, tự co gọn khung YouTube (cả Normal Mode lẫn Theater View) để nằm cạnh video mà không che hình.
- **4 Theme phụ đề tối ưu sẵn:** `Cinema Dark`, `Netflix Viền Đen`, `Siêu Rõ (To)`, `Sáng Thanh Lịch` + thanh kéo chỉnh cỡ chữ, độ mờ nền, màu chữ realtime.
- **Tự động nhận phiên đăng nhập từ Web App:** Đăng nhập 1 lần trên Web App là Extension tự đồng bộ tài khoản lên Supabase.

### 2. 📱 Web App Mobile-First & iOS PWA (`apps/web`)
- **Saved Items (`Saved Words` · `Saved Phrases` · `All Words`):** Quản lý từ & cụm từ đã lưu kèm ảnh chụp khung hình + link nhảy lại đúng giây trên YouTube; đo tiến độ vốn từ cốt lõi (**CEFR A1–C1** & **HSK 1–4**).
- **📺 Xem YouTube Song Ngữ ngay trên iPhone:** Dán bất kỳ link YouTube nào để xem inline kèm phụ đề song ngữ, chạm tra từ & lưu thẳng lên Supabase ngay trên điện thoại.
- **📄 Đọc văn bản (Reader) + Tô màu 4 thanh điệu Tiếng Trung:** Dán bài báo/truyện/lời bài hát Anh–Trung, tự tách từ, gắn Pinyin tô màu 4 thanh điệu (`Thanh 1 Đỏ · Thanh 2 Xanh lá · Thanh 3 Xanh dương · Thanh 4 Tím`) và highlight từ đã lưu.
- **🧠 4 Chế độ Ôn tập & Luyện nói (`Ôn tập`):**
  1. **Flashcard SRS (SM-2):** Hiển thị chính xác thời gian hẹn ôn lại (`10 phút`, `1 ngày`, `4 ngày`, `6 ngày`...).
  2. **🎧 Nghe & Điền từ (Cloze Listening):** Giống PhrasePump, hỗ trợ chọn 4 đáp án 1 tay trên điện thoại hoặc tự gõ.
  3. **🎙️ Shadowing chấm điểm phát âm:** Bấm mic đọc theo câu mẫu, tô xanh/đỏ từng từ và chấm `%` độ khớp.
  4. **💬 AI Chat ép dùng từ đang học:** Chọn 5 từ `Learning` làm nhiệm vụ để đặt câu hội thoại cùng Gemini + góp ý ngữ pháp tiếng Việt.
- **🔥 Streak 7 ngày & Export Anki:** Đếm chuỗi ngày học liên tiếp, biểu đồ 7 ngày, xuất **Anki (`.tsv`)**, **Excel (`.csv` UTF-8)** và **JSON Backup**.

---

## 📸 Ảnh chụp màn hình

### Web App — Quản lý từ vựng & Tiến độ CEFR (`All Words`)
![Web App All Words](docs/screenshots/webapp-all-words.png)

### Flashcard SRS & Luyện tập trên Web / Điện thoại
![Flashcard SRS](docs/screenshots/webapp-flashcard-srs.png)

### Chi tiết Từ điển & Cài đặt Theme Extension
| Từ điển chi tiết & Ngữ cảnh video | Popup Extension (4 Theme, Cỡ chữ, AI Prompts) |
| :---: | :---: |
| ![Web App Dictionary](docs/screenshots/webapp-dictionary.png) | ![Extension Popup](docs/screenshots/extension-popup.png) |

---

## ⌨️ Phím tắt trên YouTube

| Phím | Chức năng |
| :---: | :--- |
| `A` | Lùi về câu phụ đề trước |
| `S` | Lặp lại câu phụ đề hiện tại |
| `D` | Nhảy sang câu phụ đề tiếp theo |
| `R` | Bật / tắt **Loop** lặp câu liên tục (Shadowing) |
| `Q` | Bật / tắt **Auto-Pause** tự dừng cuối mỗi câu |
| `E` | Bật / tắt **Làm mờ bản dịch** để luyện nghe |
| `Space` | Phát / Dừng video (tự đóng Popup Từ điển khi phát tiếp) |

---

## 🏗️ Kiến trúc Monorepo

```text
openlang-reactor/
├── api/
│   └── yt-captions.ts        # Vercel Serverless Function lấy phụ đề YouTube cho iPhone PWA
├── packages/
│   └── shared/               # Types, EN Lemmatizer, ZH Tokenizer + 4-Tone Pinyin, SM-2 SRS, Exporters, Supabase Sync
├── apps/
│   ├── extension/            # Chrome Extension MV3 (React + Shadow DOM + esbuild)
│   └── web/                  # Mobile-first iOS PWA (Vite + React + Tailwind CSS v4)
├── supabase/
│   └── schema.sql            # PostgreSQL schema, Row Level Security (Multi-user) & Storage bucket
└── vercel.json               # Cấu hình build & SPA rewrite cho Vercel
```

---

## 🚀 Hướng dẫn cài đặt & sử dụng

### 1. Cài đặt & Build từ mã nguồn
Yêu cầu: **Node.js ≥ 20** và **pnpm**.

```bash
git clone https://github.com/daohuynh05/openlang-reactor.git
cd openlang-reactor

# Cài dependencies
pnpm install

# Chạy unit tests
pnpm test

# Build toàn bộ (Shared Core + Chrome Extension + Web App)
pnpm build
```

### 2. Nạp Chrome Extension lên trình duyệt
1. Chạy `pnpm build:ext` (xuất ra thư mục `apps/extension/dist`).
2. Mở Chrome → truy cập `chrome://extensions/`.
3. Bật **Developer mode** (góc trên bên phải) → bấm **Load unpacked** → chọn thư mục `apps/extension/dist`.
4. Mở bất kỳ video YouTube tiếng Anh hoặc tiếng Trung có phụ đề để sử dụng!

### 3. Cài thành App (PWA) trên iPhone
1. Mở **Safari** trên iPhone → truy cập [https://openlang-reactor.vercel.app](https://openlang-reactor.vercel.app).
2. Bấm nút **Chia sẻ (Share ↑)** → chọn **Thêm vào MH chính (Add to Home Screen)**.
3. Đăng nhập cùng 1 email trên Web App & Extension để đồng bộ dữ liệu hai chiều!

### 4. Tự host bản riêng (Self-host miễn phí $0)
1. Tạo project miễn phí trên [Supabase](https://supabase.com) → dán nội dung `supabase/schema.sql` vào **SQL Editor** → bấm **Run**.
2. Deploy repo này lên [Vercel](https://vercel.com) với 2 biến môi trường:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. *(Tùy chọn)* Lấy **Gemini API Key miễn phí** tại [Google AI Studio](https://aistudio.google.com/apikey) dán vào mục Cài đặt để bật dịch phụ đề theo ngữ cảnh, AI Chat và các tab AI Prompts tùy chỉnh.

---

## 📄 License

MIT License — Tự do sử dụng, chỉnh sửa và tự host cho mục đích học tập cá nhân.
