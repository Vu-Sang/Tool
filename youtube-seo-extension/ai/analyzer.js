// ─── AI Analyzer — Giao tiếp với Background Service Worker ───────────────────
// Nhận phân tích từ Gemini AI (qua service_worker) hoặc fallback rule-based

const AIAnalyzer = (() => {
  'use strict';

  // ─── Main analyze function ─────────────────────────────────────────────────
  async function analyze({ filename, contextHint, manualDesc, isRefresh, tone } = {}) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(
          { type: 'ANALYZE_VIDEO', filename, contextHint, manualDesc, isRefresh, tone },
          (response) => {
            if (chrome.runtime.lastError) {
              console.warn('[Analyzer] sendMessage error:', chrome.runtime.lastError.message);
              // Fallback rule-based nếu không kết nối được service worker
              const lang = document.documentElement.lang?.startsWith('vi') ? 'vi' : 'vi';
              resolve({ ok: true, data: ruleBased(filename, lang), source: 'rule-based (offline)' });
              return;
            }

            if (!response) {
              console.warn('[Analyzer] No response from service worker, falling back to rule-based');
              const lang = 'vi';
              resolve({ ok: true, data: ruleBased(filename, lang), source: 'rule-based (no-response)' });
              return;
            }

            // Service worker trả về { suggestions, source } hoặc { error }
            if (response.error) {
              console.warn('[Analyzer] Service worker error:', response.error);
              const lang = 'vi';
              resolve({ ok: true, data: response.suggestions || ruleBased(filename, lang), source: 'rule-based (sw-error)', error: response.error });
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

  // ─── Rule-based fallback (Tuân thủ Rulebook v1.0) ─────────────────────────
  function ruleBased(filename, lang) {
    const name = (filename || 'Video').replace(/\.[^/.]+$/, '').replace(/[_\-]+/g, ' ').trim() || 'Video';
    const vi = (lang === 'vi');

    const descTemplates = vi ? [
      `Chào mừng bạn đến với video ${name}!\n\nTrong video này, chúng ta sẽ cùng theo dõi những diễn biến kịch tính và khoảnh khắc ấn tượng nhất của ${name}.\n\n▶ Hãy bấm Like, Chia sẻ và Đăng ký kênh để cập nhật những video mới nhất!\n💬 Hãy để lại cảm nghĩ của bạn phía bên dưới bình luận nhé!`,
      `Điểm nhấn kịch tính trong video ${name} mới nhất!\n\nToàn bộ diễn biến trận đấu và màn thể hiện được tái hiện chi tiết với những pha xử lý xuất thần.\n\n▶ Đừng quên Like video, Chia sẻ và Subscribe ủng hộ kênh!\n🔔 Đăng ký kênh để đón xem những video mới sớm nhất.`,
      `Trải nghiệm khoảnh khắc tuyệt vời cùng ${name}!\n\nNội dung video mang đến góc nhìn chân thực, cảm xúc và những pha xử lý không thể rời mắt.\n\n👍 Nếu thấy hay hãy bấm Like và Đăng ký kênh ngay hôm nay!`
    ] : [
      `Welcome to ${name}!\n\nWatch the best moments and action-packed highlights of ${name}.\n\n▶ Like, Share and Subscribe for more updates!\n💬 Leave your comments below!`,
      `Highlight breakdown of ${name}!\n\nDon't miss the most intense action and key moments from this video.\n\n🔔 Subscribe and hit the bell icon to get notified!`
    ];

    const description = descTemplates[Math.floor(Math.random() * descTemplates.length)];
    const baseTag = name.toLowerCase();
    const cleanBase = baseTag.replace(/\s+/g, '');

    const tagList = [
      baseTag,
      `${baseTag} highlights`,
      `highlight ${baseTag}`,
      `${baseTag} moi nhat`,
      `${baseTag} tran dau`
    ];

    const dynamicHashtags = new Set();
    if (cleanBase) dynamicHashtags.add(cleanBase);
    const words = baseTag.split(/\s+/).filter(w => w.length > 2 && !['video', 'mp4', 'mov', 'avi', 'mkv', 'file'].includes(w));
    words.forEach(w => dynamicHashtags.add(w.replace(/[^\w\u00C0-\u024F\u1E00-\u1EFF]/g, '')));
    if (cleanBase) {
      dynamicHashtags.add(cleanBase + '2024');
      dynamicHashtags.add('highlight' + cleanBase);
      dynamicHashtags.add(cleanBase + 'gameplay');
    }
    tagList.forEach(t => {
      const h = t.replace(/[^\w\u00C0-\u024F\u1E00-\u1EFF]/g, '');
      if (h && h.length >= 3) dynamicHashtags.add(h);
    });

    const hashtags = Array.from(dynamicHashtags).filter(Boolean).slice(0, 6).map((h, idx) => ({
      text: h,
      score: Math.max(94 - idx * 5, 70)
    }));

    return {
      primary_keyword: baseTag,
      search_intent: 'HIGHLIGHT',
      titles: [
        { text: vi ? `${name}: Màn Trình Diễn Đỉnh Cao & Diễn Biến Kịch Tính` : `${name}: Top Highlights & Action`, score: 92, reason: vi ? 'Search-focused (Tối ưu tìm kiếm)' : 'Search-focused' },
        { text: vi ? `${name} | Màn Thể Hiện Gây Bất Ngờ Khiến Fan Ngỡ Ngàng` : `${name} | Unexpected Play`, score: 88, reason: vi ? 'Curiosity-focused (Hook tò mò)' : 'Curiosity-focused' },
        { text: vi ? `Highlights ${name} | Trận Đấu Một Chiều Đầy Ấn Tượng`   : `Highlights ${name} | Best Plays`, score: 85, reason: vi ? 'Balanced (Cân bằng SEO & Clickability)' : 'Balanced SEO' },
        { text: vi ? `${name} – Khoảnh Khắc Xuất Thần Cứu Bảng Thành Tích`    : `${name} – Epic Clutch Moments`, score: 80, reason: vi ? 'Tập trung Điểm nhấn & Hook' : 'Highlight Hook' },
        { text: vi ? `Tổng Hợp ${name} Mới Nhất | Cập Nhật Chi Tiết`          : `Full Coverage: ${name} Highlights`, score: 75, reason: vi ? 'Nhấn mạnh Entity & Chủ đề' : 'Entity focus' }
      ],
      description,
      hashtags,
      tags: tagList.map((t, i) => ({ text: t, score: 95 - i * 5 })),
      keywords: [baseTag]
    };
  }

  return { analyze };
})();
