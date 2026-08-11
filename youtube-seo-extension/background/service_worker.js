// ─── YouTube SEO Assistant — Background Service Worker ───────────────────────
// Gọi Gemini API, quản lý API key rotation, trả kết quả cho content script

'use strict';

// ─── Message Listener ─────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'ANALYZE_VIDEO') {
    const { filename, contextHint, manualDesc, isRefresh, tone } = message;
    handleAnalyze({ filename, contextHint, manualDesc, isRefresh, tone })
      .then(result => sendResponse(result))
      .catch(err  => sendResponse({ suggestions: ruleBased(filename, 'vi'), source: 'rule-based (crash)', error: err.message }));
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
async function handleAnalyze({ filename, contextHint, manualDesc, isRefresh, tone }) {
  const storage = await getStorage();
  const lang    = storage.language || 'vi';

  const apiKey  = pickKey(storage);
  if (!apiKey) {
    console.log('[SEO] Không có API key → rule-based với kịch bản');
    return { suggestions: ruleBased(filename, lang, contextHint), source: 'rule-based' };
  }

  const prompt = buildPrompt(filename, contextHint, lang, isRefresh, tone);

  // Thử tất cả key theo chiến lược rotation
  const allKeys = getAllKeys(storage);
  const exhaust = storage.exhaustedKeys || [];
  const ordered = [...allKeys.filter(k => !exhaust.includes(k)),
                   ...allKeys.filter(k =>  exhaust.includes(k))]; // exhausted keys cuối

  let lastErr = '';
  // Các model Gemini hỗ trợ chính thức
  const modelsToTry = ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-2.0-flash', 'gemini-1.5-flash-8b'];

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
  return { suggestions: ruleBased(filename, lang, contextHint), source: `rule-based (${lastErr})` };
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
  const exhaust  = storage.exhaustedKeys || [];
  const pool     = keys.filter(k => !exhaust.includes(k));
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
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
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
function buildPrompt(filename, contextHint, lang, isRefresh = false, tone = '') {
  const vi = lang === 'vi';
  const intro = vi ? 'Trả lời hoàn toàn bằng Tiếng Việt.' : 'Reply entirely in English.';
  const ctx = [
    filename    ? (vi ? `Tên file / tiêu đề video: ${filename}`    : `Filename/title: ${filename}`)    : '',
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

  return `${intro}${toneInstruction}

Bạn là Chuyên gia YouTube SEO Assistant. Nhiệm vụ của bạn là phân tích thông tin/kịch bản video được cung cấp và tạo gợi ý SEO tối ưu 100% bám sát theo nội dung video này dựa trên YOUTUBE SEO RULEBOOK v1.0.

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
5. Đoạn Mô tả đầy đủ (150-200 từ), tự nhiên, tóm tắt kịch bản video, có Lời chào và Lời kêu gọi Like/Đăng ký kênh (CTA). TUYỆT ĐỐI KHÔNG CHÈN HASHTAG VÀO ĐOẠN MÔ TẢ.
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
  "keywords": ["<từ khóa chính>", "<từ khóa phụ 1>", "<từ khóa phụ 2>"]
}
`;
}

// ─── Parse JSON ───────────────────────────────────────────────────────────────
function parseJSON(text) {
  let clean = text.replace(/```json\s*/gi,'').replace(/```\s*/g,'').trim();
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

// ─── Smart Rule-based fallback (Tuân thủ YouTube SEO Rulebook v1.0) ─────────
function ruleBased(filename, lang, contextHint = '') {
  const rawName = (filename || 'Video').replace(/\.[^/.]+$/, '').replace(/[_\-]+/g, ' ').trim() || 'Video';
  const name = rawName;
  const vi = lang === 'vi';

  let scriptSummary = '';
  if (contextHint && contextHint.trim()) {
    const lines = contextHint.split(/[\n.!?]+/).map(s => s.trim()).filter(s => s.length > 10 && s.length < 80);
    if (lines.length > 0) {
      scriptSummary = lines[Math.floor(Math.random() * lines.length)];
    }
  }

  const titlePoolVi = [
    { text: `${name}: Hướng Dẫn Chi Tiết & Đánh Giá Toàn Diện`, score: 92, reason: 'Search-focused (Tối ưu tìm kiếm)' },
    { text: scriptSummary ? `${name} – ${scriptSummary}` : `${name} | Sự Thật Gây Bất Ngờ Ít Người Biết`, score: 88, reason: 'Curiosity-focused (Hook tò mò)' },
    { text: `Tổng Hợp ${name} Mới Nhất | Cập Nhật 2024`, score: 85, reason: 'Balanced (Cân bằng SEO & Clickability)' },
    { text: `${name} – Nhìn Nhận Thực Tế & Góc Nhìn Chuyên Sâu`, score: 80, reason: 'Tập trung Phân tích & Giá trị' },
    { text: `Toàn Cảnh ${name} | Chi Tiết Từ A Đến Z`, score: 75, reason: 'Nhấn mạnh Entity & Chủ đề chính' }
  ];

  const titles = titlePoolVi.sort(() => Math.random() - 0.5).slice(0, 5);

  const descTemplatesVi = [
    `Chào mừng các bạn đến với video ${name}!\n\nTrong video hôm nay, chúng ta sẽ cùng tìm hiểu và theo dõi những nội dung hấp dẫn nhất về ${name}. ${scriptSummary ? scriptSummary + '.' : ''}\n\n▶ Hãy bấm Like, Chia sẻ và Đăng ký kênh để cập nhật những video mới nhất!\n💬 Hãy để lại cảm nghĩ của bạn phía bên dưới bình luận nhé!`,
    `Những điều thú vị nhất trong video ${name} mới nhất!\n\n${scriptSummary ? scriptSummary + '.' : 'Toàn bộ nội dung được tổng hợp và phân tích chi tiết để mang lại giá trị tốt nhất cho bạn.'}\n\n▶ Đừng quên Like video, Chia sẻ và Subscribe ủng hộ kênh!\n🔔 Đăng ký kênh để đón xem những video mới sớm nhất.`
  ];

  const description = vi ? descTemplatesVi[Math.floor(Math.random() * descTemplatesVi.length)] : `Welcome to ${name}!\n\nWatch the best moments and detailed breakdown of ${name}.\n\n▶ Like, Share and Subscribe for more updates!\n💬 Leave your comments below!`;

  const baseTag = name.toLowerCase();
  const cleanBase = baseTag.replace(/\s+/g, '');

  const tagPool = [
    `${baseTag}`, `huong dan ${baseTag}`, `review ${baseTag}`,
    `chi tiet ${baseTag}`, `${baseTag} moi nhat`, `${baseTag} danh gia`,
    `xem ${baseTag}`, `${baseTag} 2024`, `phan tich ${baseTag}`, `${baseTag} tong hop`
  ];
  const shuffledTags = tagPool.sort(() => Math.random() - 0.5).slice(0, 8);
  const tags = shuffledTags.map((t, idx) => ({ text: t, score: 95 - idx * 4 }));

  // Tạo hashtag động bám sát 100% vào tên video/thực thể/từ khóa
  const dynamicHashtags = new Set();
  if (cleanBase) dynamicHashtags.add(cleanBase);

  // Tách các từ trong tên video
  const words = baseTag.split(/\s+/).filter(w => w.length > 2 && !['video', 'mp4', 'mov', 'avi', 'mkv', 'file', 'clip'].includes(w));
  words.forEach(w => dynamicHashtags.add(w.replace(/[^\w\u00C0-\u024F\u1E00-\u1EFF]/g, '')));

  // Ghép với các tiền tố/hậu tố liên quan
  if (cleanBase) {
    dynamicHashtags.add(cleanBase + '2024');
    dynamicHashtags.add('highlight' + cleanBase);
    dynamicHashtags.add(cleanBase + 'gameplay');
    dynamicHashtags.add(cleanBase + 'full');
    dynamicHashtags.add(cleanBase + 'tintuc');
  }

  // Thêm hashtag chuyển đổi trực tiếp từ danh sách tags của video
  shuffledTags.forEach(t => {
    const str = typeof t === 'string' ? t : (t?.text || '');
    const h = str.replace(/[^\w\u00C0-\u024F\u1E00-\u1EFF]/g, '');
    if (h && h.length >= 3) dynamicHashtags.add(h);
  });

  const hashtagList = Array.from(dynamicHashtags).filter(Boolean).slice(0, 7);
  const hashtags = hashtagList.map((h, idx) => ({ text: h, score: Math.max(94 - idx * 5, 68) }));

  return {
    primary_keyword: baseTag,
    search_intent: 'HIGHLIGHT',
    titles,
    description,
    hashtags,
    tags,
    keywords: [baseTag]
  };
}
