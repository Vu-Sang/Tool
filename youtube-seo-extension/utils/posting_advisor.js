// --- PostingAdvisor - Goi y khung gio dang bai dua tren noi dung video ------
// Tuan thu YouTube SEO Rulebook v1.0:
//   Search Intent types: INFORMATIONAL, HOW-TO, REVIEW, ENTERTAINMENT,
//   NEWS, HIGHLIGHT, ANALYSIS, REACTION, COMPILATION, NAVIGATIONAL
// Khong bia gio - chi goi y khi da co du tin hieu tu filename/title/script

const PostingAdvisor = (() => {
  'use strict';

  // --- Keyword maps theo tung intent cua Rulebook v1.0 ----------------------
  const INTENT_KEYWORDS = {
    'HOW-TO': [
      'huong dan', 'cach', 'how to', 'tips', 'bi quyet', 'tutorial',
      'hoc', 'lam sao', 'buoc', 'step', 'trick', 'meo', 'thu thuat',
      'guide', 'setup', 'cai dat', 'su dung', 'dung'
    ],
    'REVIEW': [
      'review', 'danh gia', 'unboxing', 'co nen mua', 'mua khong',
      'trai nghiem', 'test', 'thu nghiem', 'so sanh', 'compare',
      'worth it', 'dung thu', 'impression', 'san pham'
    ],
    'ENTERTAINMENT': [
      'hai', 'funny', 'vlog', 'pov', 'trend', 'reaction', 'challenge',
      'troll', 'skit', 'meme', 'cuoi', 'trao luu', 'viral',
      'shorts', 'thu thach', 'fail', 'epic', 'wtf',
      'me', 'gia dinh', 'family', 'nha', 'que', 'tinh cam', 'tam su',
      'am nhac', 'music', 'song', 'nhac', 'hat', 'cover', 'story', 'chuyen', 'doi'
    ],
    'NEWS': [
      'tin tuc', 'breaking', 'moi nhat', 'thoi su', 'tin nong',
      'vua xay ra', 'update', 'cap nhat', 'su kien', 'official',
      'chinh thuc', 'thong bao', 'announcement', 'leak', 'tuyen bo'
    ],
    'ANALYSIS': [
      'phan tich', 'analysis', 'binh luan', 'nhan dinh', 'review sau',
      'tai sao', 'why', 'nguyen nhan', 'ly do', 'giai thich',
      'breakdown', 'chuyen sau', 'chi tiet', 'detailed', 'insight'
    ],
    'HIGHLIGHT': [
      'highlight', 'highlights', 'gameplay', 'best moments', 'montage',
      'clip hay', 'pha hay', 'top plays', 'compilation', 'tong hop',
      'match', 'tran dau', 'game', 'pvp', 'rank', 'esport'
    ],
    'INFORMATIONAL': [
      'kiem tien', 'dau tu', 'tai chinh', 'career', 'nghe nghiep',
      'su nghiep', 'kinh doanh', 'business', 'passive income',
      'hoc online', 'ky nang', 'skill', 'life hack', 'nang suat',
      'routine', 'lifestyle', 'fitness', 'workout', 'suc khoe',
      'an gi', 'nau', 'recipe', 'cooking', 'food', 'mon an'
    ]
  };

  // --- Bang gio dang toi uu (nghien cuu hanh vi nguoi dung UTC+7) -----------
  // goldenHours = gio viewer peak -> khuyen nghi dang TRUOC 1-2h
  const INTENT_SCHEDULE = {
    'HOW-TO': {
      label: 'Giao Duc / Huong Dan',
      emoji: '\ud83c\udf93',
      color: '#6366f1',
      bestDays: [1, 2, 3],
      goldenHours: [7, 8, 12, 13],
      postLeadHours: 2,
      frequency: '3\u20134 Shorts/tuan',
      retentionExpect: '65\u201380%',
      reasoning: 'Nguoi di lam/hoc muon hoc hoi sang som & gio nghi trua'
    },
    'REVIEW': {
      label: 'Review / Unboxing',
      emoji: '\ud83d\udecd\ufe0f',
      color: '#f59e0b',
      bestDays: [4, 5, 6],
      goldenHours: [12, 13, 20, 21],
      postLeadHours: 1,
      frequency: '2\u20133 Shorts/tuan',
      retentionExpect: '55\u201370%',
      reasoning: 'Nguoi dung xem review truoc khi mua sam cuoi tuan'
    },
    'ENTERTAINMENT': {
      label: 'Giai Tri / Trend',
      emoji: '\ud83d\ude02',
      color: '#ec4899',
      bestDays: [5, 6, 0],
      goldenHours: [20, 21, 22, 23],
      postLeadHours: 2,
      frequency: '5\u20137 Shorts/tuan',
      retentionExpect: '40\u201360%',
      reasoning: 'Nguoi dung giai tri buoi toi va cuoi tuan'
    },
    'NEWS': {
      label: 'Tin Tuc / Thoi Su',
      emoji: '\ud83d\udcf0',
      color: '#ef4444',
      bestDays: [0, 1, 2, 3, 4, 5, 6],
      goldenHours: [7, 8, 12, 13],
      postLeadHours: 0,
      frequency: 'Khi co su kien',
      retentionExpect: '45\u201360%',
      reasoning: 'Nguoi dung doc tin buoi sang va gio nghi'
    },
    'ANALYSIS': {
      label: 'Phan Tich / Binh Luan',
      emoji: '\ud83d\udd0d',
      color: '#8b5cf6',
      bestDays: [1, 2, 3, 4],
      goldenHours: [7, 8, 12, 19, 20],
      postLeadHours: 2,
      frequency: '3\u20134 Shorts/tuan',
      retentionExpect: '60\u201375%',
      reasoning: 'Noi dung sau phu hop xem dau ngay & toi thu gian'
    },
    'HIGHLIGHT': {
      label: 'Highlight / Gameplay',
      emoji: '\ud83c\udfae',
      color: '#10b981',
      bestDays: [4, 5, 6, 0],
      goldenHours: [20, 21, 22, 23],
      postLeadHours: 2,
      frequency: '5\u20137 Shorts/tuan',
      retentionExpect: '45\u201365%',
      reasoning: 'Game content xem nhieu toi va cuoi tuan'
    },
    'INFORMATIONAL': {
      label: 'Kinh Doanh / Lifestyle / Ky Nang',
      emoji: '\ud83d\udca1',
      color: '#0ea5e9',
      bestDays: [1, 2, 3],
      goldenHours: [7, 8, 17, 18, 19],
      postLeadHours: 2,
      frequency: '3\u20135 Shorts/tuan',
      retentionExpect: '50\u201370%',
      reasoning: 'Dau tuan co tam ly muon phat trien ban than'
    }
  };

  const DAY_NAMES = ['Ch\u1ee7 Nh\u1eadt', 'Th\u1ee9 2', 'Th\u1ee9 3', 'Th\u1ee9 4', 'Th\u1ee9 5', 'Th\u1ee9 6', 'Th\u1ee9 7'];

  // --- Phan loai intent tu tin hieu van ban ----------------------------------
  // Uu tien 1: search_intent tu Gemini AI (da theo Rulebook v1.0)
  // Uu tien 2: keyword scoring tu filename/title/script
  function classifyIntent(aiIntent, filename, title, scriptText, categoryOverride) {
    // Ưu tiên cao nhất: Thể loại người dùng chọn trực tiếp từ giao diện (categoryOverride)
    if (categoryOverride && categoryOverride.trim()) {
      const removeAccents = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
      const normCat = removeAccents(categoryOverride);
      if (/game|esport|highlight|gameplay|dau|pha|clip/.test(normCat)) {
        return { intent: 'HIGHLIGHT', confidence: 'UserSelect', source: `Chỉ định: ${categoryOverride}` };
      }
      if (/thao|fitness|gym|bong da/.test(normCat)) {
        return { intent: 'INFORMATIONAL', confidence: 'UserSelect', source: `Chỉ định: ${categoryOverride}` };
      }
      if (/huong dan|how|meo|giao duc|khoa hoc/.test(normCat)) {
        return { intent: 'HOW-TO', confidence: 'UserSelect', source: `Chỉ định: ${categoryOverride}` };
      }
      if (/tin tuc|thoi su|breaking/.test(normCat)) {
        return { intent: 'NEWS', confidence: 'UserSelect', source: `Chỉ định: ${categoryOverride}` };
      }
      if (/tai chinh|chung khoan|dau tu/.test(normCat)) {
        return { intent: 'ANALYSIS', confidence: 'UserSelect', source: `Chỉ định: ${categoryOverride}` };
      }
      if (/tinh cam|gia dinh|vlog|hai|giai tri|am nhac|nhac/.test(normCat)) {
        return { intent: 'ENTERTAINMENT', confidence: 'UserSelect', source: `Chỉ định: ${categoryOverride}` };
      }
      return { intent: 'ENTERTAINMENT', confidence: 'UserSelect', source: `Chỉ định: ${categoryOverride}` };
    }

    if (aiIntent) {
      const ai = aiIntent.toUpperCase().trim();
      const aliasMap = {
        'SEARCH':      'HOW-TO',
        'HOW_TO':      'HOW-TO',
        'HOWTO':       'HOW-TO',
        'REACTION':    'ENTERTAINMENT',
        'COMPILATION': 'HIGHLIGHT',
        'NAVIGATIONAL':'INFORMATIONAL'
      };
      const normalized = aliasMap[ai] || ai;
      if (INTENT_SCHEDULE[normalized]) {
        return { intent: normalized, confidence: 'AI', source: 'Gemini AI (Rulebook)' };
      }
    }

    // Fallback: keyword scoring (khong dau tieng Viet de match rong hon)
    const removeAccents = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const combined = removeAccents([filename || '', title || '', scriptText || ''].join(' '));
    if (!combined.trim()) {
      return { intent: null, confidence: 0, source: 'no-data' };
    }

    const scores = {};
    for (const [intent, keywords] of Object.entries(INTENT_KEYWORDS)) {
      const hits = keywords.filter(kw => combined.includes(kw));
      if (hits.length > 0) scores[intent] = hits.length;
    }

    if (Object.keys(scores).length === 0) {
      // Mac dinh neu khong co keyword dac thu: coi la Giai Tri / Vlog (the loai Shorts pho bien nhat)
      return { intent: 'ENTERTAINMENT', confidence: 50, source: 'default-fallback' };
    }

    const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    const [topIntent, topCount] = sorted[0];
    const confidence = Math.min(topCount * 20, 95);
    return { intent: topIntent, confidence, source: 'keyword-scoring' };
  }

  // --- Tinh slot gio goi y cho mot ngay cu the (dayOffset: 0=hom nay, 1=ngay mai...) ---
  // goldenHours = peak viewers -> de xuat dang TRUOC peak `leadHours` tieng
  function computeTimeSlots(scheduleConfig, dayOffset) {
    dayOffset = dayOffset || 0;
    const now = new Date();
    // Lay gio hien tai theo UTC+7
    const utc7now = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const currentHour = utc7now.getUTCHours();
    const currentMin  = utc7now.getUTCMinutes();
    const todayIndex  = utc7now.getUTCDay(); // 0=CN
    const targetDay   = (todayIndex + dayOffset) % 7;
    const isToday     = dayOffset === 0;

    const { goldenHours, postLeadHours, bestDays } = scheduleConfig;
    const postHours = goldenHours.map(h => ({
      postHour: (h - postLeadHours + 24) % 24,
      peakHour: h
    })).sort((a, b) => a.postHour - b.postHour);

    const slots = [];

    if (isToday) {
      // Hom nay: lay cac slot chua qua (con it nhat 45 phut)
      const available = postHours.filter(s =>
        s.postHour * 60 > currentHour * 60 + currentMin + 45
      );

      available.forEach(s => {
        const diffMin = (s.postHour * 60) - (currentHour * 60 + currentMin);
        const diffTxt = diffMin >= 60
          ? `${Math.floor(diffMin / 60)}h${diffMin % 60 > 0 ? diffMin % 60 + 'p' : ''} nữa`
          : `${diffMin} phút nữa`;
        slots.push({
          time:      `${String(s.postHour).padStart(2,'0')}:00`,
          peakTime:  `${String(s.peakHour).padStart(2,'0')}:00`,
          countdown: diffTxt,
          isPast:    false,
          isBest:    bestDays.includes(targetDay)
        });
      });

      // Slot da qua trong ngay: hien thi mo di de user biet
      const passed = postHours.filter(s =>
        s.postHour * 60 <= currentHour * 60 + currentMin + 45
      );
      passed.forEach(s => {
        slots.unshift({
          time:      `${String(s.postHour).padStart(2,'0')}:00`,
          peakTime:  `${String(s.peakHour).padStart(2,'0')}:00`,
          countdown: 'Đã qua',
          isPast:    true,
          isBest:    false
        });
      });
    } else {
      // Ngay khac: hien tat ca slot (khong co "da qua")
      postHours.forEach(s => {
        slots.push({
          time:      `${String(s.postHour).padStart(2,'0')}:00`,
          peakTime:  `${String(s.peakHour).padStart(2,'0')}:00`,
          countdown: dayOffset === 1 ? 'Ngày mai' : `${dayOffset} ngày tới`,
          isPast:    false,
          isBest:    bestDays.includes(targetDay)
        });
      });
    }

    return {
      slots,
      targetDay,
      targetDayName: DAY_NAMES[targetDay],
      isToday,
      isBestDay: bestDays.includes(targetDay)
    };
  }

  // --- Public API -----------------------------------------------------------
  // dayOffset: 0 = hom nay (mac dinh), 1 = ngay mai, ..., 6 = 6 ngay sau
  function getAdvice(aiSuggestions, filename, title, scriptText, dayOffset, categoryOverride) {
    const aiIntent = aiSuggestions && aiSuggestions.search_intent ? aiSuggestions.search_intent : null;
    const classification = classifyIntent(aiIntent, filename, title, scriptText, categoryOverride);

    if (!classification.intent) {
      return {
        available: false,
        reason: 'Hãy nhấn "Phân tích AI" hoặc chọn Thể loại để nhận gợi ý giờ đăng'
      };
    }

    const schedule = INTENT_SCHEDULE[classification.intent];
    const dayResult = computeTimeSlots(schedule, dayOffset || 0);

    // Tao danh sach 7 ngay trong tuan (hom nay + 6 ngay toi) cho day picker
    const now = new Date();
    const utc7now = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const todayIndex = utc7now.getUTCDay();
    const weekDays = Array.from({ length: 7 }, (_, i) => {
      const dayIdx = (todayIndex + i) % 7;
      return {
        offset: i,
        dayIndex: dayIdx,
        name: i === 0 ? 'Hôm nay' : (i === 1 ? 'Ngày mai' : DAY_NAMES[dayIdx]),
        shortName: i === 0 ? 'Nay' : DAY_NAMES[dayIdx].replace('Thứ ','T').replace('Chủ Nhật','CN'),
        isBest: schedule.bestDays.includes(dayIdx)
      };
    });

    return {
      available: true,
      intent: classification.intent,
      intentLabel: categoryOverride || ((aiSuggestions && aiSuggestions.video_summary && aiSuggestions.video_summary.category) ? aiSuggestions.video_summary.category : schedule.label),
      intentEmoji: schedule.emoji,
      intentColor: schedule.color,
      confidence: classification.confidence,
      confidenceSource: classification.source,
      bestDays: schedule.bestDays.map(d => DAY_NAMES[d]),
      frequency: schedule.frequency,
      retentionExpect: schedule.retentionExpect,
      reasoning: schedule.reasoning,
      slots: dayResult.slots,
      targetDayName: dayResult.targetDayName,
      isToday: dayResult.isToday,
      isBestDay: dayResult.isBestDay,
      weekDays,
      selectedDayOffset: dayOffset || 0,
      scheduleConfig: schedule,   // giu lai de UI co the goi lai voi dayOffset khac
      goldenHoursDisplay: schedule.goldenHours.map(h => `${String(h).padStart(2,'0')}:00`).join(', ')
    };
  }

  return { getAdvice, classifyIntent };
})();

if (typeof module !== 'undefined') module.exports = PostingAdvisor;



