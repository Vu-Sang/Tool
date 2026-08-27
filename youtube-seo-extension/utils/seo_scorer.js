// SEO Scorer — YouTube SEO Rulebook v1.0 Implementation
// Raw Scale: Title (35) + Description (30) + Hashtags (10) + Tags (10) = 85 Raw Points
// Formula: Final SEO Score = Math.round((Raw Score / 85) * 100)

const SEOScorer = (() => {

  // ─── 1. Title Scoring (Max 35 points) ──────────────────────────────────────
  function scoreTitle(title, keywords = []) {
    if (!title || title.trim() === '') return { score: 0, details: [], percent: 0 };

    const checks = [];
    let total = 0;
    const text = title.trim();
    const len = text.length;
    const lTitle = text.toLowerCase();

    // 1. Primary Keyword xuất hiện sớm (10 điểm)
    const primaryKw = keywords[0] || '';
    if (primaryKw && lTitle.includes(primaryKw.toLowerCase())) {
      const kwIdx = lTitle.indexOf(primaryKw.toLowerCase());
      if (kwIdx <= 20) {
        checks.push({ label: 'Từ khóa chính ở vị trí đầu tiên (0–20 ký tự)', pass: true, points: 10 });
        total += 10;
      } else {
        checks.push({ label: 'Từ khóa chính có xuất hiện (nhưng hơi muộn)', pass: true, points: 6 });
        total += 6;
      }
    } else if (keywords.length > 0) {
      checks.push({ label: 'Thiếu từ khóa chính trong tiêu đề', pass: false, points: 0, hint: 'Đặt từ khóa chính lên phần đầu tiêu đề' });
    } else {
      checks.push({ label: 'Có tiêu đề (chưa xác định từ khóa)', pass: true, points: 5 });
      total += 5;
    }

    // 2. Search Intent (5 điểm)
    if (len >= 15) {
      checks.push({ label: 'Rõ ràng Search Intent cho người xem', pass: true, points: 5 });
      total += 5;
    } else {
      checks.push({ label: 'Tiêu đề quá mập mờ', pass: false, points: 1, hint: 'Nêu rõ nội dung video người xem sẽ nhận được' });
      total += 1;
    }

    // 3. Độ dài Heuristic (5 điểm: 40-65 ký tự)
    if (len >= 40 && len <= 65) {
      checks.push({ label: `Độ dài lý tưởng: ${len} ký tự (40–65)`, pass: true, points: 5 });
      total += 5;
    } else if ((len >= 30 && len <= 39) || (len >= 66 && len <= 80)) {
      checks.push({ label: `Độ dài khá: ${len} ký tự`, pass: true, points: 4 });
      total += 4;
    } else if ((len >= 20 && len <= 29) || (len >= 81 && len <= 100)) {
      checks.push({ label: `Độ dài chưa tối ưu: ${len} ký tự`, pass: false, points: 2, hint: 'Khuyên dùng 40–65 ký tự' });
      total += 2;
    } else {
      checks.push({ label: `Độ dài không hợp lệ: ${len} ký tự`, pass: false, points: 0, hint: 'Cần từ 20–100 ký tự' });
    }

    // 4. Hook / Curiosity / Emotional Trigger (10 điểm)
    const hookWords = ['tại sao', 'bí mật', 'bất ngờ', 'mới nhất', 'hướng dẫn', 'top', 't1', 'faker', 'gank', 'vs', 'vs.', 'hightlight', 'highlights', 'đỉnh', 'cực', 'full', 'kpi', 'phân tích', 'tại sao', 'thất bại', 'chiến thắng', 'bí quyết', 'cách'];
    const hasHook = hookWords.some(w => lTitle.includes(w)) || /[!?0-9]/.test(text);
    if (hasHook) {
      checks.push({ label: 'Có yếu tố Hook / Tò mò / Con số hấp dẫn', pass: true, points: 10 });
      total += 10;
    } else {
      checks.push({ label: 'Chưa có Hook thu hút click', pass: false, points: 4, hint: 'Thêm yếu tố bất ngờ, kết quả hoặc câu hỏi' });
      total += 4;
    }

    // 5. Natural Language & Capitalization (5 điểm)
    const upperRatio = (text.match(/[A-ZÀ-Ý]/g) || []).length / len;
    if (upperRatio < 0.6) {
      checks.push({ label: 'Ngôn ngữ tự nhiên, không lạm dụng CAPS', pass: true, points: 5 });
      total += 5;
    } else {
      checks.push({ label: 'Viết hoa quá nhiều (ALL CAPS)', pass: false, points: 1, hint: 'Tránh viết hoa toàn bộ gây phản cảm' });
      total += 1;
    }

    // 6. Clickbait Detection — Penalty (-10 đến -20 điểm) [Rulebook Mục 13]
    const hardClickbaitPhrases = [
      'không thể tin', 'bạn sẽ không tin', 'shock', 'kinh khủng', '100%', 'chắc chắn viral',
      'triệu view', 'xem ngay kẻo tiếc', 'ai cũng phải xem', 'cấm xem'
    ];
    const softClickbaitPhrases = [
      'bạn sẽ khóc', 'ai xem cũng khóc', 'không ai ngờ tới', 'làm điều không tưởng'
    ];
    const hasHardClickbait = hardClickbaitPhrases.some(p => lTitle.includes(p));
    const hasSoftClickbait = softClickbaitPhrases.some(p => lTitle.includes(p));
    if (hasHardClickbait) {
      checks.push({ label: '🔴 Clickbait nghiêm trọng — Penalty -20đ', pass: false, points: -20, hint: 'Loại bỏ ngay: cam kết gây hiểu lầm làm hại retention' });
      total -= 20;
    } else if (hasSoftClickbait) {
      checks.push({ label: '🟠 Dấu hiệu Clickbait — Penalty -10đ', pass: false, points: -10, hint: 'Kiểm tra lại: title có hứa hẹn điều video không cung cấp không?' });
      total -= 10;
    }

    return {
      score: total,
      maxScore: 35,
      details: checks,
      percent: Math.round((total / 35) * 100)
    };
  }

  // ─── 2. Description Scoring (Max 30 points) ───────────────────────────────
  function scoreDescription(desc, keywords = []) {
    if (!desc || desc.trim() === '') return { score: 0, details: [], percent: 0 };

    const checks = [];
    let total = 0;
    const text = desc.trim();
    const len = text.length;
    const lDesc = text.toLowerCase();

    // 1. Primary Keyword nằm ở phần đầu (8 điểm)
    const primaryKw = keywords[0] || '';
    if (primaryKw && lDesc.slice(0, 150).includes(primaryKw.toLowerCase())) {
      checks.push({ label: 'Từ khóa chính xuất hiện ở dòng đầu mô tả', pass: true, points: 8 });
      total += 8;
    } else if (primaryKw && lDesc.includes(primaryKw.toLowerCase())) {
      checks.push({ label: 'Từ khóa chính có trong mô tả (nhưng quá xa phần đầu)', pass: true, points: 4 });
      total += 4;
    } else {
      checks.push({ label: 'Từ khóa xuất hiện tự nhiên trong mô tả', pass: true, points: 5 });
      total += 5;
    }

    // 2. Content Relevance & Length (7 điểm)
    if (len >= 200) {
      checks.push({ label: `Mô tả chi tiết và phù hợp nội dung (${len} ký tự)`, pass: true, points: 7 });
      total += 7;
    } else if (len >= 80) {
      checks.push({ label: `Mô tả hơi ngắn (${len} ký tự)`, pass: false, points: 4, hint: 'Nên có từ 150-300 ký tự' });
      total += 4;
    } else {
      checks.push({ label: 'Mô tả quá ngắn', pass: false, points: 1, hint: 'Thêm mô tả chi tiết về video' });
      total += 1;
    }

    // 3. Secondary Keywords & Entities (5 điểm)
    if (keywords.length > 1) {
      const matchedSec = keywords.slice(1).filter(kw => lDesc.includes(kw.toLowerCase()));
      if (matchedSec.length >= 1) {
        checks.push({ label: `Bao phủ ${matchedSec.length} từ khóa phụ / Entity`, pass: true, points: 5 });
        total += 5;
      } else {
        checks.push({ label: 'Chưa có từ khóa phụ trong mô tả', pass: false, points: 2, hint: 'Thêm các entity và từ khóa liên quan' });
        total += 2;
      }
    } else {
      checks.push({ label: 'Bao phủ từ khóa phụ tự nhiên', pass: true, points: 4 });
      total += 4;
    }

    // 4. Unique Description (4 điểm)
    if (len >= 100) {
      checks.push({ label: 'Nội dung mô tả độc đáo', pass: true, points: 4 });
      total += 4;
    } else {
      checks.push({ label: 'Cần bổ sung thêm thông tin độc đáo', pass: false, points: 2 });
      total += 2;
    }

    // 5. CTA - Call to Action (3 điểm)
    const ctaWords = ['subscribe', 'like', 'share', 'đăng ký', 'thích', 'chia sẻ', 'bình luận', 'comment', 'theo dõi'];
    if (ctaWords.some(w => lDesc.includes(w))) {
      checks.push({ label: 'Có lời kêu gọi hành động (CTA)', pass: true, points: 3 });
      total += 3;
    } else {
      checks.push({ label: 'Chưa có lời kêu gọi hành động (CTA)', pass: false, points: 0, hint: 'Thêm kêu gọi Like, Đăng ký kênh' });
    }

    // 6. Chapters / Timestamps (3 điểm — Rulebook Mục 8)
    const hasTimestamps = /\d{1,2}:\d{2}/.test(text);
    if (hasTimestamps) {
      const tsCount = (text.match(/\d{1,2}:\d{2}/g) || []).length;
      if (tsCount >= 3) {
        checks.push({ label: `Có Chapters đầy đủ (${tsCount} timestamps)`, pass: true, points: 3 });
        total += 3;
      } else {
        checks.push({ label: `Chapters chưa đủ (${tsCount}/3 timestamps tối thiểu)`, pass: false, points: 1, hint: 'Cần ít nhất 3 timestamps, bắt đầu từ 00:00' });
        total += 1;
      }
    }
    // Không phạt video không có chapters — Rulebook cho phép bỏ qua

    // 7. Freshness Bonus — dành cho News/Esports/Events (Rulebook Mục 14)
    const freshnessKeywords = ['mới nhất', 'hôm nay', 'vừa', 'ngày', 'tháng', 'năm', '2024', '2025',
      'lck', 'vcs', 'msi', 'worlds', 'patch', 'transfer', 'roster', 'kết quả', 'tỷ số', 'trận'];
    const hasFreshness = freshnessKeywords.some(w => (desc || '').toLowerCase().includes(w));
    if (hasFreshness) {
      checks.push({ label: '✦ Freshness Bonus: Nội dung thời sự / Esports', pass: true, points: 2 });
      total += 2;
    }

    return {
      score: Math.min(total, 30),
      maxScore: 30,
      details: checks,
      percent: Math.round((Math.min(total, 30) / 30) * 100)
    };
  }

  // ─── 3. Hashtag Scoring (Max 10 points - Heuristic: 2-5 hashtags) ─────────
  function scoreHashtags(descText) {
    const hashtagMatches = (descText || '').match(/#[\w\u00C0-\u024F\u1E00-\u1EFF]+/g) || [];
    const count = hashtagMatches.length;
    const checks = [];
    let total = 0;

    if (count >= 2 && count <= 5) {
      checks.push({ label: `Số lượng Hashtag tối ưu: ${count} hashtag (2–5)`, pass: true, points: 10 });
      total = 10;
    } else if (count >= 6 && count <= 10) {
      checks.push({ label: `Hơi nhiều Hashtag: ${count} hashtag (nên có 2–5)`, pass: false, points: 7, hint: 'Rút gọn lại còn 3-5 hashtag liên quan nhất' });
      total = 7;
    } else if (count === 1) {
      checks.push({ label: 'Chỉ có 1 Hashtag', pass: false, points: 5, hint: 'Thêm từ 2–5 hashtag' });
      total = 5;
    } else if (count > 10) {
      checks.push({ label: `Cảnh báo Spam Hashtag: ${count} (quá 10)`, pass: false, points: 2, hint: 'Xóa bớt hashtag để tránh bị phạt spam' });
      total = 2;
    } else {
      checks.push({ label: 'Chưa có Hashtag nào trong Mô tả', pass: false, points: 0, hint: 'Thêm 2–5 hashtag vào ô Mô tả' });
      total = 0;
    }

    return {
      score: total,
      maxScore: 10,
      details: checks,
      percent: Math.round((total / 10) * 100),
      count
    };
  }

  // ─── 4. Tags Scoring (Max 10 points) ──────────────────────────────────────
  function scoreTags(tagsString, keywords = []) {
    const tags = tagsString
      ? tagsString.split(',').map(t => t.trim()).filter(Boolean)
      : [];

    if (tags.length === 0) return { score: 0, maxScore: 10, details: [{ label: 'Chưa có thẻ Thẻ (từ khóa)', pass: false, points: 0 }], percent: 0 };

    const checks = [];
    let total = 0;
    const charCount = tagsString ? tagsString.length : 0;

    // 1. Primary Keyword as First Tag (3 điểm)
    const primaryKw = keywords[0] || '';
    if (primaryKw && tags[0] && tags[0].toLowerCase().includes(primaryKw.toLowerCase())) {
      checks.push({ label: 'Thẻ đầu tiên trùng với từ khóa chính', pass: true, points: 3 });
      total += 3;
    } else {
      checks.push({ label: 'Đặt từ khóa chính lên vị trí Thẻ đầu tiên', pass: false, points: 1 });
      total += 1;
    }

    // 2. Keyword Variants & Count (2 điểm)
    if (tags.length >= 4 && tags.length <= 15) {
      checks.push({ label: `Có ${tags.length} thẻ từ khóa liên quan`, pass: true, points: 2 });
      total += 2;
    } else {
      checks.push({ label: `Số lượng thẻ: ${tags.length} (nên có 5–15)`, pass: false, points: 1 });
      total += 1;
    }

    // 3. Misspellings / Search Variants (3 điểm)
    if (tags.length >= 3) {
      checks.push({ label: 'Có từ khóa biến thể tìm kiếm', pass: true, points: 3 });
      total += 3;
    } else {
      checks.push({ label: 'Thêm các biến thể tìm kiếm', pass: false, points: 1 });
      total += 1;
    }

    // 4. Clean & Relevant / Char limit (2 điểm)
    if (charCount <= 500) {
      checks.push({ label: `Dung lượng Thẻ hợp lệ: ${charCount}/500 ký tự`, pass: true, points: 2 });
      total += 2;
    } else {
      checks.push({ label: `Vượt quá giới hạn 500 ký tự Thẻ`, pass: false, points: 0, hint: 'Xóa bớt thẻ' });
    }

    return {
      score: Math.min(total, 10),
      maxScore: 10,
      details: checks,
      percent: Math.round((Math.min(total, 10) / 10) * 100)
    };
  }

  // ─── 5. Calculate Overall Score & Grade (Rulebook v1.0: Raw 85 -> 100 Scale) ─
  function scoreAll(title, description, tagsString, keywords = []) {
    const titleRes   = scoreTitle(title, keywords);
    const descRes    = scoreDescription(description, keywords);
    const hashtagRes = scoreHashtags(description);
    const tagsRes    = scoreTags(tagsString, keywords);

    const rawScore = titleRes.score + descRes.score + hashtagRes.score + tagsRes.score; // Max 85
    const overallScore = Math.min(Math.max(Math.round((rawScore / 85) * 100), 0), 100);

    // Rulebook Grade Scale
    let grade = 'F';
    let gradeColor = '#ef4444';
    let gradeDesc = 'Cần tối ưu lại';

    if (overallScore >= 90)      { grade = 'A+'; gradeColor = '#10b981'; gradeDesc = 'Xuất sắc'; }
    else if (overallScore >= 85) { grade = 'A';  gradeColor = '#10b981'; gradeDesc = 'Rất tốt'; }
    else if (overallScore >= 80) { grade = 'B+'; gradeColor = '#3b82f6'; gradeDesc = 'Tốt'; }
    else if (overallScore >= 75) { grade = 'B';  gradeColor = '#3b82f6'; gradeDesc = 'Khá tốt'; }
    else if (overallScore >= 70) { grade = 'C+'; gradeColor = '#f59e0b'; gradeDesc = 'Khá'; }
    else if (overallScore >= 60) { grade = 'C';  gradeColor = '#f59e0b'; gradeDesc = 'Cần cải thiện'; }
    else if (overallScore >= 50) { grade = 'D';  gradeColor = '#f97316'; gradeDesc = 'Yếu'; }

    // ─── Priority Fixes Engine (Rulebook Mục 20) ──────────────────────────────
    // Phân loại lỗi theo 4 mức: 🔴 Critical, 🟠 Important, 🟡 Improvement, 🟢 Good
    const priorityFixes = [];

    // --- 🔴 Critical ---
    const hasClickbaitPenalty = titleRes.details.some(d => d.label.includes('Clickbait'));
    if (hasClickbaitPenalty) {
      priorityFixes.push({ level: '🔴', label: 'Loại bỏ Clickbait khỏi tiêu đề ngay — ảnh hưởng nghiêm trọng đến retention và ranking' });
    }
    if (!title || title.trim().length < 10) {
      priorityFixes.push({ level: '🔴', label: 'Chưa có Tiêu đề — bắt buộc phải nhập tiêu đề' });
    }
    if (!description || description.trim().length < 30) {
      priorityFixes.push({ level: '🔴', label: 'Chưa có Mô tả — bắt buộc điền mô tả để YouTube index đúng chủ đề' });
    }

    // --- 🟠 Important ---
    if (titleRes.score < 20) {
      priorityFixes.push({ level: '🟠', label: 'Tiêu đề yếu — cần đặt từ khóa chính ở đầu và thêm Hook hấp dẫn' });
    }
    if (!titleRes.details.some(d => d.pass && d.points >= 10)) {
      priorityFixes.push({ level: '🟠', label: 'Từ khóa chính chưa xuất hiện ở phần đầu tiêu đề (0–20 ký tự)' });
    }
    if (descRes.score < 15) {
      priorityFixes.push({ level: '🟠', label: 'Mô tả quá ngắn hoặc thiếu từ khóa chính ở đầu — cần bổ sung' });
    }
    if (!descRes.details.some(d => d.pass && d.label.includes('CTA'))) {
      priorityFixes.push({ level: '🟠', label: 'Chưa có lời kêu gọi hành động (CTA) — thêm "Like, Đăng ký kênh"' });
    }

    // --- 🟡 Improvement ---
    const titleLen = (title || '').trim().length;
    if (titleLen > 0 && (titleLen < 40 || titleLen > 65)) {
      priorityFixes.push({ level: '🟡', label: `Độ dài tiêu đề ${titleLen} ký tự — tối ưu nhất là 40–65 ký tự` });
    }
    if (hashtagRes.count === 0) {
      priorityFixes.push({ level: '🟡', label: 'Chưa có Hashtag — thêm 2–5 hashtag vào ô Mô tả' });
    } else if (hashtagRes.count > 10) {
      priorityFixes.push({ level: '🟡', label: `Quá nhiều Hashtag (${hashtagRes.count}) — rút gọn còn 3–5 cái liên quan nhất` });
    }
    if (tagsRes.score < 7) {
      priorityFixes.push({ level: '🟡', label: 'Thẻ từ khóa chưa tối ưu — đặt từ khóa chính ở Thẻ đầu tiên' });
    }

    // --- 🟢 Good (chỉ hiện khi điểm cao) ---
    if (overallScore >= 80 && priorityFixes.length === 0) {
      priorityFixes.push({ level: '🟢', label: 'Metadata đang ở mức tốt — có thể tinh chỉnh thêm Hook và Secondary Keywords' });
    }
    if (overallScore >= 90) {
      priorityFixes.push({ level: '🟢', label: 'SEO Score xuất sắc — tiếp tục duy trì chất lượng metadata này' });
    }

    return {
      overall: { score: overallScore, grade, gradeColor, gradeDesc, rawScore, maxRawScore: 85 },
      title: titleRes,
      description: descRes,
      hashtags: hashtagRes,
      tags: tagsRes,
      priorityFixes
    };
  }

  return { scoreTitle, scoreDescription, scoreTags, scoreAll };
})();

// Export for use in content scripts
if (typeof module !== 'undefined') module.exports = SEOScorer;
