// ─── Social Video SEO Assistant — Background Service Worker ───────────────────
// Hỗ trợ cả YouTube Studio & Facebook Reels, quản lý API key rotation

'use strict';

// ─── Message Listener ─────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'ANALYZE_VIDEO') {
    const { filename, contextHint, manualDesc, manualCategory, isRefresh, tone, platform = 'youtube' } = message;
    handleAnalyze({ filename, contextHint, manualDesc, manualCategory, isRefresh, tone, platform })
      .then(result => sendResponse(result))
      .catch(err => {
        const fallbackFn = platform === 'facebook' ? ruleBasedFacebook : ruleBased;
        sendResponse({
          suggestions: fallbackFn(filename, 'vi', contextHint, manualCategory),
          source: 'rule-based (crash)',
          error: err.message
        });
      });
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
async function handleAnalyze({ filename, contextHint, manualDesc, manualCategory, isRefresh, tone, platform = 'youtube' }) {
  const storage = await getStorage();
  const lang = storage.language || 'vi';

  const apiKey = pickKey(storage);
  if (!apiKey) {
    console.log(`[SEO ${platform}] Không có API key → rule-based`);
    const fallbackFn = platform === 'facebook' ? ruleBasedFacebook : ruleBased;
    return {
      suggestions: fallbackFn(filename, lang, contextHint, manualCategory),
      source: 'rule-based (no-key)'
    };
  }

  const prompt = platform === 'facebook'
    ? buildPromptFacebook(filename, contextHint, lang, isRefresh, tone, manualCategory)
    : buildPrompt(filename, contextHint, lang, isRefresh, tone, manualCategory);

  // Thử tất cả key theo chiến lược rotation
  const allKeys = getAllKeys(storage);
  const exhaust = storage.exhaustedKeys || [];
  const ordered = [
    ...allKeys.filter(k => !exhaust.includes(k)),
    ...allKeys.filter(k => exhaust.includes(k))
  ];

  let lastErr = '';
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

  // Nếu tất cả key & model đều thất bại -> fallback rule-based
  console.warn(`[SEO ${platform}] Tất cả key thất bại → fallback rule-based. Lỗi cuối:`, lastErr);
  const fallbackFn = platform === 'facebook' ? ruleBasedFacebook : ruleBased;
  return {
    suggestions: fallbackFn(filename, lang, contextHint, manualCategory),
    source: `rule-based (api-error: ${lastErr})`
  };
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

// ─── Prompt builder cho Facebook Reels (Facebook Content Rulebook v1.1) ──────
function buildPromptFacebook(filename, contextHint, lang, isRefresh = false, tone = '', manualCategory = '') {
  const vi = lang === 'vi';
  const intro = vi ? 'Trả lời hoàn toàn bằng Tiếng Việt.' : 'Reply entirely in English.';
  const categoryInstruction = manualCategory
    ? `\nTHỂ LOẠI / CHỦ ĐỀ CHÍNH XÁC CỦA VIDEO LÀ: **${manualCategory}**.\nBẮT BUỘC: Toàn bộ Caption/Hashtags BẮT BUỘC PHẢI BÁM SÁT THỂ LOẠI **${manualCategory}**!`
    : '';
  const ctx = [
    filename ? (vi ? `Tên file / tiêu đề video: ${filename}` : `Filename/title: ${filename}`) : '',
    contextHint ? (vi ? `Nội dung / Kịch bản chi tiết:\n${contextHint}` : `Script/context:\n${contextHint}`) : ''
  ].filter(Boolean).join('\n\n');

  const toneInstruction = tone ? `\nGIỌNG ĐIỆU (TONE): Viết Caption theo phong cách: **${tone}**.` : '';

  const refreshPrompt = isRefresh ? `
YÊU CẦU LÀM MỚI (REGENERATE):
- Tạo 5 Caption MỚI HOÀN TOÀN với hook khác nhau, không lặp ý cũ.
- Tạo bộ Hashtag MỚI — thay đổi mix Broad/Niche/Entity.
- Seed ngẫu nhiên: ${Date.now()}_${Math.random().toString(36).substring(2, 7)}
` : '';

  return `${intro}${categoryInstruction}${toneInstruction}

Bạn là Chuyên gia Facebook Reels Content Creator và Distribution Strategist.
Nhiệm vụ: Tạo Caption Hook mạnh, Hashtag mix chuẩn cho Facebook Reels dựa trên FACEBOOK CONTENT RULEBOOK v1.1.

⚠️ FACEBOOK KHÁC HOÀN TOÀN YOUTUBE — KHÔNG áp dụng tư duy SEO YouTube:
- Caption KHÔNG phải mô tả dài 150–300 từ để index keyword.
- KHÔNG có Search Intent, Keyword density, Chapters như YouTube.
- Phân phối dựa trên: Retention → Engagement tự nhiên → Share → Reach.
- Hook trong Caption mới là yếu tố quyết định người xem dừng lại.

BỘ QUY TẮC FACEBOOK CONTENT RULEBOOK v1.1:

1. CAPTION / HOOK RULES — Chuẩn hóa độ dài (QUAN TRỌNG NHẤT):
   - Hook PHẢI ≤ 80 ký tự (an toàn trên mọi thiết bị di động, không bị cắt "Xem thêm").
   - Toàn bộ Caption (Hook + CTA) ≤ 180–200 ký tự. TUYỆT ĐỐI KHÔNG vượt 200 ký tự.
   - 5 phong cách Hook hiệu quả:
     a) QUESTION: Câu hỏi tranh luận ("Pha này xử lý vậy đã chuẩn chưa anh em? 🤔")
     b) STATEMENT: Khẳng định bất ngờ ("T1 vừa làm điều chưa ai làm được 🔥")
     c) DRAMATIC: Kịch tính/Cảm xúc ("Khoảnh khắc cả đội không ai tin nổi.")
     d) DATA: Số liệu/Kết quả nổi bật ("3 giây. 1 pha xử lý. Đổi cục diện.")
     e) TREND: Viral phrase/Hài hước phù hợp ngôn ngữ đang viral.
   - Dùng 1–3 emoji phù hợp, đặt đầu hoặc cuối câu.

2. NATURAL ENGAGEMENT — CTA KHÔNG BỊ PHẠT (Cực kỳ quan trọng):
   ⛔ Facebook phát hiện và phạt nặng "Engagement Bait" từ 2018:
      - Tag Bait:     "Tag ngay đứa bạn..."     → BỊ PHẠT PHÂN PHỐI
      - Share Bait:   "Share cho mọi người!"   → BỊ PHẠT PHÂN PHỐI
      - React Bait:   "Like nếu đồng ý..."     → BỊ PHẠT PHÂN PHỐI
      - Comment Bait: "Bình luận YES nếu..."   → BỊ PHẠT PHÂN PHỐI
   ✅ Dùng CTA kích thích thảo luận TỰ NHIÊN — KHÔNG ép buộc:
      - "Pha này xử lý vậy đã chuẩn chưa anh em?" (câu hỏi tranh luận thực)
      - "Ai xem xong cũng phải xem lại lần 2 😄" (curiosity tự nhiên)
      - "Bạn dự đoán kết quả tiếp theo thế nào?" (engagement thực)
      - "Bình luận dưới xem anh em nghĩ sao 👇" (mời thảo luận, không ép)
   ⛔ KHÔNG ĐƯỢC dùng "Subscribe", "Đăng ký kênh" (ngôn ngữ YouTube).

3. ENTITY RULES: Nhận diện và đưa vào caption/hashtag tự nhiên:
   tên đội tuyển, tuyển thủ, giải đấu, game, ca sĩ, nhân vật, sự kiện.

4. HASHTAG MIX STRATEGY (3 loại bắt buộc):
   - Broad/Viral (2–3 cái): #Reels #Trending #ViralVideo → Reach đại trà
   - Niche/Topic (2–3 cái): #Esports #LMHT #Gaming → Đúng cộng đồng
   - Entity/Specific (1–2 cái): #T1 #Faker #LCK → Nhắm đúng fan
   - Tổng: 3–8 hashtag. Đặt SAU caption (xuống dòng). Không trộn vào câu.
   - TRÁNH: hashtag không liên quan, hashtag trắng.

5. AUDIO SUGGESTION (Mới v1.1):
   Gợi ý thể loại nhạc/audio nền phù hợp với nội dung video (không bắt buộc dùng).
   Điền vào trường "audio_suggestion". Để trống "" nếu không liên quan.

6. FRESHNESS (Esports/News/Events): Đề cập sự kiện cụ thể. KHÔNG bịa số liệu.

7. ANTI-CLICKBAIT: Hook tò mò được phép — KHÔNG hứa hẹn điều video không có.
   Facebook giảm phân phối với nội dung misleading.

8. PRIORITY FIXES: 🔴 Critical | 🟠 Important | 🟡 Improvement | 🟢 Good

THÔNG TIN & KỊCH BẢN VIDEO:
${ctx || (vi ? 'Không có thông tin cụ thể, hãy phân tích dựa theo tên file/tiêu đề' : 'No specific info')}
${refreshPrompt}

Trả về DUY NHẤT 1 chuỗi JSON hợp lệ (không chứa thẻ markdown codeblock):
{
  "primary_keyword": "<chủ đề / thực thể chính của video>",
  "content_goal": "VIRAL / ENGAGEMENT / AWARENESS / ENTERTAINMENT / TRENDING",
  "entities": ["<entity 1>", "<entity 2>"],
  "audio_suggestion": "<gợi ý âm thanh/nhạc nền phù hợp, để trống nếu không có>",
  "titles": [
    {
      "text": "<Hook ≤ 80 ký tự — an toàn di động>",
      "full_caption": "<Hook + Natural CTA, tổng ≤ 200 ký tự>",
      "score": 95,
      "reason": "<lý do hook hiệu quả>",
      "hook_type": "QUESTION"
    },
    {
      "text": "<Hook ≤ 80 ký tự — khẳng định bất ngờ>",
      "full_caption": "<Hook + Natural CTA, tổng ≤ 200 ký tự>",
      "score": 92,
      "reason": "<lý do hook hiệu quả>",
      "hook_type": "STATEMENT"
    },
    {
      "text": "<Hook ≤ 80 ký tự — kịch tính>",
      "full_caption": "<Hook + Natural CTA, tổng ≤ 200 ký tự>",
      "score": 88,
      "reason": "<lý do hook hiệu quả>",
      "hook_type": "DRAMATIC"
    },
    {
      "text": "<Hook ≤ 80 ký tự — số liệu/kết quả>",
      "full_caption": "<Hook + Natural CTA, tổng ≤ 200 ký tự>",
      "score": 85,
      "reason": "<lý do hook hiệu quả>",
      "hook_type": "DATA"
    },
    {
      "text": "<Hook ≤ 80 ký tự — trend/hài hước>",
      "full_caption": "<Hook + Natural CTA, tổng ≤ 200 ký tự>",
      "score": 82,
      "reason": "<lý do hook hiệu quả>",
      "hook_type": "TREND"
    }
  ],
  "hashtags": [
    {"text": "<hashtag_broad_1>", "score": 90, "type": "broad"},
    {"text": "<hashtag_broad_2>", "score": 88, "type": "broad"},
    {"text": "<hashtag_niche_1>", "score": 95, "type": "niche"},
    {"text": "<hashtag_niche_2>", "score": 92, "type": "niche"},
    {"text": "<hashtag_entity_1>", "score": 96, "type": "entity"},
    {"text": "<hashtag_entity_2>", "score": 93, "type": "entity"}
  ],
  "tags": [
    {"text": "<từ khóa Facebook 1>", "score": 90},
    {"text": "<từ khóa Facebook 2>", "score": 85},
    {"text": "<từ khóa Facebook 3>", "score": 80}
  ],
  "keywords": ["<chủ đề chính>", "<entity chính>", "<từ khóa phụ>"],
  "warnings": ["<cảnh báo engagement bait hoặc clickbait nếu có, để trống nếu không>"],
  "priority_fixes": [
    {"level": "🔴", "label": "<Critical: hook > 80 ký tự / caption > 200 ký tự / engagement bait>"},
    {"level": "🟠", "label": "<Important: thiếu hashtag niche / entity / hook quá yếu>"},
    {"level": "🟡", "label": "<Improvement: thiếu emoji / CTA có thể tự nhiên hơn>"},
    {"level": "🟢", "label": "<Good: điểm tốt đang duy trì>"}
  ],
  "video_summary": {
    "category": "<Esports / Giải Trí / Âm Nhạc / Thể Thao / Vlog / News / Lifestyle>",
    "summary": "<Tóm tắt 1–2 câu nội dung thước phim>",
    "core_focus": "<Điểm nhấn thu hút nhất — cơ sở cho hook mạnh nhất>"
  }
}
`;
}

// ─── Prompt builder cho YouTube ─────────────────────────────────────────────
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
7. ENTITY RULES (Rulebook Mục 4): Nhận diện và sử dụng tự nhiên các thực thể quan trọng: tên đội tuyển, tuyển thủ, giải đấu, game, sự kiện, đối thủ, kết quả thi đấu. Entity phải xuất hiện tự nhiên trong title và mô tả, KHÔNG nhồi nhét.
8. FRESHNESS RULES (Rulebook Mục 14): Với nội dung News, Esports, Sports, Events, Tournament, Patch, Transfer — BẮT BUỘC ưu tiên Event + Kết quả/Tỷ số + Entity liên quan + Trạng thái hiện tại khi dữ liệu có sẵn. TUYỆT ĐỐI không bịa ngày, tỷ số, số liệu, tên giải đấu.
9. CLICKBAIT PENALTY (Rulebook Mục 13): Curiosity và Hook là TỐT — nhưng title/description KHÔNG ĐƯỢC hứa hẹn điều mà video không cung cấp. Nếu nội dung video không thực sự gây sốc/kinh hoàng/không thể tin, ĐỪNG dùng những từ đó. Penalty nội bộ: -10 đến -30 điểm.
10. PRIORITY FIXES (Rulebook Mục 20): Trong trường "priority_fixes", phân loại lỗi theo 4 mức: 🔴 Critical (phải sửa ngay), 🟠 Important (nên sửa), 🟡 Improvement (có thể cải thiện), 🟢 Good (đang tốt).

THÔNG TIN & KỊCH BẢN VIDEO DÙNG ĐỂ PHÂN TÍCH:
${ctx || (vi ? 'Không có thông tin cụ thể, hãy phân tích dựa theo tên file/tiêu đề' : 'No specific info')}
${refreshPrompt}

Trả về DUY NHẤT 1 chuỗi JSON hợp lệ theo đúng cấu trúc schema sau (không chứa thẻ markdown codeblock):
{
  "primary_keyword": "<từ khóa chính của video>",
  "search_intent": "SEARCH / CURIOSITY / HIGHLIGHT / ANALYSIS / NEWS / ENTERTAINMENT",
  "entities": ["<tên đội/tuyển thủ/giải đấu/nhân vật chính>", "<entity 2>"],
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
  "warnings": ["<cảnh báo clickbait hoặc dữ liệu bịa nếu có, để trống nếu không có vấn đề>"],
  "priority_fixes": [
    {"level": "🔴", "label": "<lỗi Critical cần sửa ngay nếu có>"},
    {"level": "🟠", "label": "<lỗi Important nên sửa nếu có>"},
    {"level": "🟡", "label": "<điểm Improvement có thể cải thiện nếu có>"},
    {"level": "🟢", "label": "<điểm tốt đang duy trì nếu có>"}
  ],
  "video_summary": {
    "category": "<Thể loại cụ thể của video này (Ví dụ: Giải Trí / Vlog / Tình Cảm Gia Đình / Hướng Dẫn / Highlight / Esports / News)>",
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
    const sanitized = clean.replace(/[\u0000-\u001F]+/g, ' ');
    return JSON.parse(sanitized);
  }
}

// ─── Smart Vietnamese Title Beautifier & Theme Generator ────────────────────
function parseVietnameseTitle(filename) {
  const clean = (filename || 'Video').replace(/\.[^/.]+$/, '').replace(/[_\-]+/g, ' ').trim();
  const lower = clean.toLowerCase();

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

  const formatted = clean.charAt(0).toUpperCase() + clean.slice(1);
  return {
    titleFormatted: formatted,
    category: 'Giải Trí / Trend / Vlog',
    summary: `Nội dung video xoay quanh chủ đề ${formatted} với nhiều tình tiết thu hút và giá trị trải nghiệm cho người xem.`,
    coreFocus: `Góc nhìn độc đáo và trải nghiệm cảm xúc xung quanh nội dung ${formatted}.`
  };
}

// ─── Rule-based Fallback cho Facebook Reels ──────────────────────────────────
function ruleBasedFacebook(filename, lang, contextHint = '', manualCategory = '') {
  const parsedInfo = parseVietnameseTitle(filename);
  if (manualCategory) parsedInfo.category = manualCategory;
  const displayTitle = parsedInfo.titleFormatted || filename || 'Thước Phim';
  const baseTag = displayTitle.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const cleanBase = baseTag.replace(/\s+/g, '');

  let scriptSummary = '';
  if (contextHint && contextHint.trim()) {
    const lines = contextHint.split(/[\n.!?]+/).map(s => s.trim()).filter(s => s.length > 5 && s.length < 80);
    if (lines.length > 0) scriptSummary = lines[Math.floor(Math.random() * lines.length)];
  }

  const isFamilyTheme = parsedInfo.category.includes('Gia Đình') || displayTitle.toLowerCase().includes('me') || displayTitle.toLowerCase().includes('nho');

  const titles = isFamilyTheme ? [
    { text: `${displayTitle} – Khoảnh khắc chạm đến trái tim ❤️`, score: 95, reason: 'Hook cảm xúc chạm lòng người xem' },
    { text: `Có những góc nhỏ bình yên mang tên Mẹ... Bạn còn nhớ không?`, score: 92, reason: 'Câu hỏi kích thích tương tác bình luận' },
    { text: `${displayTitle} | Lời tự tình đong đầy ký ức tuổi thơ`, score: 88, reason: 'Kịch tính & sâu lắng' },
    { text: `Xem clip này mà nhớ nhà, nhớ Mẹ da diết 🥺`, score: 85, reason: 'Tạo sự đồng cảm mạnh mẽ' },
    { text: `${displayTitle} – Thông điệp ý nghĩa gửi gắm yêu thương`, score: 80, reason: 'Ngắn gọn, trực diện' }
  ] : [
    { text: scriptSummary ? `${displayTitle}: ${scriptSummary} 🔥` : `${displayTitle} – Xem hết để không bỏ lỡ pha xử lý đỉnh cao! 🔥`, score: 95, reason: 'Hook tò mò giữ chân người xem' },
    { text: `Bạn đã bao giờ thấy điều này chưa? ${displayTitle} cực đỉnh!`, score: 90, reason: 'Câu hỏi khơi gợi tò mò' },
    { text: `${displayTitle} | Khoảnh khắc kịch tính đến nghẹt thở ⚡`, score: 88, reason: 'Nhấn mạnh điểm nhấn kịch tính' },
    { text: `Tổng hợp diễn biến đỉnh nhất về ${displayTitle} 🎬`, score: 85, reason: 'Thu hút người xem Reels' },
    { text: `${displayTitle} – Highlight không thể bỏ lỡ!`, score: 80, reason: 'Ngắn gọn, súc tích' }
  ];

  const hashtags = isFamilyTheme ? [
    { text: 'NoiNhoMangTenMe', score: 96 },
    { text: 'TinhCamGiaDinh', score: 92 },
    { text: 'MeYeu', score: 88 },
    { text: 'Reels', score: 92 },
    { text: 'Trending', score: 88 },
    { text: 'ViralReels', score: 84 },
    { text: 'GiaDinh', score: 80 }
  ] : [
    { text: cleanBase, score: 96 },
    { text: cleanBase + '2024', score: 90 },
    { text: 'Reels', score: 95 },
    { text: 'Trending', score: 90 },
    { text: 'ViralReels', score: 88 },
    { text: 'FacebookReels', score: 85 }
  ];

  const tags = isFamilyTheme ? [
    { text: 'noi nho mang ten me', score: 95 },
    { text: 'tinh cam gia dinh', score: 90 },
    { text: 'reels gia dinh', score: 85 },
    { text: 'bai hat ve me', score: 80 },
    { text: 'ky uc tuoi tho', score: 75 }
  ] : [
    { text: `${baseTag}`, score: 95 },
    { text: `${baseTag} reels`, score: 90 },
    { text: `highlight ${baseTag}`, score: 85 },
    { text: `${baseTag} moi nhat`, score: 80 },
    { text: `video ${baseTag}`, score: 75 }
  ];

  return {
    primary_keyword: isFamilyTheme ? 'nơi nhỏ mang tên mẹ' : baseTag,
    search_intent: 'VIRAL / ENTERTAINMENT',
    titles,
    description: '', // Facebook Reels không cần mô tả dài
    hashtags,
    tags,
    keywords: isFamilyTheme ? ['nơi nhỏ mang tên mẹ', 'tình cảm gia đình', 'mẹ'] : [baseTag],
    video_summary: {
      category: parsedInfo.category,
      summary: scriptSummary ? `Thước phim: ${scriptSummary}` : parsedInfo.summary,
      core_focus: parsedInfo.coreFocus
    }
  };
}

// ─── Rule-based Fallback cho YouTube ─────────────────────────────────────────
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
