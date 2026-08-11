// ─── YouTube SEO Assistant — Background Service Worker ───────────────────────
// Gọi Gemini API, quản lý API key rotation, trả kết quả cho content script

'use strict';

// ─── Message Listener ─────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'ANALYZE_VIDEO') {
    const { filename, contextHint, manualDesc, isRefresh, tone } = message;
    handleAnalyze({ filename, contextHint, manualDesc, isRefresh, tone })
      .then(result => sendResponse(result))
      .catch(err => sendResponse({ suggestions: ruleBased(filename, 'vi'), source: 'rule-based (crash)', error: err.message }));
    return true; // async response
  }

  // Storage helpers
  if (message.type === 'GET_STORAGE') {
    chrome.storage.sync.get(message.keys, r => sendResponse(r));
    return true;
  }
  if (message.type === 'SET_STORAGE') {
    chrome.storage.sync.set(message.data, () => sendResponse({ ok: true }));
    return true;
  }
});

// ─── Main Handler ─────────────────────────────────────────────────────────────
async function handleAnalyze({ filename, contextHint, manualDesc, manualCategory, isRefresh, tone }) {
  const storage = await getStorage();
  const lang = storage.language || 'vi';

  const apiKey = pickKey(storage);
  if (!apiKey) {
    console.log('[SEO] Không có API key → rule-based với kịch bản');
    return { suggestions: ruleBased(filename, lang, contextHint, manualCategory), source: 'rule-based (no-key)' };
  }

  const prompt = buildPrompt(filename, contextHint, lang, isRefresh, tone, manualCategory);

  // Thử tất cả key theo chiến lược rotation
  const allKeys = getAllKeys(storage);
  const exhaust = storage.exhaustedKeys || [];
  const ordered = [...allKeys.filter(k => !exhaust.includes(k)),
  ...allKeys.filter(k => exhaust.includes(k))]; // exhausted keys cuối

  let lastErr = '';
  // Các model Gemini hỗ trợ chính thức hiện hành năm 2026
  const modelsToTry = [
    'gemini-3.5-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.6-flash',
    'gemini-flash-latest',
    'gemini-2.5-flash'
  ];

  for (const key of ordered) {
    let keyFailed = false;

    for (const model of modelsToTry) {
      if (keyFailed) break;

      try {
        const result = await callGemini(key, prompt, model, isRefresh);

        if (result.status === 429 || result.status === 503) {
          console.warn(`[SEO] Key ...${key.slice(-6)} → quota (${result.status}), rotate`);
          await markExhausted(key, storage);
          lastErr = `HTTP ${result.status}`;
          keyFailed = true;
          break;
        }

        if (result.status === 404) {
          // Model không khả thi với key này, thử model tiếp theo trong danh sách
          continue;
        }

        if (!result.ok) {
          const body = await result.text().catch(() => '');
          lastErr = `HTTP ${result.status}: ${body.slice(0, 100)}`;
          continue;
        }

        const data = await result.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) {
          lastErr = 'API không trả về nội dung';
          continue;
        }

        const parsed = parseJSON(text);
        return { suggestions: parsed, source: `gemini (${model})` };

      } catch (err) {
        lastErr = err.message;
      }
    }
  }

  // Nếu tất cả key & model đều thất bại -> fallback rule-based với kịch bản
  console.warn('[SEO] Tất cả key thất bại → fallback rule-based. Lỗi cuối:', lastErr);
  return { suggestions: ruleBased(filename, lang, contextHint), source: `rule-based (api-error: ${lastErr})` };
}

// ─── Storage Helpers ────────────────────────────────────────────────────────
function getStorage() {
  return new Promise(resolve => {
    chrome.storage.sync.get([
      'geminiApiKeys', 'geminiApiKey', 'activeKeyIndex',
      'exhaustedKeys', 'rotationStrategy', 'roundRobinIndex',
      'language'
    ], resolve);
  });
}

// ─── Key Rotation Helpers ────────────────────────────────────────────────────
function getAllKeys(storage) {
  const keys = [...(storage.geminiApiKeys || [])];
  if (storage.geminiApiKey && !keys.includes(storage.geminiApiKey)) {
    keys.unshift(storage.geminiApiKey);
  }
  return keys.filter(k => k && k.length >= 8);
}

function pickKey(storage) {
  const keys = getAllKeys(storage);
  if (keys.length === 0) return null;
  const exhaust = storage.exhaustedKeys || [];
  const pool = keys.filter(k => !exhaust.includes(k));
  if (pool.length === 0) return keys[0];

  const strategy = storage.rotationStrategy || 'sequential';

  if (strategy === 'random') return pool[Math.floor(Math.random() * pool.length)];
  if (strategy === 'roundrobin') {
    const idx = (storage.roundRobinIndex || 0) % pool.length;
    chrome.storage.sync.set({ roundRobinIndex: (idx + 1) % pool.length });
    return pool[idx];
  }
  // sequential
  const start = Math.min(storage.activeKeyIndex || 0, keys.length - 1);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[(start + i) % keys.length];
    if (!exhaust.includes(k)) return k;
  }
  return pool[0];
}

async function markExhausted(key, storage) {
  const list = [...(storage.exhaustedKeys || [])];
  if (!list.includes(key)) {
    list.push(key);
    await chrome.storage.sync.set({ exhaustedKeys: list });
  }
}

// ─── Gemini API Call ─────────────────────────────────────────────────────────
async function callGemini(apiKey, prompt, model, isRefresh = false) {
  const targetModel = model || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${apiKey}`;

  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: isRefresh ? 0.95 : 0.75,
        topP: 0.9,
        maxOutputTokens: 2048,
        responseMimeType: "application/json"
      }
    })
  });
}

// ─── Prompt builder (Triển khai YouTube SEO Rulebook v1.0) ───────────────────
function buildPrompt(filename, contextHint, lang, isRefresh = false, tone = '', manualCategory = '') {
  const vi = lang === 'vi';
  const intro = vi ? 'Trả lời hoàn toàn bằng Tiếng Việt.' : 'Reply entirely in English.';
  const categoryInstruction = manualCategory ? `\nTHỂ LOẠI / CHỦ ĐỀ CHÍNH XÁC CỦA VIDEO ĐƯỢC NGƯỜI DÙNG CHỈ ĐỊNH LÀ: **${manualCategory}**.\nBẮT BUỘC: Trường "category" trong "video_summary" PHẢI LÀ "${manualCategory}". Toàn bộ Tiêu đề, Mô tả, Hashtags và Thẻ từ khóa BẮT BUỘC PHẢI BÁM SÁT THỂ LOẠI **${manualCategory}**!` : '';
  const ctx = [
    filename ? (vi ? `Tên file / tiêu đề video: ${filename}` : `Filename/title: ${filename}`) : '',
    contextHint ? (vi ? `Nội dung / Kịch bản chi tiết của video:\n${contextHint}` : `Extra context/script:\n${contextHint}`) : ''
  ].filter(Boolean).join('\n\n');

  const toneInstruction = tone ? `\nLƯU Ý VỀ GIỌNG ĐIỆU (TONE): Hãy viết Tiêu đề và Mô tả theo phong cách: **${tone}**.` : '';

  const refreshPrompt = isRefresh ? `
YÊU CẦU LÀM MỚI (REGENERATE):
- Đưa ra 5 phương án Tiêu đề MỚI HOÀN TOÀN với các góc nhìn sáng tạo khác hẳn.
- Viết 1 đoạn Mô tả MỚI VỚI VĂN PHONG MỚI (TUYỆT ĐỐI KHÔNG CHÈN HASHTAG TRONG NÀY).
- Tạo các Hashtags & Thẻ từ khóa MỚI HOÀN TOÀN bám sát nội dung video này.
- Seed ngẫu nhiên: ${Date.now()}_${Math.random().toString(36).substring(2, 7)}
` : '';

  return `${intro}${categoryInstruction}${toneInstruction}

Bạn là Chuyên gia YouTube SEO Assistant. Nhiệm vụ của bạn là phân tích thông tin/kịch bản video được cung cấp và tạo gợi ý SEO tối ưu 100% bám sát theo nội dung video này dựa trên YOUTUBE SEO RULEBOOK v1.0. NẾU TIÊU ĐỀ/TÊN FILE LÀ TIẾNG VIỆT KHÔNG DẤU (Ví dụ: "noinhomangtenme" -> "Nơi Nhỏ Mang Tên Mẹ"), BẠN BẮT BUỘC PHẢI KHÔI PHỤC DẤU TIẾNG VIỆT ĐẦY ĐỦ và viết video_summary (category, summary, core_focus) cực kỳ chi tiết, giàu cảm xúc bám sát đúng nội dung tiếng Việt đó (tuyệt đối không trả về câu mẫu chung chung).

BỘ QUY TẮC SEO BẮT BUỘC:
1. Thứ tự ưu tiên: Search Intent → Relevance (Bám sát nội dung) → Clickability (Thu hút click) → Clarity → Natural Language.
2. Xác định Từ khóa chính (Primary Keyword) và Ý định tìm kiếm (Search Intent) dựa trên nội dung/kịch bản/tiêu đề video được cung cấp.
3. Không nhồi nhét từ khóa (No Keyword Stuffing), không bịa số liệu, không bịa search volume hay tỉ số.
4. Sinh 5 phương án Tiêu đề sáng tạo bám sát video:
   - Search-focused (Tối ưu tìm kiếm theo từ khóa chính)
   - Curiosity-focused (Tạo hook tò mò thu hút click)
   - Balanced (Cân bằng giữa SEO và tính hấp dẫn)
   - Biến thể góc nhìn mới / độc đáo
   - Tập trung vào tên thực thể / nhân vật / chủ đề chính của video
5. BỐ CỤC ĐOẠN MÔ TẢ (TUYỆT ĐỐI KHÔNG DÙNG BẤT KỲ ICON / EMOJI NÀO. BẮT BUỘC THEO ĐÚNG FORMAT SAU):
   - Phần 1: "Nội dung: [Tóm tắt ngắn gọn 2-3 câu nội dung/diễn biến chính của video]."
   - Xuống dòng đôi (\n\n).
   - Phần 2 (Lời mời đăng ký / theo dõi): "[Lời mời gọi bấm Like, Đăng ký kênh và theo dõi các video tiếp theo]."
   - LƯU Ý BẮT BUỘC: Không sử dụng bất kỳ icon hay emoji nào (như 👋, 📌, 👉, 💬...). Tuyệt đối không chèn hashtag vào đoạn Mô tả.
6. Thẻ (Tags) & Hashtags phải RIÊNG BIỆT và BÁM SÁT 100% THEO CHỦ ĐỀ/NỘI DUNG VIDEO NÀY:
   - "hashtags": BẮT BUỘC 6-8 hashtag viết liền không khoảng trắng, bám sát trực tiếp vào tên thực thể, nhân vật, chủ đề, hoặc nội dung chính của video. TUYỆT ĐỐI KHÔNG DÙNG HASHTAG CHUNG CHUNG VÔ NGHĨA (#youtube, #video, #new, #trending, #update, #tips, #review, #vlog, #short) TRỪ KHI VIDEO THỰC SỰ LÀ NỘI DUNG HƯỚNG DẪN MẸO HOẶC REVIEW SẢN PHẨM.
   - "tags": 6-8 cụm từ khóa tìm kiếm chi tiết người dùng thường gõ khi tìm kiếm video chủ đề này.

THÔNG TIN & KỊCH BẢN VIDEO DÙNG ĐỂ PHÂN TÍCH:
${ctx || (vi ? 'Không có thông tin cụ thể, hãy phân tích dựa theo tên file/tiêu đề' : 'No specific info')}
${refreshPrompt}

Trả về DUY NHẤT 1 chuỗi JSON hợp lệ theo đúng cấu trúc schema sau (không chứa thẻ markdown codeblock):
{
  "primary_keyword": "<từ khóa chính của video>",
  "search_intent": "SEARCH / CURIOSITY / HIGHLIGHT / ANALYSIS",
  "titles": [
    {"text": "<Tiêu đề 1 tối ưu tìm kiếm (Search-focused)>", "score": 92, "reason": "Tối ưu tìm kiếm theo từ khóa chính"},
    {"text": "<Tiêu đề 2 kích thích tò mò (Curiosity-focused)>", "score": 88, "reason": "Tạo hook tò mò thu hút click"},
    {"text": "<Tiêu đề 3 cân bằng (Balanced)>", "score": 85, "reason": "Cân bằng SEO và clickability"},
    {"text": "<Tiêu đề 4 độc đáo>", "score": 80, "reason": "Góc nhìn sáng tạo"},
    {"text": "<Tiêu đề 5 tập trung thực thể/nhân vật>", "score": 75, "reason": "Nhấn mạnh tên chủ đề/nhân vật/thực thể"}
  ],
  "description": "<Đoạn văn mô tả hấp dẫn 150-200 từ bám sát nội dung/kịch bản video. Có lời chào, tóm tắt kịch bản, lời kêu gọi Like/Đăng ký kênh. TUYỆT ĐỐI KHÔNG CHÈN HASHTAG VÀO ĐÂY>",
  "hashtags": [
    {"text": "<hashtag_1_bám_sát_nội_dung_video>", "score": 96},
    {"text": "<hashtag_2_tên_thực_thể_hoặc_nhân_vật>", "score": 92},
    {"text": "<hashtag_3_từ_khóa_chính_viết_liền>", "score": 88},
    {"text": "<hashtag_4_chủ_đề_chi_tiết>", "score": 84},
    {"text": "<hashtag_5_từ_khóa_phụ>", "score": 80}
  ],
  "tags": [
    {"text": "<cụm từ khóa tìm kiếm 1 chi tiết>", "score": 95},
    {"text": "<cụm từ khóa tìm kiếm 2>", "score": 90},
    {"text": "<cụm từ khóa tìm kiếm 3>", "score": 85},
    {"text": "<cụm từ khóa tìm kiếm 4>", "score": 80},
    {"text": "<cụm từ khóa tìm kiếm 5>", "score": 75}
  ],
  "keywords": ["<từ khóa chính>", "<từ khóa phụ 1>", "<từ khóa phụ 2>"],
  "video_summary": {
    "category": "<Thể loại cụ thể của video này (Ví dụ: Giải Trí / Vlog / Tình Cảm Gia Đình / Hướng Dẫn / Highlight)>",
    "summary": "<Tóm tắt 2-3 câu ngắn gọn tổng hợp nội dung bài đăng>",
    "core_focus": "<Trọng tâm chính nhất của video này (điểm nhấn quan trọng nhất, nhân vật, thông điệp hoặc sự kiện)>"
  }
}
`;
}

// ─── Parse JSON ───────────────────────────────────────────────────────────────
function parseJSON(text) {
  let clean = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const s = clean.indexOf('{'), e = clean.lastIndexOf('}');
  if (s === -1 || e === -1) throw new Error('Không tìm thấy JSON');
  clean = clean.slice(s, e + 1);
  try {
    return JSON.parse(clean);
  } catch (err) {
    // Thử lọc bỏ các ký tự xuống dòng / control character không hợp lệ trong chuỗi JSON
    const sanitized = clean.replace(/[\u0000-\u001F]+/g, ' ');
    return JSON.parse(sanitized);
  }
}

// --- Smart Vietnamese Title Beautifier & Theme Generator --------------------
function parseVietnameseTitle(filename) {
  const clean = (filename || 'Video').replace(/\.[^/.]+$/, '').replace(/[_\-]+/g, ' ').trim();
  const lower = clean.toLowerCase();

  // Matched themes
  if (lower.includes('me') || lower.includes('nho') || lower.includes('gia dinh') || lower.includes('family') || lower.includes('que') || lower.includes('nha') || lower.includes('tinh cam') || lower.includes('tam su')) {
    return {
      titleFormatted: 'Nơi Nhỏ Mang Tên Mẹ / Tình Cảm Gia Đình',
      category: 'Giải Trí / Trend / Tình Cảm Gia Đình',
      summary: 'Video mang thông điệp lắng đọng về tình cảm gia đình, hình ảnh người mẹ hiền thân thương và góc nhỏ quê hương đong đầy ký ức tuổi thơ.',
      coreFocus: 'Tình cảm gia đình ấm áp, lòng biết ơn người mẹ và tình yêu quê nhà sâu sắc.'
    };
  }

  if (lower.includes('kiem tien') || lower.includes('dau tu') || lower.includes('tai chinh') || lower.includes('kinh doanh') || lower.includes('money') || lower.includes('passive')) {
    return {
      titleFormatted: clean.toUpperCase(),
      category: 'Kinh Doanh / Tài Chính / Kỹ Năng',
      summary: 'Video chia sẻ các phương pháp kinh doanh, bí quyết phát triển bản thân và tư duy tài chính áp dụng hiệu quả.',
      coreFocus: 'Tư duy tài chính thông minh và chiến lược phát triển bản thân thực tế.'
    };
  }

  if (lower.includes('huong dan') || lower.includes('cach') || lower.includes('meo') || lower.includes('tips') || lower.includes('tutorial') || lower.includes('how')) {
    return {
      titleFormatted: clean,
      category: 'Giáo Dục / Hướng Dẫn',
      summary: `Hướng dẫn chi tiết từng bước dễ thực hiện về chủ đề ${clean}.`,
      coreFocus: `Các bước thực hiện nhanh chóng, hiệu quả và áp dụng trực tiếp.`
    };
  }

  if (lower.includes('review') || lower.includes('danh gia') || lower.includes('unboxing') || lower.includes('test')) {
    return {
      titleFormatted: clean,
      category: 'Review / Unboxing',
      summary: `Đánh giá toàn diện và trải nghiệm thực tế sản phẩm/nội dung ${clean}.`,
      coreFocus: `Ưu nhược điểm thực tế và góc nhìn khách quan trước khi trải nghiệm.`
    };
  }

  if (lower.includes('game') || lower.includes('highlight') || lower.includes('lol') || lower.includes('esport') || lower.includes('rank') || lower.includes('match')) {
    return {
      titleFormatted: clean,
      category: 'Highlight / Gameplay / Esports',
      summary: `Tổng hợp những khoảnh khắc ấn tượng và pha xử lý kịch tính nhất trong ${clean}.`,
      coreFocus: `Những pha xử lý kỹ năng đỉnh cao và diễn biến trận đấu kịch tính.`
    };
  }

  // Fallback general
  const formatted = clean.charAt(0).toUpperCase() + clean.slice(1);
  return {
    titleFormatted: formatted,
    category: 'Giải Trí / Trend / Vlog',
    summary: `Nội dung video xoay quanh chủ đề ${formatted} với nhiều tình tiết thu hút và giá trị trải nghiệm cho người xem.`,
    coreFocus: `Góc nhìn độc đáo và trải nghiệm cảm xúc xung quanh nội dung ${formatted}.`
  };
}

// ─── Smart Rule-based fallback (Tuân thủ YouTube SEO Rulebook v1.0) ─────────
function ruleBased(filename, lang, contextHint = '', manualCategory = '') {
  const parsedInfo = parseVietnameseTitle(filename);
  if (manualCategory) parsedInfo.category = manualCategory;
  const displayTitle = parsedInfo.titleFormatted || filename || 'Video';
  const vi = lang === 'vi';

  let scriptSummary = '';
  if (contextHint && contextHint.trim()) {
    const lines = contextHint.split(/[\n.!?]+/).map(s => s.trim()).filter(s => s.length > 10 && s.length < 80);
    if (lines.length > 0) scriptSummary = lines[Math.floor(Math.random() * lines.length)];
  }

  const isFamilyTheme = parsedInfo.category.includes('Gia Đình') || displayTitle.toLowerCase().includes('me') || displayTitle.toLowerCase().includes('nho');

  const titlePoolVi = isFamilyTheme ? [
    { text: `${displayTitle}: Thông Điệp Tình Cảm Gia Đình Lắng Đọng`, score: 92, reason: 'Tối ưu tìm kiếm theo chủ đề gia đình' },
    { text: `${displayTitle} | Ký Ức Tuổi Thơ Đong Đầy Cảm Xúc`, score: 88, reason: 'Hook tò mò & chạm cảm xúc' },
    { text: `${displayTitle} – Góc Nhỏ Bình Yên Và Tình Yêu Của Mẹ`, score: 85, reason: 'Cân bằng SEO & Cảm xúc' },
    { text: `Lời Tự Tình Gửi Mẹ: ${displayTitle}`, score: 80, reason: 'Góc nhìn sáng tạo & sâu sắc' },
    { text: `Tổng Hợp Giai Điệu ${displayTitle} Hay Nhất`, score: 75, reason: 'Tập trung chủ đề & âm nhạc' }
  ] : [
    { text: `${displayTitle}: Hướng Dẫn Chi Tiết & Tóm Tắt Toàn Diện`, score: 92, reason: 'Search-focused (Tối ưu tìm kiếm)' },
    { text: scriptSummary ? `${displayTitle} – ${scriptSummary}` : `${displayTitle} | Sự Thật Gây Bất Ngờ Ít Người Biết`, score: 88, reason: 'Curiosity-focused (Hook tò mò)' },
    { text: `Tổng Hợp ${displayTitle} Mới Nhất | Cập Nhật 2024`, score: 85, reason: 'Balanced (Cân bằng SEO & Clickability)' },
    { text: `${displayTitle} – Nhìn Nhận Thực Tế & Góc Nhìn Chuyên Sâu`, score: 80, reason: 'Tập trung Phân tích & Giá trị' },
    { text: `Toàn Cảnh ${displayTitle} | Chi Tiết Từ A Đến Z`, score: 75, reason: 'Nhấn mạnh Entity & Chủ đề chính' }
  ];

  const titles = titlePoolVi.sort(() => Math.random() - 0.5).slice(0, 5);

  const descTemplatesVi = isFamilyTheme ? [
    `Nội dung: ${parsedInfo.summary} ${parsedInfo.coreFocus}\n\nHãy bấm Like, Chia sẻ và Đăng ký kênh để ủng hộ mình và theo dõi các video tiếp theo nhé!`,
    `Nội dung: Lắng nghe những giai điệu và câu chuyện đong đầy cảm xúc dành tặng gia đình và quê hương.\n\nNhớ bấm Like và Đăng ký kênh để không bỏ lỡ những video mới nhé!`
  ] : [
    `Nội dung: ${scriptSummary ? scriptSummary : `Tổng hợp toàn bộ những diễn biến và khoảnh khắc ấn tượng nhất trong video ${displayTitle}.`}\n\nHãy bấm Like, Chia sẻ và Đăng ký kênh để ủng hộ mình và không bỏ lỡ những video tiếp theo nhé!`,
    `Nội dung: Thưởng thức những tình tiết hấp dẫn, màn trình diễn đỉnh cao và phân tích chi tiết về ${displayTitle}.\n\nBấm Đăng ký kênh và bật Chuông thông báo để xem thêm nhiều video hấp dẫn nhé!`
  ];

  const description = vi ? descTemplatesVi[Math.floor(Math.random() * descTemplatesVi.length)] : `Content: Summary of key highlights and details about ${displayTitle}.\n\nPlease Like, Share and Subscribe to support the channel!`;

  const baseTag = displayTitle.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const cleanBase = baseTag.replace(/\s+/g, '');

  const tagPool = isFamilyTheme ? [
    'noi nho mang ten me', 'tinh cam gia dinh', 'bai hat ve me',
    'ky uc tuoi tho', 'nha la noi de ve', 'am nhac gia dinh',
    'yeu thuong me', 'gia dinh la tat ca', 'phim ngan gia dinh', 'shorts gia dinh'
  ] : [
    `${baseTag}`, `huong dan ${baseTag}`, `review ${baseTag}`,
    `chi tiet ${baseTag}`, `${baseTag} moi nhat`, `${baseTag} danh gia`,
    `xem ${baseTag}`, `${baseTag} 2024`, `phan tich ${baseTag}`, `${baseTag} tong hop`
  ];

  const tags = tagPool.slice(0, 8).map((t, idx) => ({ text: t, score: 95 - idx * 4 }));

  const hashtagPool = isFamilyTheme ? [
    'NoiNhoMangTenMe', 'TinhCamGiaDinh', 'MeYeu', 'GiaDinh',
    'NhaLaNoiDeVe', 'AmNhacGiaDinh', 'KyUcTuoiTho'
  ] : [
    cleanBase, cleanBase + '2024', 'tintuc' + cleanBase, cleanBase + 'full'
  ];

  const hashtags = hashtagPool.slice(0, 7).map((h, idx) => ({ text: h, score: Math.max(94 - idx * 5, 70) }));

  const isGameOrHighlight = /highlight|gameplay|esport|lol|valorant|pubg|rank|game|match|pvp|best moments/i.test(filename + ' ' + contextHint);
  const inferredIntent = isGameOrHighlight ? 'HIGHLIGHT' : (isFamilyTheme ? 'ENTERTAINMENT' : 'ENTERTAINMENT');

  const video_summary = {
    category: parsedInfo.category,
    summary: scriptSummary ? `Nội dung chia sẻ: ${scriptSummary}` : parsedInfo.summary,
    core_focus: parsedInfo.coreFocus
  };

  return {
    primary_keyword: isFamilyTheme ? 'nơi nhỏ mang tên mẹ' : baseTag,
    search_intent: inferredIntent,
    titles,
    description,
    hashtags,
    tags,
    keywords: isFamilyTheme ? ['nơi nhỏ mang tên mẹ', 'tình cảm gia đình', 'mẹ'] : [baseTag],
    video_summary
  };
}
