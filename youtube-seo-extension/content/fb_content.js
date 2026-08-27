// ─── Facebook Reels SEO Assistant — Content Script v1.1 ───────────────────────
// Right panel · Auto-detect "Tạo thước phim" · Cross-Platform AI Sync từ YouTube

(function () {
  'use strict';

  // ── State ──────────────────────────────────────────────────────────────────
  const state = {
    suggestions: null,
    keywords: [],
    isAnalyzing: false,
    panelInjected: false,
    filename: '',
    videoScript: '',
    syncedFromYoutube: false,
    liveKey: ''
  };

  let _enabledFacebook = true;
  let _hideDebounceTimer = null;
  const HIDE_DEBOUNCE_MS = 5000;

  // ── Tìm chính xác ô "Mô tả" (Caption) của Facebook Reels ───────────────────
  function getFacebookCaptionElement() {
    // 1. Ưu tiên tìm Lexical Editor chính thức của Meta
    const lexical = document.querySelector('div[data-lexical-editor="true"][contenteditable="true"]');
    if (lexical && !lexical.closest('#fb-seo-right-panel')) return lexical;

    // 2. Tìm theo các thuộc tính đặc trưng của ô Mô tả Reels
    const editables = Array.from(document.querySelectorAll('div[contenteditable="true"], textarea'));
    for (const el of editables) {
      if (el.closest('#fb-seo-right-panel')) continue;
      if (el.closest('header, nav, [role="navigation"], [role="search"], [role="banner"]')) continue;

      const placeholder = el.getAttribute('aria-placeholder') || el.getAttribute('placeholder') || '';
      const ariaLabel = el.getAttribute('aria-label') || '';
      if (placeholder.includes('người xem biết') || placeholder.includes('thước phim') || ariaLabel.includes('Mô tả') || ariaLabel.includes('Describe')) {
        return el;
      }
    }

    // 3. Fallback tìm contenteditable đầu tiên trong form
    for (const el of editables) {
      if (el.closest('#fb-seo-right-panel')) continue;
      if (el.closest('header, nav, [role="navigation"], [role="search"], [role="banner"]')) continue;
      if (el.getAttribute('role') === 'combobox') continue;
      return el;
    }

    return null;
  }

  // ── Tìm chính xác ô "Thẻ" (Tags) của Facebook Reels ────────────────────────
  function getFacebookTagsElement() {
    const tagSelectors = [
      'input[placeholder*="Thêm từ khóa"]',
      'input[placeholder*="Add keyword"]',
      'input[aria-label*="Thẻ"]',
      'input[aria-label*="Tags"]',
      'input[placeholder*="từ khóa"]',
      'div[aria-placeholder*="Thêm từ khóa"]'
    ];

    for (const sel of tagSelectors) {
      const el = document.querySelector(sel);
      if (el && !el.closest('#fb-seo-right-panel') && !el.closest('header, nav, [role="navigation"]')) {
        return el;
      }
    }

    return null;
  }

  // ── Kiểm tra giao diện "Tạo thước phim" có đang mở không ──────────────────
  function isReelsCreationActive() {
    const bodyText = document.body?.innerText || '';

    const hasReelsText = bodyText.includes('Tạo thước phim') ||
                         bodyText.includes('Chi tiết về thước phim') ||
                         bodyText.includes('Create reel') ||
                         bodyText.includes('Reel details') ||
                         bodyText.includes('File phương tiện');

    const hasCaptionInput = getFacebookCaptionElement() !== null;

    if (hasReelsText || hasCaptionInput) {
      return true;
    }

    const url = window.location.href.toLowerCase();
    if (url.includes('/reel/create') || url.includes('/reels_composer') || url.includes('create_reel')) {
      return true;
    }

    return false;
  }

  // ── Nhận diện tên file hoặc tiêu đề video trên Facebook ───────────────────
  function detectFacebookVideoName() {
    const els = document.querySelectorAll('span, div, p');
    for (const el of els) {
      const text = el.textContent?.trim() || '';
      if (text.match(/\.(mp4|mov|avi|mkv|wmv|webm)$/i)) {
        return text;
      }
    }
    return '';
  }

  // ── Helper lấy giá trị input/contenteditable ───────────────────────────────
  function getFieldValue(el) {
    if (!el) return '';
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      return el.value || '';
    }
    if (el.isContentEditable || el.getAttribute('role') === 'textbox') {
      return el.textContent || el.innerText || '';
    }
    const child = el.querySelector('textarea, input, [contenteditable="true"]');
    return child ? getFieldValue(child) : '';
  }

  // ── State quản lý nội dung Caption & Hashtags đồng bộ ────────────────────
  state.currentTitle = '';
  state.currentHashtags = [];

  // ── Helper đặt/thay Tiêu đề vào ô Mô tả ─────────────────────────────────────
  // Chiến lược: Ctrl+A để Lexical tự update internal selection → paste để replace
  function setFacebookTitleOnly(titleText) {
    const el = getFacebookCaptionElement();
    if (!el) {
      navigator.clipboard.writeText(titleText).catch(() => {});
      showToast('✓ Đã copy tiêu đề! Hãy bấm Ctrl+V vào ô Mô tả', 'success');
      return false;
    }

    el.focus();
    try { el.click(); } catch (_) {}

    // 1. TEXTAREA / INPUT thông thường
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      const existingHashtags = (el.value.match(/#[^\s#]+/g) || []).join(' ');
      const newVal = existingHashtags ? `${titleText}\n\n${existingHashtags}` : titleText;
      if (setter) setter.call(el, newVal);
      else el.value = newVal;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: titleText }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      navigator.clipboard.writeText(newVal).catch(() => {});
      return true;
    }

    // 2. Lexical Editor
    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') {
      // Đọc hashtag hiện có để giữ lại sau khi replace tiêu đề
      const currentText = getFieldValue(el);
      const existingHashtags = (currentText.match(/#[^\s#]+/g) || []);

      try {
        const hasContent = currentText.trim().length > 0;

        if (hasContent) {
          // Bước 1: Ctrl+A → Lexical tự update internal selection (select all)
          el.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'a', code: 'KeyA', ctrlKey: true,
            bubbles: true, cancelable: true
          }));
          el.dispatchEvent(new KeyboardEvent('keyup', {
            key: 'a', code: 'KeyA', ctrlKey: true, bubbles: true
          }));
        }

        // Bước 2: Paste tiêu đề mới + giữ hashtag cũ (replace toàn bộ selection)
        const pasteContent = existingHashtags.length > 0
          ? `${titleText}\n\n${existingHashtags.join(' ')}`
          : titleText;

        const dt = new DataTransfer();
        dt.setData('text/plain', pasteContent);
        el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));

        navigator.clipboard.writeText(pasteContent).catch(() => {});
      } catch (err) {
        console.warn('[FB Reels SEO] Lỗi setTitle:', err);
        navigator.clipboard.writeText(titleText).catch(() => {});
        showToast('✓ Đã copy tiêu đề! Hãy bấm Ctrl+V vào ô Mô tả', 'info');
      }

      return true;
    }

    return false;
  }

  // ── Alias để tương thích với các hàm gọi setFacebookCaptionValue ───────────
  function setFacebookCaptionValue(value) {
    return setFacebookTitleOnly(value);
  }

  // ── Helper APPEND thêm text vào cuối ô Caption (KHÔNG xóa nội dung cũ) ─────
  function appendFacebookCaptionText(appendValue) {
    const el = getFacebookCaptionElement();
    if (!el) {
      navigator.clipboard.writeText(appendValue).catch(() => {});
      showToast('✓ Đã copy! Hãy bấm Ctrl+V vào ô Mô tả', 'success');
      return false;
    }

    el.focus();
    try { el.click(); } catch (_) {}

    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      const current = el.value;
      const updated = current ? `${current} ${appendValue}` : appendValue;
      if (setter) setter.call(el, updated);
      else el.value = updated;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: appendValue }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') {
      try {
        // Đặt cursor về cuối (collapse), KHÔNG bôi đen → paste sẽ append
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);

        const dt = new DataTransfer();
        dt.setData('text/plain', ' ' + appendValue);
        el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
      } catch (err) {
        console.warn('[FB Reels SEO] Lỗi append paste:', err);
      }
      return true;
    }

    return false;
  }

  // ── Đồng bộ Tiêu đề & Hashtags xuống ô Mô tả (cách dòng rõ ràng) ───────────
  function syncCaptionToFacebookEditor() {
    let fullCaption = '';

    const cleanTitle = (state.currentTitle || '').trim();
    const cleanHashtags = (state.currentHashtags || []).filter(Boolean);

    if (cleanTitle && cleanHashtags.length > 0) {
      // Cách 1 dòng trống (\n\n) giữa Tiêu đề và hàng Hashtag
      fullCaption = `${cleanTitle}\n\n${cleanHashtags.join(' ')}`;
    } else if (cleanTitle) {
      fullCaption = cleanTitle;
    } else if (cleanHashtags.length > 0) {
      fullCaption = cleanHashtags.join(' ');
    }

    if (fullCaption) {
      setFacebookCaptionValue(fullCaption);
      setTimeout(updateScores, 300);
    }
  }

  // ── Helper điền Thẻ (Tag) và bấm Enter để tạo chip trên Facebook ──────────
  function addFacebookTag(tagText) {
    const cleanTag = (tagText || '').replace(/^[,\s#]+|[,\s]+$/g, '').trim();
    if (!cleanTag) return;

    const input = getFacebookTagsElement();
    if (!input) {
      showToast('Không tìm thấy ô nhập Thẻ trên Facebook', 'error');
      return;
    }

    input.focus();

    if (input.tagName === 'INPUT' || input.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(input, cleanTag);
      else input.value = cleanTag;

      input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: cleanTag }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      setFacebookCaptionValue(cleanTag);
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    }

    showToast(`✓ Đã thêm Thẻ: "${cleanTag}"`);
    setTimeout(updateScores, 300);
  }

  // ── Helper thêm 1 Hashtag (#tag) vào cuối ô Mô tả (chỉ append hashtag) ────
  function addFacebookHashtag(tagText) {
    const clean = (tagText || '').replace(/^[,\s#]+|[,\s]+$/g, '').replace(/\s+/g, '');
    if (!clean) return;

    const hashtag = '#' + clean;

    // Kiểm tra đã có hashtag này chưa (dựa theo nội dung ô Mô tả hiện tại)
    const captionEl = getFacebookCaptionElement();
    const currentText = captionEl ? getFieldValue(captionEl) : '';

    if (currentText.toLowerCase().includes(hashtag.toLowerCase())) {
      showToast(`Hashtag ${hashtag} đã có trong Mô tả`, 'warning');
      return;
    }

    // Chỉ APPEND hashtag vào cuối — KHÔNG viết lại tiêu đề
    appendFacebookCaptionText(hashtag);
    showToast(`✓ Đã thêm Hashtag: ${hashtag}`);
    setTimeout(updateScores, 300);
  }

  // ── Toast Notification ─────────────────────────────────────────────────────
  function showToast(msg, type = 'info') {
    const existing = document.querySelector('.fb-seo-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'fb-seo-toast';
    toast.textContent = msg;

    if (type === 'error') {
      toast.style.borderColor = 'rgba(239,68,68,0.6)';
      toast.style.background = 'rgba(30,10,10,0.95)';
      toast.style.color = '#fca5a5';
    } else if (type === 'warning') {
      toast.style.borderColor = 'rgba(245,158,11,0.6)';
      toast.style.background = 'rgba(30,25,10,0.95)';
      toast.style.color = '#fef08a';
    } else if (type === 'success') {
      toast.style.borderColor = 'rgba(16,185,129,0.6)';
      toast.style.background = 'rgba(10,30,20,0.95)';
      toast.style.color = '#6ee7b7';
    }

    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2600);
  }

  function escapeHtml(s) { return (s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function escapeAttr(s) { return (s||'').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

  function scoreColor(score) {
    if (score >= 85) return '#10b981';
    if (score >= 70) return '#3b82f6';
    if (score >= 50) return '#f59e0b';
    return '#ef4444';
  }

  // ── Ring SVG Constants ────────────────────────────────────────────────────
  const RING_R        = 15;   // radius for 40px svg
  const RING_CIRC     = 2 * Math.PI * RING_R; // ~94.2
  const RING_BIG_R    = 26;   // radius for 64px svg
  const RING_BIG_CIRC = 2 * Math.PI * RING_BIG_R; // ~163.36

  // ── Inject Right Panel ────────────────────────────────────────────────────
  function injectRightPanel() {
    if (document.getElementById('fb-seo-right-panel')) return;
    state.panelInjected = true;

    const panel = document.createElement('div');
    panel.id = 'fb-seo-right-panel';

    panel.innerHTML = `
      <!-- Resizer Handle (Cạnh trái) -->
      <div class="panel-resizer" id="fb-panel-resizer"></div>

      <!-- Header -->
      <div class="panel-header">
        <div class="logo-group">
          <span class="logo-icon">⚡</span>
          <span class="logo-text">FB Reels SEO</span>
          <span class="logo-platform-badge">Facebook</span>
        </div>
        <button class="panel-toggle" id="fb-panel-toggle" title="Thu gọn">›</button>
      </div>

      <!-- Body -->
      <div class="panel-body" id="fb-panel-body">

        <!-- Cross-Platform Sync Banner (Hiển thị khi có dữ liệu từ YouTube) -->
        <div id="fb-sync-banner" class="sync-banner" style="display: none;">
          <div class="sync-banner-info">
            <span style="font-size: 14px;">⚡</span>
            <div style="min-width: 0;">
              <div class="sync-banner-title" id="fb-sync-title">Đã nạp từ YouTube</div>
              <div class="sync-banner-sub" id="fb-sync-sub">Tiết kiệm 100% lượt gọi AI</div>
            </div>
          </div>
          <button class="sync-apply-btn" id="fb-sync-apply-btn">Áp dụng ngay</button>
        </div>

        <!-- Score + Rings Row (3 rings con: Tiêu đề, Hashtag, Thẻ) -->
        <div class="score-rings-row">
          <!-- Big Overall Score Ring -->
          <div class="big-score-ring" id="ring-big-overall">
            <svg viewBox="0 0 64 64" class="big-ring-svg">
              <circle class="ring-track" cx="32" cy="32" r="${RING_BIG_R}"/>
              <circle class="ring-progress" cx="32" cy="32" r="${RING_BIG_R}"
                stroke-dasharray="${RING_BIG_CIRC}"
                stroke-dashoffset="${RING_BIG_CIRC}"/>
            </svg>
            <div class="big-ring-center">
              <div class="big-score-val" id="fb-score-val">0</div>
              <div class="big-score-lbl">SEO</div>
              <div class="big-score-grade" id="fb-grade">F</div>
            </div>
          </div>

          <div class="score-divider"></div>

          <!-- 3 small rings in 1 row: Tiêu đề, Hashtag, Thẻ -->
          <div class="rings-grid-3">
            <div class="ring-item" id="fb-ring-title">
              <div class="ring-circle-box">
                <svg viewBox="0 0 40 40" class="ring-svg">
                  <circle class="ring-track" cx="20" cy="20" r="${RING_R}"/>
                  <circle class="ring-progress" cx="20" cy="20" r="${RING_R}"
                    stroke-dasharray="${RING_CIRC}"
                    stroke-dashoffset="${RING_CIRC}"/>
                </svg>
                <div class="ring-center"><div class="ring-value">0%</div></div>
              </div>
              <div class="ring-label">Tiêu đề</div>
            </div>

            <div class="ring-item" id="fb-ring-hashtags">
              <div class="ring-circle-box">
                <svg viewBox="0 0 40 40" class="ring-svg">
                  <circle class="ring-track" cx="20" cy="20" r="${RING_R}"/>
                  <circle class="ring-progress" cx="20" cy="20" r="${RING_R}"
                    stroke-dasharray="${RING_CIRC}"
                    stroke-dashoffset="${RING_CIRC}"/>
                </svg>
                <div class="ring-center"><div class="ring-value">0%</div></div>
              </div>
              <div class="ring-label">Hashtag</div>
            </div>

            <div class="ring-item" id="fb-ring-tags">
              <div class="ring-circle-box">
                <svg viewBox="0 0 40 40" class="ring-svg">
                  <circle class="ring-track" cx="20" cy="20" r="${RING_R}"/>
                  <circle class="ring-progress" cx="20" cy="20" r="${RING_R}"
                    stroke-dasharray="${RING_CIRC}"
                    stroke-dashoffset="${RING_CIRC}"/>
                </svg>
                <div class="ring-center"><div class="ring-value">0%</div></div>
              </div>
              <div class="ring-label">Thẻ</div>
            </div>
          </div>
        </div>

        <!-- Analyze & Controls Section -->
        <div class="analyze-section">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <div id="fb-detected-badge" style="font-size: 10px; color: var(--fb-seo-success); display: none; background: rgba(16,185,129,0.1); padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(16,185,129,0.2);">
              🎬 Đã nhận diện video
            </div>
          </div>
          <div id="fb-detected-filename" style="font-size: 11px; color: var(--fb-seo-dim); margin-bottom: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: none;"></div>

          <button class="script-input-btn" id="fb-script-btn">
            <span id="fb-script-icon">📝</span>
            <span id="fb-script-text">Thêm Kịch bản / Nội dung Thước phim</span>
          </button>

          <!-- Inline Script Box -->
          <div id="fb-inline-script" class="inline-script-box" style="display: none;">
            <div style="font-size: 10px; color: var(--fb-seo-dim); margin-bottom: 4px;">
              Dán nội dung / kịch bản thước phim để AI tối ưu chính xác:
            </div>
            <textarea id="fb-script-textarea" class="inline-script-textarea" placeholder="Dán nội dung hoặc kịch bản video vào đây..."></textarea>
            <div style="display: flex; gap: 4px; margin-top: 6px; justify-content: flex-end;">
              <button class="apply-btn" id="fb-paste-script-btn" style="flex: 1; font-size: 10px; padding: 4px;">📋 Dán Clipboard</button>
              <button class="apply-btn" id="fb-clear-script-btn" style="background:rgba(239,68,68,0.15); color:#fca5a5; border-color:rgba(239,68,68,0.3); font-size:10px; padding:4px;">Xóa</button>
              <button class="apply-btn" id="fb-save-script-btn" style="background:var(--fb-seo-accent); color:white; font-size:10px; padding:4px 8px;">Lưu</button>
            </div>
          </div>

          <!-- Thể loại & Tone -->
          <div class="select-row">
            <select id="fb-category-select" title="Chọn thể loại thước phim">
              <option value="">🎮 Thể loại: Tự động</option>
              <option value="Gaming / Esport">🎮 Gaming / Esport</option>
              <option value="Highlight / Gameplay">⚡ Highlight</option>
              <option value="Tình cảm / Gia đình / Vlog">❤️ Tình cảm / Gia đình</option>
              <option value="Giải trí / Hài hước">🎬 Giải trí / Hài</option>
              <option value="Âm nhạc / Ca nhạc">🎵 Âm nhạc</option>
              <option value="Giáo dục / Hướng dẫn">📚 Hướng dẫn / Mẹo</option>
              <option value="Tin tức / Sự kiện">📰 Tin tức / Sự kiện</option>
            </select>

            <select id="fb-tone-select" title="Chọn giọng điệu AI">
              <option value="">🎭 Tone: Mặc định</option>
              <option value="Hài hước, giải trí">😂 Hài hước</option>
              <option value="Kịch tính, gay cấn">🔥 Kịch tính</option>
              <option value="Cảm động, sâu lắng">🥺 Cảm động</option>
              <option value="Kích thích tương tác">💬 Tương tác</option>
            </select>
          </div>

          <button class="analyze-btn" id="fb-analyze-btn">
            <span id="fb-analyze-btn-text">🤖 Phân tích & Gợi ý AI</span>
          </button>
        </div>

        <!-- Tabs Bar (Gọn gàng cho Facebook Reels) -->
        <div class="seo-tabs">
          <button class="seo-tab active" data-tab="titles">Tiêu đề</button>
          <button class="seo-tab" data-tab="hashtags">Hashtag</button>
          <button class="seo-tab" data-tab="tags">Thẻ</button>
          <button class="seo-tab" data-tab="score">Điểm</button>
          <button class="seo-tab" data-tab="time">Time</button>
        </div>

        <!-- Tab 1: Tiêu đề / Caption Reels -->
        <div class="seo-tab-content active" id="fb-tab-titles">
          <div class="section-header">
            <div class="section-label"><span class="iq-badge">IQ</span> Caption / Tiêu đề Reels</div>
            <button class="refresh-btn" id="fb-refresh-titles" title="Tạo lại">↻</button>
          </div>
          <div id="fb-title-suggestions" class="suggestions-list">
            <div class="empty-state">Nhấn <strong>Phân tích AI</strong> hoặc nạp dữ liệu từ YouTube để nhận gợi ý caption</div>
          </div>
        </div>

        <!-- Tab 2: Hashtag Reels -->
        <div class="seo-tab-content" id="fb-tab-hashtags">
          <div class="section-header">
            <div class="section-label"><span class="iq-badge">IQ</span> Hashtag xu hướng Reels</div>
            <button class="refresh-btn" id="fb-refresh-hashtags" title="Tạo lại">↻</button>
          </div>
          <div id="fb-hashtags-suggestions" class="suggestions-list">
            <div class="empty-state">Nhấn <strong>Phân tích AI</strong> để nhận gợi ý Hashtag</div>
          </div>
        </div>

        <!-- Tab 3: Thẻ từ khóa (Tags) -->
        <div class="seo-tab-content" id="fb-tab-tags">
          <div class="section-header">
            <div class="section-label"><span class="iq-badge">IQ</span> Thẻ từ khóa tìm kiếm</div>
            <button class="refresh-btn" id="fb-refresh-tags" title="Tạo lại">↻</button>
          </div>
          <div id="fb-tags-suggestions" class="suggestions-list">
            <div class="empty-state">Nhấn <strong>Phân tích AI</strong> để nhận gợi ý Thẻ từ khóa</div>
          </div>
        </div>

        <!-- Tab 4: Điểm SEO Facebook Reels -->
        <div class="seo-tab-content" id="fb-tab-score">
          <div class="score-subsection-label">📝 Tiêu đề / Caption (Tối đa 40đ)</div>
          <div id="fb-checklist-title" class="checklist"></div>
          <div class="score-subsection-label">#️⃣ Hashtag Reels (Tối đa 35đ)</div>
          <div id="fb-checklist-hashtags" class="checklist"></div>
          <div class="score-subsection-label">🏷 Thẻ từ khóa (Tối đa 25đ)</div>
          <div id="fb-checklist-tags" class="checklist"></div>
        </div>

        <!-- Tab 5: Lịch đăng bài tối ưu -->
        <div class="seo-tab-content" id="fb-tab-time">
          <div class="section-header">
            <div class="section-label"><span class="iq-badge">IQ</span> Giờ vàng đăng Facebook Reels</div>
            <button class="refresh-btn" id="fb-refresh-schedule" title="Tạo lại giờ đăng">↻</button>
          </div>
          <div id="fb-schedule-content" class="suggestions-list">
            <div class="empty-state" style="padding: 16px 8px;">
              <div style="font-size: 22px; margin-bottom: 8px;">📅</div>
              <div>Nhấn Phân tích AI để nhận gợi ý giờ đăng</div>
            </div>
          </div>
        </div>

      </div><!-- /panel-body -->
    `;

    document.body.appendChild(panel);
    bindRightPanelEvents();
    checkAndSyncFromYoutube();
  }

  // ── Đồng bộ kết quả từ YouTube (Cross-Platform AI Sharing) ────────────────
  function checkAndSyncFromYoutube() {
    try {
      chrome.storage.local.get(['latest_ai_session'], (res) => {
        const session = res?.latest_ai_session;
        // Kiểm tra nếu có kịch bản hoặc có session hợp lệ
        if (!session) return;

        const ageHours = (Date.now() - (session.timestamp || 0)) / (1000 * 60 * 60);
        if (ageHours > 4) return;

        console.log('[FB Reels SEO] Phát hiện phiên AI từ YouTube:', session);

        const banner = document.getElementById('fb-sync-banner');
        const titleEl = document.getElementById('fb-sync-title');
        const subEl = document.getElementById('fb-sync-sub');
        if (banner) {
          banner.style.display = 'flex';
          if (titleEl) titleEl.textContent = `✦ Đã tìm thấy dữ liệu từ YouTube ${session.filename ? `(${session.filename})` : ''}`;
          if (subEl) subEl.textContent = 'Bấm dùng ngay để nạp Kịch bản video';
        }

        // Chỉ lưu tạm dữ liệu, CHƯA áp dụng (đợi user bấm nút)
        state.youtubeSessionData = session;
      });
    } catch (_) {}
  }

  // ── Render Lịch Đăng (PostingAdvisor) ──────────────────────────────────────
  function updateAdviceIfPossible() {
    if (typeof PostingAdvisor !== 'undefined') {
      try {
        const currentTitle = getFieldValue(getFacebookCaptionElement());
        const advice = PostingAdvisor.getAdvice(
          state.suggestions,
          state.filename || '',
          currentTitle || '',
          state.videoScript || '',
          state.scheduleDayOffset || 0,
          document.getElementById('fb-category-select')?.value || ''
        );
        renderScheduleAdvice(advice);
      } catch(e) {
        console.warn('[FB SEO] Advice update error:', e);
      }
    }
  }

  function renderScheduleAdvice(advice) {
    const el = document.getElementById('fb-schedule-content');
    if (!el) return;

    if (!advice || !advice.available) {
      el.innerHTML = `
        <div class="empty-state" style="padding: 16px 8px;">
          <div style="font-size: 22px; margin-bottom: 8px;">📅</div>
          <div>${escapeHtml(advice?.reason || 'Nhấn Phân tích AI để nhận gợi ý giờ đăng')}</div>
        </div>`;
      return;
    }

    const dayPickerHtml = advice.weekDays ? `
      <div style="margin-bottom:10px;">
        <div style="font-size:9px;color:var(--fb-seo-dim);margin-bottom:5px;font-weight:600;">📆 Chọn ngày xem lịch đăng:</div>
        <div style="display:flex;gap:3px;flex-wrap:wrap;">
          ${advice.weekDays.map(d => `
            <button
              data-day-offset="${d.offset}"
              class="schedule-day-btn${d.offset === advice.selectedDayOffset ? ' active' : ''}${d.isBest ? ' best-day' : ''}"
              title="${escapeHtml(d.name)}${d.isBest ? ' ★ Ngày tốt' : ''}"
            >${escapeHtml(d.shortName)}${d.isBest ? '★' : ''}</button>
          `).join('')}
        </div>
      </div>` : '';

    const intentBadge = `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding:8px 10px;background:rgba(0,0,0,0.3);border-radius:8px;border:1px solid ${escapeHtml(advice.intentColor)}33;">
        <span style="font-size:18px">${advice.intentEmoji}</span>
        <div style="flex:1">
          <div style="font-size:11px;font-weight:700;color:${escapeHtml(advice.intentColor)}">${escapeHtml(advice.intentLabel)}</div>
          <div style="font-size:9px;color:var(--fb-seo-dim);margin-top:1px">
            ✦ Xác định dựa trên thể loại / phân tích
          </div>
        </div>
        <div style="font-size:9px;background:${escapeHtml(advice.intentColor)}22;color:${escapeHtml(advice.intentColor)};padding:2px 6px;border-radius:4px;border:1px solid ${escapeHtml(advice.intentColor)}44;font-weight:600">${escapeHtml(advice.intent)}</div>
      </div>`;

    const noSlotMsg = advice.isToday
      ? 'Tất cả slot hôm nay đã qua — chọn ngày khác'
      : `Không có slot phù hợp cho ${escapeHtml(advice.targetDayName)}`;

    const availableSlots = advice.slots.filter(s => !s.isPast);
    const passedSlots    = advice.slots.filter(s =>  s.isPast);

    const slotsHtml = (
      availableSlots.length === 0
        ? `<div style="font-size:11px;color:var(--fb-seo-dim);text-align:center;padding:10px 0;">${noSlotMsg}</div>`
        : availableSlots.map(s => `
          <div style="display:flex;align-items:center;gap:8px;padding:8px 10px;
               background:${s.isBest ? 'rgba(16,185,129,0.08)' : 'rgba(255,255,255,0.03)'};
               border:1px solid ${s.isBest ? 'rgba(16,185,129,0.3)' : 'var(--fb-seo-border)'};
               border-radius:8px;margin-bottom:6px;">
            <div style="text-align:center;min-width:46px">
              <div style="font-size:17px;font-weight:800;color:${s.isBest ? '#10b981' : '#f1f5f9'};line-height:1">${escapeHtml(s.time)}</div>
              <div style="font-size:8px;color:#10b981;margin-top:2px;font-weight:600;">Nên đăng</div>
            </div>
            <div style="flex:1;min-width:0">
              <div style="font-size:9px;color:var(--fb-seo-dim);margin-top:2px">⏳ Kịp khung giờ tương tác cao lúc <strong style="color:#f59e0b">${escapeHtml(s.peakTime)}</strong></div>
              ${!advice.isToday ? '' : `<div style="font-size:9px;color:var(--fb-seo-dim);margin-top:1px">🕐 Còn ${escapeHtml(s.countdown)}</div>`}
            </div>
          </div>`).join('')
    );

    const metaHtml = `
      <div style="margin-top:8px;padding:8px 10px;background:rgba(0,0,0,0.2);border-radius:8px;border:1px solid var(--fb-seo-border)">
        <div style="font-size:10px;color:var(--fb-seo-dim);margin-bottom:4px;font-weight:600;">📊 Thống kê theo thể loại</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:9px;color:var(--fb-seo-dim);">
          <div>📅 Ngày tốt: <span style="color:var(--fb-seo-text)">${escapeHtml(advice.bestDays.join(', '))}</span></div>
          <div>📈 Viral Rate: <span style="color:var(--fb-seo-text)">${escapeHtml(advice.retentionExpect)}</span></div>
          <div>🔔 Tần suất: <span style="color:var(--fb-seo-text)">${escapeHtml(advice.frequency)}</span></div>
          <div>⏰ Peak: <span style="color:var(--fb-seo-text)">${escapeHtml(advice.goldenHoursDisplay)}</span></div>
        </div>
        <div style="margin-top:6px;font-size:9px;color:var(--fb-seo-dim);border-top:1px solid var(--fb-seo-border);padding-top:5px;">💡 ${escapeHtml(advice.reasoning)}</div>
      </div>
      <div style="margin-top:6px;font-size:9px;color:var(--fb-seo-dim);text-align:center;opacity:0.7">
        📘 Phân tích từ hành vi người xem Facebook
      </div>`;

    el.innerHTML = dayPickerHtml + intentBadge +
      `<div style="font-size:10px;color:var(--fb-seo-dim);margin-bottom:6px;font-weight:600;">
        ⏱ Gợi ý giờ đăng Reels <span style="font-weight:400;font-size:9px;">(Đăng trước giờ vàng 30p - 1h)</span>
      </div>` +
      slotsHtml + metaHtml;

    el.querySelectorAll('.schedule-day-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const offset = parseInt(btn.dataset.dayOffset, 10);
        if (isNaN(offset)) return;
        state.scheduleDayOffset = offset;
        updateAdviceIfPossible();
      });
    });
  }

  // ── Bind Events cho Right Panel ───────────────────────────────────────────
  function bindRightPanelEvents() {
    const panel = document.getElementById('fb-seo-right-panel');
    if (!panel) return;

    // Toggle Collapse
    document.getElementById('fb-panel-toggle')?.addEventListener('click', () => {
      const collapsed = panel.classList.toggle('collapsed');
      document.getElementById('fb-panel-toggle').textContent = collapsed ? '‹' : '›';
    });

    // Resizer Logic
    const resizer = document.getElementById('fb-panel-resizer');
    if (resizer && panel) {
      let isResizing = false;
      let startX, startWidth;

      resizer.addEventListener('mousedown', (e) => {
        isResizing = true;
        startX = e.clientX;
        startWidth = parseInt(document.defaultView.getComputedStyle(panel).width, 10);
        panel.classList.add('dragging');
        e.preventDefault();
      });

      document.addEventListener('mousemove', (e) => {
        if (!isResizing) return;
        let newWidth = startWidth + (startX - e.clientX);
        if (newWidth < 260) newWidth = 260;
        if (newWidth > 750) newWidth = 750;
        panel.style.setProperty('--fb-seo-w', `${newWidth}px`);
      });

      document.addEventListener('mouseup', () => {
        if (isResizing) {
          isResizing = false;
          panel.classList.remove('dragging');
        }
      });
    }

    // Toggle Script Box
    const scriptBtn = document.getElementById('fb-script-btn');
    const inlineScript = document.getElementById('fb-inline-script');
    const scriptTextarea = document.getElementById('fb-script-textarea');

    scriptBtn?.addEventListener('click', () => {
      if (inlineScript) {
        const isHidden = inlineScript.style.display === 'none';
        inlineScript.style.display = isHidden ? 'block' : 'none';
        if (isHidden && scriptTextarea) {
          scriptTextarea.value = state.videoScript || '';
          setTimeout(() => scriptTextarea.focus(), 50);
        }
      }
    });

    // Dán Clipboard Script
    document.getElementById('fb-paste-script-btn')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          if (scriptTextarea) scriptTextarea.value = text.trim();
          showToast('✓ Đã dán kịch bản từ Clipboard!');
        } else {
          showToast('Clipboard trống! Hãy copy kịch bản trước.', 'warning');
        }
      } catch (_) {
        showToast('Hãy bấm Ctrl+V để dán trực tiếp', 'warning');
      }
    });

    // Lưu Script
    document.getElementById('fb-save-script-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      state.videoScript = scriptTextarea?.value?.trim() || '';
      updateScriptButtonUI();
      if (inlineScript) inlineScript.style.display = 'none';
      showToast(state.videoScript ? '✓ Đã lưu kịch bản thước phim' : 'Đã xóa kịch bản');
    });

    // Xóa Script
    document.getElementById('fb-clear-script-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (scriptTextarea) scriptTextarea.value = '';
      state.videoScript = '';
      updateScriptButtonUI();
      showToast('Đã xóa kịch bản');
    });

    // Nút Sync Apply trên Banner
    document.getElementById('fb-sync-apply-btn')?.addEventListener('click', () => {
      if (state.youtubeSessionData) {
        const session = state.youtubeSessionData;

        // Chỉ đồng bộ Kịch bản (Context) và Thể loại, KHÔNG lấy Titles/Hashtags của YouTube
        state.videoScript = session.videoScript || '';
        state.filename = session.filename || '';

        const scriptTextarea = document.getElementById('fb-script-textarea');
        if (scriptTextarea && state.videoScript) {
          scriptTextarea.value = state.videoScript;
          updateScriptButtonUI();

          // Tự động mở hộp nhập kịch bản
          const inlineScript = document.getElementById('fb-inline-script');
          if (inlineScript) inlineScript.style.display = 'block';
        }

        if (session.category) {
          const catSelect = document.getElementById('fb-category-select');
          if (catSelect) catSelect.value = session.category;
        }

        // Ẩn banner sau khi áp dụng
        const banner = document.getElementById('fb-sync-banner');
        if (banner) banner.style.display = 'none';

        showToast('✓ Đã nạp Kịch bản từ YouTube. Hãy nhấn Phân tích AI để tạo Caption Facebook!', 'success');
        
        // Scroll nhẹ lên chỗ Phân tích AI
        const analyzeBtn = document.getElementById('fb-analyze-btn');
        if (analyzeBtn) analyzeBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });

    // Analyze button
    document.getElementById('fb-analyze-btn')?.addEventListener('click', () => runFacebookAnalysis(false));

    // Refresh buttons
    document.getElementById('fb-refresh-titles')?.addEventListener('click', () => runFacebookAnalysis(true));
    document.getElementById('fb-refresh-hashtags')?.addEventListener('click', () => runFacebookAnalysis(true));
    document.getElementById('fb-refresh-tags')?.addEventListener('click', () => runFacebookAnalysis(true));
    document.getElementById('fb-refresh-schedule')?.addEventListener('click', () => {
      state.scheduleDayOffset = 0;
      updateAdviceIfPossible();
      showToast('Đã làm mới gợi ý giờ đăng', 'success');
    });

    // Tabs switching
    panel.addEventListener('click', (e) => {
      const tab = e.target.closest('.seo-tab');
      if (tab) {
        panel.querySelectorAll('.seo-tab').forEach(t => t.classList.remove('active'));
        panel.querySelectorAll('.seo-tab-content').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById(`fb-tab-${tab.dataset.tab}`)?.classList.add('active');
        
        // Nếu qua tab Time thì tính toán giờ
        if (tab.dataset.tab === 'time') {
          updateAdviceIfPossible();
        }
        return;
      }

      // Apply single title to caption — CHỈ thêm tiêu đề, KHÔNG thêm hashtag
      const applyTitleBtn = e.target.closest('.apply-title-btn');
      if (applyTitleBtn) {
        const val = (applyTitleBtn.dataset.value || '').trim();
        if (!val) return;

        const captionEl = getFacebookCaptionElement();
        const currentText = captionEl ? getFieldValue(captionEl).trim() : '';

        // Lấy phần hashtag đang có trong ô (giữ nguyên)
        const existingHashtags = (currentText.match(/#[^\s#]+/g) || []);
        // Phần text thuần (không phải hashtag) đang có
        const existingPlainText = currentText.replace(/#[^\s#]+/g, '').trim();

        let newCaption;
        if (existingHashtags.length > 0) {
          // Đã có hashtag → thay tiêu đề nhưng giữ hashtag cũ
          newCaption = `${val}\n\n${existingHashtags.join(' ')}`;
        } else {
          // Chưa có gì hoặc chỉ có text → chỉ đặt tiêu đề
          newCaption = val;
        }

        setFacebookCaptionValue(newCaption);
        navigator.clipboard.writeText(newCaption).catch(() => {});
        showToast('✓ Đã điền Tiêu đề vào ô Mô tả của Thước phim');
        return;
      }

      // Copy single item
      const copyBtn = e.target.closest('[data-copy-text]');
      if (copyBtn) {
        const text = copyBtn.dataset.copyText;
        if (text) {
          navigator.clipboard.writeText(text).then(() => {
            showToast(`✓ Đã copy: "${text}"`);
            const orig = copyBtn.textContent;
            copyBtn.textContent = '✓';
            setTimeout(() => { copyBtn.textContent = orig; }, 1200);
          });
        }
        return;
      }

      // Add single hashtag
      const hashtagAdd = e.target.closest('.hashtag-add-btn');
      if (hashtagAdd) {
        addFacebookHashtag(hashtagAdd.dataset.tag);
        return;
      }

      // Add all hashtags - CHỈ append vào cuối, KHÔNG viết lại tiêu đề
      if (e.target.id === 'fb-add-all-hashtags-btn') {
        const list = state.suggestions?.hashtags || [];
        if (!list.length) return;

        const allTags = Array.from(new Set(
          list.map(t => '#' + (t.text || t).replace(/^[,\s#]+|[,\s]+$/g, '').replace(/\s+/g, ''))
        )).filter(t => t.length > 1);

        // Lọc bỏ những hashtag đã có sẵn trong ô Mô tả
        const captionEl = getFacebookCaptionElement();
        const currentText = captionEl ? getFieldValue(captionEl) : '';
        const newTags = allTags.filter(tag => !currentText.toLowerCase().includes(tag.toLowerCase()));

        if (newTags.length === 0) {
          showToast('Tất cả Hashtags đã có trong Mô tả', 'warning');
          return;
        }

        // Chỉ append hàng hashtag vào cuối — KHÔNG viết lại tiêu đề
        appendFacebookCaptionText(newTags.join(' '));
        showToast(`✓ Đã thêm ${newTags.length} Hashtags vào ô Mô tả!`);
        return;
      }

      // Add single tag to Tags input
      const tagAdd = e.target.closest('.tag-add-btn');
      if (tagAdd) {
        addFacebookTag(tagAdd.dataset.tag);
        return;
      }

      // Add all tags to Tags input
      if (e.target.id === 'fb-add-all-tags-btn') {
        const tags = state.suggestions?.tags || [];
        if (!tags.length) return;
        tags.forEach((t, i) => {
          setTimeout(() => addFacebookTag(t.text || t), i * 150);
        });
        showToast(`✓ Đang thêm ${tags.length} Thẻ từ khóa...`);
        return;
      }
    });

    // Theo dõi thay đổi DOM để cập nhật điểm real-time
    setInterval(() => {
      if (state.panelInjected && document.getElementById('fb-seo-right-panel')) {
        updateScores();
      }
    }, 1200);
  }

  function updateScriptButtonUI() {
    const btn = document.getElementById('fb-script-btn');
    const icon = document.getElementById('fb-script-icon');
    const text = document.getElementById('fb-script-text');
    if (!btn || !icon || !text) return;

    if (state.videoScript.trim()) {
      const words = state.videoScript.trim().split(/\s+/).length;
      btn.classList.add('has-script');
      icon.textContent = '✅';
      text.textContent = `Đã lưu kịch bản (${words} từ)`;
    } else {
      btn.classList.remove('has-script');
      icon.textContent = '📝';
      text.textContent = 'Thêm Kịch bản / Nội dung Thước phim';
    }
  }

  // ── Render Suggestions ─────────────────────────────────────────────────────
  function renderSuggestions(data) {
    if (!data) return;
    state.suggestions = data;
    state.keywords = data.keywords || [];

    // 1. Render Titles / Captions
    const titlesEl = document.getElementById('fb-title-suggestions');
    if (titlesEl && data.titles) {
      titlesEl.innerHTML = data.titles.map(t => `
        <div class="suggestion-item">
          <div class="suggestion-text-wrap">
            <div class="suggestion-text">${escapeHtml(t.text)}</div>
            ${t.reason ? `<div class="suggestion-reason">${escapeHtml(t.reason)}</div>` : ''}
          </div>
          <div class="score-badge" style="color:${scoreColor(t.score)}">${t.score}</div>
          <button class="apply-btn apply-title-btn" data-value="${escapeAttr(t.text)}">Dùng</button>
        </div>
      `).join('');
    }

    // 2. Render Hashtags
    const hashtagsEl = document.getElementById('fb-hashtags-suggestions');
    if (hashtagsEl && data.hashtags) {
      hashtagsEl.innerHTML = `
        <div class="tags-grid">
          ${data.hashtags.map(h => {
            const txt = (h.text || h).replace(/^[,\s#]+|[,\s]+$/g, '').replace(/\s+/g, '');
            return `
            <div class="tag-chip">
              <span class="tag-score" style="color:${scoreColor(h.score || 90)}">${h.score || 90}</span>
              <span class="tag-name">#${escapeHtml(txt)}</span>
              <button class="tag-copy-btn" data-copy-text="#${escapeAttr(txt)}" title="Copy hashtag">📋</button>
              <button class="hashtag-add-btn" data-tag="${escapeAttr(txt)}">+</button>
            </div>
            `;
          }).join('')}
        </div>
        <button class="apply-btn full-width" id="fb-add-all-hashtags-btn">Thêm tất cả Hashtags vào ô Mô tả</button>
      `;
    }

    // 3. Render Tags (Thẻ từ khóa)
    const tagsEl = document.getElementById('fb-tags-suggestions');
    if (tagsEl && data.tags) {
      tagsEl.innerHTML = `
        <div class="tags-grid">
          ${data.tags.map(t => {
            const txt = t.text || t;
            return `
            <div class="tag-chip">
              <span class="tag-score" style="color:${scoreColor(t.score || 90)}">${t.score || 90}</span>
              <span class="tag-name">${escapeHtml(txt)}</span>
              <button class="tag-copy-btn" data-copy-text="${escapeAttr(txt)}" title="Copy thẻ này">📋</button>
              <button class="tag-add-btn" data-tag="${escapeAttr(txt)}">+</button>
            </div>
            `;
          }).join('')}
        </div>
        <button class="apply-btn full-width" id="fb-add-all-tags-btn">Thêm tất cả vào ô Thẻ của Facebook</button>
      `;
    }

    updateScores();
  }

  // ── Run AI Analysis cho Facebook Reels ─────────────────────────────────────
  async function runFacebookAnalysis(isRefresh = false) {
    if (state.isAnalyzing) return;
    state.isAnalyzing = true;

    const btn = document.getElementById('fb-analyze-btn');
    const btnText = document.getElementById('fb-analyze-btn-text');
    if (btn) btn.classList.add('loading');
    if (btnText) btnText.textContent = '⏳ Đang phân tích…';

    showShimmer();

    try {
      if (typeof AIAnalyzer === 'undefined') {
        showToast('⚠ Module AI chưa tải — hãy reload extension', 'error');
        return;
      }

      const scriptContent = state.videoScript || '';
      const detectedName = detectFacebookVideoName();
      const filenameCtx = state.filename || detectedName || 'Facebook Reel';

      const catSelect = document.getElementById('fb-category-select');
      const manualCategory = catSelect ? catSelect.value : '';

      const toneSelect = document.getElementById('fb-tone-select');
      const tone = toneSelect ? toneSelect.value : '';

      const captionEl = getFacebookCaptionElement();
      const currentCaption = getFieldValue(captionEl);

      const contextHint = [
        scriptContent ? `NỘI DUNG / KỊCH BẢN THƯỚC PHIM:\n${scriptContent}` : '',
        currentCaption ? `Caption hiện tại trên Facebook:\n${currentCaption}` : ''
      ].filter(Boolean).join('\n\n');

      const result = await AIAnalyzer.analyze({
        filename: filenameCtx,
        contextHint,
        manualDesc: scriptContent,
        manualCategory,
        isRefresh,
        tone,
        platform: 'facebook'
      });

      const suggestions = result.data || result.suggestions;
      if (result.ok && suggestions) {
        renderSuggestions(suggestions);
        const src = result.source || '';
        if (src.includes('no-key')) {
          showToast('⚙ Chưa nhập API Key — Mở Options để nhập Key Gemini', 'warning');
        } else if (src.startsWith('gemini')) {
          showToast('✦ AI Gemini đã gợi ý xong cho Facebook Reels!', 'success');
        } else {
          showToast('✦ Đã gợi ý theo từ khóa (Offline)', 'success');
        }
      } else {
        showToast('⚠ Không nhận được gợi ý', 'error');
      }

    } catch (err) {
      console.error('[FB Reels SEO] Error:', err);
      showToast('⚠ Lỗi: ' + (err.message || 'unknown'), 'error');
    } finally {
      state.isAnalyzing = false;
      if (btn) btn.classList.remove('loading');
      if (btnText) btnText.textContent = '🤖 Phân tích & Gợi ý AI';
    }
  }

  function showShimmer() {
    ['fb-title-suggestions', 'fb-hashtags-suggestions', 'fb-tags-suggestions'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.innerHTML = `
          <div class="loading-shimmer">
            <div class="shimmer-line"></div>
            <div class="shimmer-line"></div>
            <div class="shimmer-line"></div>
          </div>
        `;
      }
    });
  }

  // ── Tính điểm & Cập nhật Vòng tròn Real-time ──────────────────────────────
  function updateScores() {
    if (typeof FbSEOScorer === 'undefined') return;

    const captionEl = getFacebookCaptionElement();
    const tagsEl    = getFacebookTagsElement();

    const captionVal = getFieldValue(captionEl);
    const tagsVal    = getFieldValue(tagsEl);

    const res = FbSEOScorer.score({
      caption: captionVal,
      tags: tagsVal,
      keywords: state.keywords || []
    });

    // Cập nhật Big Ring
    const scoreValEl = document.getElementById('fb-score-val');
    const gradeEl    = document.getElementById('fb-grade');
    const bigRing    = document.querySelector('#ring-big-overall .ring-progress');

    if (scoreValEl) scoreValEl.textContent = res.overall;
    if (gradeEl) {
      gradeEl.textContent = res.grade;
      gradeEl.style.color = scoreColor(res.overall);
    }
    if (bigRing) {
      const offset = RING_BIG_CIRC - (res.overall / 100) * RING_BIG_CIRC;
      bigRing.style.strokeDashoffset = offset;
      bigRing.style.stroke = scoreColor(res.overall);
    }

    // Cập nhật 3 Rings con
    const setSmallRing = (ringId, score) => {
      const item = document.getElementById(ringId);
      if (!item) return;
      const progress = item.querySelector('.ring-progress');
      const valText  = item.querySelector('.ring-value');
      if (valText) valText.textContent = `${score}%`;
      if (progress) {
        const offset = RING_CIRC - (score / 100) * RING_CIRC;
        progress.style.strokeDashoffset = offset;
        progress.style.stroke = scoreColor(score);
      }
    };

    setSmallRing('fb-ring-title', res.titleScore);
    setSmallRing('fb-ring-hashtags', res.hashtagScore);
    setSmallRing('fb-ring-tags', res.tagScore);

    // Cập nhật Checklist (Tab Điểm)
    const renderChecklistSection = (targetId, items) => {
      const el = document.getElementById(targetId);
      if (!el) return;
      el.innerHTML = items.map(item => `
        <div class="checklist-item ${item.ok ? 'ok' : 'fail'}">
          <div>${item.ok ? '✓' : '✗'} ${escapeHtml(item.label)}</div>
          <span class="checklist-points ${item.ok ? 'ok' : 'fail'}">${item.points}</span>
        </div>
      `).join('');
    };

    renderChecklistSection('fb-checklist-title', res.checklist.filter(c => c.section === 'title'));
    renderChecklistSection('fb-checklist-hashtags', res.checklist.filter(c => c.section === 'hashtags'));
    renderChecklistSection('fb-checklist-tags', res.checklist.filter(c => c.section === 'tags'));
  }

  // ── Main Loop phát hiện giao diện & quản lý On/Off ────────────────────────
  function trackCurrentFacebookPage() {
    try {
      const url = new URL(window.location.href);
      const assetId = url.searchParams.get('asset_id');
      const bizId = url.searchParams.get('business_id');
      const updateData = { last_facebook_url: window.location.href };
      if (assetId) updateData.last_facebook_asset_id = assetId;
      if (bizId) updateData.last_facebook_business_id = bizId;
      chrome.storage.local.set(updateData);
    } catch (_) {}
  }

  chrome.storage.sync.get(['enableFacebook'], (res) => {
    if (res && res.enableFacebook !== undefined) _enabledFacebook = res.enableFacebook;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.enableFacebook !== undefined) {
      _enabledFacebook = changes.enableFacebook.newValue !== false;
      if (!_enabledFacebook && state.panelInjected) {
        document.getElementById('fb-seo-right-panel')?.remove();
        state.panelInjected = false;
      }
    }
  });

  // Tự động ghi nhớ Page ID ngay khi load
  trackCurrentFacebookPage();

  setInterval(() => {
    trackCurrentFacebookPage();
    if (!_enabledFacebook) return;

    const active = isReelsCreationActive();

    if (active) {
      if (_hideDebounceTimer) {
        clearTimeout(_hideDebounceTimer);
        _hideDebounceTimer = null;
      }

      if (!state.panelInjected) {
        state.panelInjected = true;
        state.filename = detectFacebookVideoName();
        injectRightPanel();
        setTimeout(updateScores, 800);
        setTimeout(updateScores, 2000);
      } else {
        const newFname = detectFacebookVideoName();
        if (newFname && newFname !== state.filename) {
          state.filename = newFname;
          const fnameEl = document.getElementById('fb-detected-filename');
          const badgeEl = document.getElementById('fb-detected-badge');
          if (badgeEl) badgeEl.style.display = 'inline-block';
          if (fnameEl) {
            fnameEl.style.display = 'block';
            fnameEl.textContent = `File: ${newFname}`;
          }
        }
      }
    } else {
      if (state.panelInjected && !_hideDebounceTimer) {
        _hideDebounceTimer = setTimeout(() => {
          _hideDebounceTimer = null;
          if (!isReelsCreationActive()) {
            document.getElementById('fb-seo-right-panel')?.remove();
            state.panelInjected = false;
            state.suggestions = null;
          }
        }, HIDE_DEBOUNCE_MS);
      }
    }
  }, 900);

})();
