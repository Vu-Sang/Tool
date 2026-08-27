// ─── Facebook Reels SEO Scorer ────────────────────────────────────────────────
// Tính điểm SEO chuẩn Facebook Reels theo thời gian thực (0 - 100)

const FbSEOScorer = (() => {
  'use strict';

  function extractHashtags(text) {
    if (!text) return [];
    const matches = text.match(/#[^\s#]+/g);
    return matches ? matches.map(h => h.slice(1).trim()).filter(Boolean) : [];
  }

  function countWords(str) {
    if (!str) return 0;
    return str.trim().split(/\s+/).filter(Boolean).length;
  }

  /**
   * Tính điểm SEO Facebook Reels
   * @param {Object} data
   * @param {string} data.caption  - Nội dung ô "Mô tả" / Caption của Facebook Reels
   * @param {string|Array} data.tags - Nội dung ô "Thẻ" của Facebook Reels (chuỗi phẩy hoặc mảng)
   * @param {Array}  data.keywords - Từ khóa chính gợi ý
   */
  function score({ caption = '', tags = '', keywords = [] } = {}) {
    const checklist = [];
    const captionClean = (caption || '').trim();
    const captionLength = captionClean.length;
    const wordCount = countWords(captionClean);
    const hashtags = extractHashtags(captionClean);

    // Chuyển tags thành mảng
    let tagList = [];
    if (Array.isArray(tags)) {
      tagList = tags.map(t => (typeof t === 'string' ? t : t.text || '')).filter(Boolean);
    } else if (typeof tags === 'string' && tags.trim()) {
      tagList = tags.split(/[,;\n]+/).map(t => t.trim()).filter(Boolean);
    }

    // ── 1. Điểm Tiêu đề / Caption (Tối đa 40 điểm) ─────────────────────────
    let titleScore = 0;

    // 1.1 Có caption
    if (captionLength > 0) {
      titleScore += 10;
      checklist.push({ label: 'Đã có Caption / Mô tả cho thước phim', ok: true, points: '+10đ', section: 'title' });
    } else {
      checklist.push({ label: 'Chưa nhập Caption cho thước phim', ok: false, points: '0/10đ', section: 'title' });
    }

    // 1.2 Độ dài tối ưu cho Reels (40 - 180 ký tự)
    if (captionLength >= 40 && captionLength <= 180) {
      titleScore += 15;
      checklist.push({ label: `Độ dài caption lý tưởng cho Reels (${captionLength} ký tự)`, ok: true, points: '+15đ', section: 'title' });
    } else if (captionLength > 0 && captionLength < 40) {
      titleScore += 7;
      checklist.push({ label: `Caption hơi ngắn (${captionLength}/40 ký tự lý tưởng)`, ok: false, points: '+7/15đ', section: 'title' });
    } else if (captionLength > 180 && captionLength <= 300) {
      titleScore += 10;
      checklist.push({ label: `Caption hơi dài với Reels (${captionLength} ký tự)`, ok: true, points: '+10/15đ', section: 'title' });
    } else if (captionLength > 300) {
      titleScore += 5;
      checklist.push({ label: `Caption quá dài với định dạng Reels (${captionLength} ký tự)`, ok: false, points: '+5/15đ', section: 'title' });
    } else {
      checklist.push({ label: 'Độ dài caption Reels lý tưởng từ 40 - 180 ký tự', ok: false, points: '0/15đ', section: 'title' });
    }

    // 1.3 Chứa từ khóa chính hoặc thực thể
    const lowerCaption = captionClean.toLowerCase();
    const matchedKw = (keywords || []).some(kw => kw && lowerCaption.includes(kw.toLowerCase()));
    if (matchedKw || (keywords.length === 0 && wordCount >= 5)) {
      titleScore += 10;
      checklist.push({ label: 'Caption bám sát từ khóa / nội dung chính', ok: true, points: '+10đ', section: 'title' });
    } else {
      checklist.push({ label: 'Nên lồng ghép từ khóa chính vào câu đầu caption', ok: false, points: '0/10đ', section: 'title' });
    }

    // 1.4 Hook / Cảm xúc / Tương tác
    const hasHook = /[?!🔥❤️⚡🎬👉🥺😱💥✨]|bạn|xem|sao|thế nào|không|nhất|cực|đỉnh/i.test(captionClean);
    if (hasHook && captionLength > 10) {
      titleScore += 5;
      checklist.push({ label: 'Có Hook / Emoji / Kích thích tương tác', ok: true, points: '+5đ', section: 'title' });
    } else {
      checklist.push({ label: 'Nên thêm emoji hoặc câu hỏi kích thích tương tác', ok: false, points: '0/5đ', section: 'title' });
    }

    // ── 2. Điểm Hashtags (Tối đa 35 điểm) ───────────────────────────────────
    let hashtagScore = 0;
    const tagCount = hashtags.length;

    if (tagCount >= 3 && tagCount <= 6) {
      hashtagScore += 25;
      checklist.push({ label: `Số lượng Hashtag tối ưu cho Reels (${tagCount} hashtags)`, ok: true, points: '+25đ', section: 'hashtags' });
    } else if (tagCount === 1 || tagCount === 2) {
      hashtagScore += 15;
      checklist.push({ label: `Nên thêm hashtag (${tagCount}/3-6 lý tưởng)`, ok: false, points: '+15/25đ', section: 'hashtags' });
    } else if (tagCount >= 7 && tagCount <= 10) {
      hashtagScore += 18;
      checklist.push({ label: `Hơi nhiều hashtag (${tagCount} hashtags)`, ok: true, points: '+18/25đ', section: 'hashtags' });
    } else if (tagCount > 10) {
      hashtagScore += 8;
      checklist.push({ label: `Quá nhiều hashtag dễ bị xem là spam (${tagCount} hashtags)`, ok: false, points: '+8/25đ', section: 'hashtags' });
    } else {
      checklist.push({ label: 'Chưa có Hashtag trong caption (Khuyên dùng 3-6 tag)', ok: false, points: '0/25đ', section: 'hashtags' });
    }

    // Có hashtag chuẩn Reels/Trending hoặc bám sát tên chủ đề
    const hasTrendingReelsTag = hashtags.some(h => /reels|trending|viral|fbreels|thướcphim/i.test(h));
    if (hasTrendingReelsTag || tagCount >= 3) {
      hashtagScore += 10;
      checklist.push({ label: 'Hashtag chuẩn định dạng xu hướng Reels', ok: true, points: '+10đ', section: 'hashtags' });
    } else if (tagCount > 0) {
      hashtagScore += 5;
      checklist.push({ label: 'Nên thêm hashtag #Reels hoặc #Trending', ok: false, points: '+5/10đ', section: 'hashtags' });
    } else {
      checklist.push({ label: 'Thêm hashtag xu hướng #Reels, #Trending', ok: false, points: '0/10đ', section: 'hashtags' });
    }

    // ── 3. Điểm Thẻ Từ Khóa Tags (Tối đa 25 điểm) ───────────────────────────
    let tagScore = 0;
    const countTags = tagList.length;

    if (countTags >= 3 && countTags <= 8) {
      tagScore += 20;
      checklist.push({ label: `Số lượng Thẻ từ khóa đầy đủ (${countTags} thẻ)`, ok: true, points: '+20đ', section: 'tags' });
    } else if (countTags === 1 || countTags === 2) {
      tagScore += 12;
      checklist.push({ label: `Nên thêm thẻ từ khóa (${countTags}/3-8 lý tưởng)`, ok: false, points: '+12/20đ', section: 'tags' });
    } else if (countTags > 8) {
      tagScore += 15;
      checklist.push({ label: `Số lượng thẻ từ khóa phong phú (${countTags} thẻ)`, ok: true, points: '+15/20đ', section: 'tags' });
    } else {
      checklist.push({ label: 'Chưa điền ô Thẻ từ khóa (3-8 thẻ tìm kiếm)', ok: false, points: '0/20đ', section: 'tags' });
    }

    if (countTags >= 2) {
      tagScore += 5;
      checklist.push({ label: 'Thẻ từ khóa giúp Facebook đề xuất đúng đối tượng', ok: true, points: '+5đ', section: 'tags' });
    } else {
      checklist.push({ label: 'Thêm thẻ từ khóa để Facebook phân phối chuẩn tệp', ok: false, points: '0/5đ', section: 'tags' });
    }

    // ── Tổng điểm & Xếp hạng ───────────────────────────────────────────────
    const overall = Math.min(100, Math.round(titleScore + hashtagScore + tagScore));

    let grade = 'F';
    if (overall >= 90) grade = 'S';
    else if (overall >= 80) grade = 'A';
    else if (overall >= 65) grade = 'B';
    else if (overall >= 50) grade = 'C';

    return {
      overall,
      grade,
      titleScore:   Math.min(100, Math.round((titleScore / 40) * 100)),
      hashtagScore: Math.min(100, Math.round((hashtagScore / 35) * 100)),
      tagScore:     Math.min(100, Math.round((tagScore / 25) * 100)),
      rawTitle:     titleScore,
      rawHashtags:  hashtagScore,
      rawTags:      tagScore,
      checklist
    };
  }

  return { score, extractHashtags };
})();
