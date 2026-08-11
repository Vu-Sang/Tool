# ⚡ YouTube SEO Assistant

> Chrome Extension tối ưu hóa SEO cho video YouTube — tương tự vidIQ

## Tính Năng

| Tính năng | Mô tả |
|---|---|
| 🔍 **SEO Score** | Chấm điểm 0–100 cho tiêu đề, mô tả, tags theo thời gian thực |
| 🤖 **AI Gợi ý** | Gemini AI sinh tiêu đề, mô tả, hashtag, tags phù hợp |
| 📊 **Completion Rings** | 4 vòng tròn tiến trình hiển thị độ hoàn thiện từng phần |
| ✍️ **Auto-Fill** | 1-click áp dụng gợi ý trực tiếp vào YouTube Studio |
| 🌐 **Đa ngôn ngữ** | Gợi ý bằng Tiếng Việt hoặc Tiếng Anh |

## Cài Đặt (Developer Mode)

1. Mở Chrome → vào `chrome://extensions`
2. Bật **Developer mode** (góc trên phải)
3. Nhấn **Load unpacked**
4. Chọn thư mục `youtube-seo-extension`
5. Extension đã được cài!

## Cấu Hình API Key

1. Nhấn icon extension ⚡ → **Cài đặt & API Key**
2. Lấy Gemini API key miễn phí tại [Google AI Studio](https://aistudio.google.com/app/apikey)
3. Dán key vào ô **Gemini API Key** → Lưu

## Cách Sử Dụng

1. Mở [YouTube Studio](https://studio.youtube.com)
2. Upload video hoặc mở video để chỉnh sửa
3. **Panel trái** xuất hiện với SEO Score và gợi ý
4. **Panel phải** hiển thị 4 vòng tròn hoàn thiện
5. Nhấn **🤖 Phân tích & Gợi ý AI** → chờ kết quả
6. Click **Áp dụng** để điền gợi ý vào các ô

## Cấu Trúc Dự Án

```
youtube-seo-extension/
├── manifest.json           # Chrome Extension v3
├── background/
│   └── service_worker.js   # Gemini API handler
├── content/
│   └── content.js          # Panel injection + auto-fill
├── sidebar/
│   └── sidebar.css         # Panel styles (dark glassmorphism)
├── utils/
│   ├── seo_scorer.js       # SEO scoring engine
│   └── storage.js          # Chrome storage helpers
├── ai/
│   └── analyzer.js         # AI prompt builder
├── popup/
│   ├── popup.html          # Extension popup
│   └── popup.js
├── options/
│   ├── options.html        # Settings page
│   └── options.js
└── assets/icons/           # Extension icons
```

## Bảng Tính Điểm SEO

| Hạng mục | Tiêu chí | Điểm |
|---|---|---|
| **Tiêu đề** | Độ dài 40–70 ký tự | 20 |
| | Có từ khóa chính | 20 |
| | Không ALL CAPS | 10 |
| **Mô tả** | Độ dài > 500 ký tự | 20 |
| | Có 3–15 hashtag | 15 |
| | Có Call-to-Action | 10 |
| **Tags** | 5–15 tags | 20 |
| | Tag khớp từ khóa | 15 |
| | Dưới 500 ký tự | 10 |
| **Tổng** | | **140 → quy về 100** |
