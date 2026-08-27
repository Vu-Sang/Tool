// ─── AI Analyzer — Giao tiếp với Background Service Worker ───────────────────
// Nhận phân tích từ Gemini AI (qua service_worker) hoặc fallback rule-based

const AIAnalyzer = (() => {
  'use strict';

  // ─── Main analyze function ─────────────────────────────────────────────────
  async function analyze({ filename, contextHint, manualDesc, manualCategory, isRefresh, tone, platform = 'youtube' } = {}) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(
          { type: 'ANALYZE_VIDEO', filename, contextHint, manualDesc, manualCategory, isRefresh, tone, platform },
          (response) => {
            if (chrome.runtime.lastError) {
              console.warn('[Analyzer] sendMessage error:', chrome.runtime.lastError.message);
              // Fallback rule-based nếu không kết nối được service worker
              const lang = document.documentElement.lang?.startsWith('vi') ? 'vi' : 'vi';
              resolve({ ok: true, data: ruleBased(filename, lang, platform), source: 'rule-based (offline)' });
              return;
            }

            if (!response) {
              console.warn('[Analyzer] No response from service worker, falling back to rule-based');
              const lang = 'vi';
              resolve({ ok: true, data: ruleBased(filename, lang, platform), source: 'rule-based (no-response)' });
              return;
            }

            // Service worker trả về { suggestions, source } hoặc { error }
            if (response.error) {
              console.warn('[Analyzer] Service worker error:', response.error);
              const lang = 'vi';
              resolve({ ok: true, data: response.suggestions || ruleBased(filename, lang, platform), source: 'rule-based (sw-error)', error: response.error });
              return;
            }

            resolve({
              ok: true,
              data: response.suggestions,
              source: response.source || 'gemini'
            });
          }
        );
      } catch (err) {
        console.error('[Analyzer] analyze() crash:', err);
        resolve({ ok: false, error: err.message, data: null });
      }
    });
  }

  // ─── Rule-based fallback ───────────────────────────────────────────────────
  function ruleBased(filename, lang, platform = 'youtube') {
    const rawName = (filename || 'Video').replace(/\.[^/.]+$/, '').replace(/[_\-]+/g, ' ').trim() || 'Video';
    const lower = rawName.toLowerCase();
    const isFamilyTheme = lower.includes('me') || lower.includes('nho') || lower.includes('gia dinh') || lower.includes('family') || lower.includes('que') || lower.includes('nha') || lower.includes('tinh cam') || lower.includes('tam su');
    const isGameOrHighlight = /highlight|gameplay|esport|lol|valorant|pubg|rank|game|match|pvp|best moments/i.test(rawName);

    const displayTitle = isFamilyTheme ? 'Nơi Nhỏ Mang Tên Mẹ' : (rawName.charAt(0).toUpperCase() + rawName.slice(1));
    const vi = (lang === 'vi');

    const titles = isFamilyTheme ? [
      { text: `${displayTitle}: Thông Điệp Tình Cảm Gia Đình Lắng Đọng`, score: 92, reason: 'Tối ưu tìm kiếm theo chủ đề gia đình' },
      { text: `${displayTitle} | Ký Ức Tuổi Thơ Đong Đầy Cảm Xúc`, score: 88, reason: 'Hook tò mò & chạm cảm xúc' },
      { text: `${displayTitle} – Góc Nhỏ Bình Yên Và Tình Yêu Của Mẹ`, score: 85, reason: 'Cân bằng SEO & Cảm xúc' },
      { text: `Lời Tự Tình Gửi Mẹ: ${displayTitle}`, score: 80, reason: 'Góc nhìn sáng tạo & sâu sắc' },
      { text: `Tổng Hợp Giai Điệu ${displayTitle} Hay Nhất`, score: 75, reason: 'Tập trung chủ đề & âm nhạc' }
    ] : [
      { text: `${displayTitle}: Màn Trình Diễn Đỉnh Cao & Diễn Biến Kịch Tính`, score: 92, reason: 'Search-focused (Tối ưu tìm kiếm)' },
      { text: `${displayTitle} | Màn Thể Hiện Gây Bất Ngờ Khiến Fan Ngỡ Ngàng`, score: 88, reason: 'Curiosity-focused (Hook tò mò)' },
      { text: `Highlights ${displayTitle} | Trận Đấu Một Chiều Đầy Ấn Tượng`, score: 85, reason: 'Balanced (Cân bằng SEO & Clickability)' },
      { text: `${displayTitle} – Khoảnh Khắc Xuất Thần Cứu Bảng Thành Tích`, score: 80, reason: 'Tập trung Điểm nhấn & Hook' },
      { text: `Tổng Hợp ${displayTitle} Mới Nhất | Cập Nhật Chi Tiết`, score: 75, reason: 'Nhấn mạnh Entity & Chủ đề' }
    ];

    const description = (platform === 'facebook') ? '' : (isFamilyTheme
      ? `Nội dung: Thông điệp lắng đọng về tình cảm gia đình, hình ảnh người Mẹ thân thương và góc nhỏ quê hương đong đầy ký ức tuổi thơ.\n\nHãy bấm Like, Chia sẻ và Đăng ký kênh để ủng hộ mình và theo dõi các video tiếp theo nhé!`
      : `Nội dung: Theo dõi toàn bộ nội dung chi tiết và những màn thể hiện ấn tượng nhất về ${displayTitle}.\n\nHãy bấm Like, Chia sẻ và Đăng ký kênh để ủng hộ mình và không bỏ lỡ những video tiếp theo nhé!`);

    const hashtags = isFamilyTheme ? [
      { text: 'NoiNhoMangTenMe', score: 96 },
      { text: 'TinhCamGiaDinh', score: 92 },
      { text: 'MeYeu', score: 88 },
      { text: 'GiaDinh', score: 84 },
      { text: 'NhaLaNoiDeVe', score: 80 },
      { text: 'AmNhacGiaDinh', score: 76 }
    ] : [
      { text: displayTitle.replace(/\s+/g,''), score: 95 },
      { text: displayTitle.replace(/\s+/g,'') + '2024', score: 90 },
      { text: 'Reels', score: 88 },
      { text: 'Trending', score: 85 }
    ];

    const tags = isFamilyTheme ? [
      { text: 'noi nho mang ten me', score: 95 },
      { text: 'tinh cam gia dinh', score: 90 },
      { text: 'bai hat ve me', score: 85 },
      { text: 'ky uc tuoi tho', score: 80 },
      { text: 'nha la noi de ve', score: 75 }
    ] : [
      { text: displayTitle.toLowerCase(), score: 95 },
      { text: 'reels video', score: 90 }
    ];

    const video_summary = isFamilyTheme ? {
      category: 'Giải Trí / Trend / Tình Cảm Gia Đình',
      summary: 'Video mang thông điệp lắng đọng về tình cảm gia đình, hình ảnh người mẹ hiền thân thương và góc nhỏ quê hương đong đầy ký ức tuổi thơ.',
      core_focus: 'Tình cảm gia đình ấm áp, lòng biết ơn người mẹ và tình yêu quê nhà sâu sắc.'
    } : {
      category: isGameOrHighlight ? 'Highlight / Gameplay / Esports' : 'Giải Trí / Trend / Vlog',
      summary: `Nội dung video xoay quanh chủ đề ${displayTitle} với nhiều tình tiết thu hút và giá trị trải nghiệm cho người xem.`,
      core_focus: `Góc nhìn độc đáo và trải nghiệm cảm xúc xung quanh nội dung ${displayTitle}.`
    };

    return {
      primary_keyword: isFamilyTheme ? 'nơi nhỏ mang tên mẹ' : displayTitle.toLowerCase(),
      search_intent: isFamilyTheme ? 'ENTERTAINMENT' : (isGameOrHighlight ? 'HIGHLIGHT' : 'ENTERTAINMENT'),
      titles,
      description,
      hashtags,
      tags,
      keywords: isFamilyTheme ? ['nơi nhỏ mang tên mẹ', 'tình cảm gia đình', 'mẹ'] : [displayTitle.toLowerCase()],
      video_summary
    };
  }

  return { analyze };
})();
