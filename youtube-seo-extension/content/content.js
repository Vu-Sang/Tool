// ─── YouTube SEO Assistant — Content Script v2 ───────────────────────────────
// Single unified LEFT panel · Auto-scan on upload · vidIQ-style suggestions

(function () {
  'use strict';

  // ── State ──────────────────────────────────────────────────────────────────
  const state = {
    suggestions: null,
    keywords:    [],
    isAnalyzing: false,
    panelInjected: false,
    filename:    '',
    autoAnalyzed: false,
    scheduleDayOffset: 0,    // 0 = hôm nay (mặc định), 1 = ngày mai...
    liveKey: ''              // theo dõi title/filename hiện tại để phát hiện video mới
  };

  let scoreDebounce = null;

  // ── YouTube Studio field selectors ────────────────────────────────────────
  const SEL = {
    title:     '#title-textarea textarea, #title-textarea #textbox, ytcp-social-suggestion-input[id="title-textarea"] textarea, ytcp-social-suggestion-input[id="title-textarea"] #textbox, ytcp-video-title-description-editor #title-textarea textarea, ytcp-video-title-description-editor #title-textarea #textbox',
    desc:      '#description-container textarea, #description-container #textbox, ytcp-social-suggestion-input[id="description-textarea"] textarea, ytcp-social-suggestion-input[id="description-textarea"] #textbox, ytcp-video-title-description-editor #description-textarea textarea, ytcp-video-title-description-editor #description-textarea #textbox',
    tags:      'ytcp-uploads-dialog #tags-container input, ytcp-video-edit-details #tags-container input, #tags-container input, ytcp-chip-input[id="tags-container"] input, ytcp-free-form-input[id="tags-container"] input',
    uploadDlg: 'ytcp-uploads-dialog, ytcp-video-edit-details, ytcp-video-metadata-editor'
  };

  // ── Helpers ───────────────────────────────────────────────────────────────
  function getSelectedCategory() {
    const select = document.getElementById('seo-category-select');
    if (!select) return '';
    if (select.value === 'custom') {
      return document.getElementById('seo-category-custom-input')?.value?.trim() || '';
    }
    return select.value;
  }

  function getFieldValue(el) {
    if (!el) return '';
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      return el.value || '';
    }
    if (el.id === 'textbox' || el.isContentEditable) {
      return el.textContent || el.innerText || '';
    }
    // Search inner editable element
    const child = el.querySelector('textarea, input, #textbox');
    return child ? getFieldValue(child) : '';
  }

  function fillField(selector, value) {
    const el = document.querySelector(selector);
    if (!el) return false;

    // Safety check: ensure target is the actual input, NOT the parent component wrapper
    let target = el;
    if (target.tagName !== 'TEXTAREA' && target.tagName !== 'INPUT' && target.id !== 'textbox' && !target.isContentEditable) {
      const child = target.querySelector('textarea, input, #textbox');
      if (child) target = child;
      else return false; // Prevent overwriting outer component HTML!
    }

    target.focus();

    if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') {
      const proto = target.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(target, value);
      else target.value = value;
    } else if (target.id === 'textbox' || target.isContentEditable) {
      target.textContent = value;
    }

    // Dispatch native InputEvent so YouTube Polymer framework updates its UI & char counter
    target.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: value }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
    target.blur();
    return true;
  }

  function getCurrentYoutubeTags() {
    const el = document.querySelector(SEL.tags);
    const val = getFieldValue(el);
    if (!val) return [];
    return val.split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
  }

  function addTag(tagText) {
    const tagVal = tagText.replace(/^[,\s#]+|[,\s]+$/g, '');
    if (!tagVal) return;

    // 1. Điền vào ô "Thẻ (từ khóa)" của YouTube
    const tagInput = document.querySelector(SEL.tags);
    if (tagInput) {
      const currentVal = getFieldValue(tagInput);
      const existing = currentVal ? currentVal.split(',').map(t => t.trim()).filter(Boolean) : [];
      if (!existing.map(t => t.toLowerCase()).includes(tagVal.toLowerCase())) {
        existing.push(tagVal);
        fillField(SEL.tags, existing.join(', '));
      }
    }

    // 2. Điền Hashtag (#tag) vào ô "Mô tả" của YouTube
    const descInput = document.querySelector(SEL.desc);
    if (descInput) {
      const currentDesc = getFieldValue(descInput);
      const hashtag = '#' + tagVal.replace(/\s+/g, '');
      if (!currentDesc.toLowerCase().includes(hashtag.toLowerCase())) {
        const updatedDesc = currentDesc ? `${currentDesc.trim()}\n\n${hashtag}` : hashtag;
        fillField(SEL.desc, updatedDesc);
      }
    }

    showToast(`✓ Đã thêm Tag & Hashtag (#${tagVal.replace(/\s+/g,'')}) vào Mô tả!`);
    setTimeout(updateScores, 300);
  }

  function getTagsValue() {
    const container = document.querySelector('#tags-container, ytcp-chip-input, ytcp-free-form-input');
    const chipTexts = [];

    if (container) {
      // Quét tất cả các chip thẻ tag đã được YouTube Studio biến đổi
      const chips = container.querySelectorAll('ytcp-chip, .chip-text, #chip-text');
      for (const c of chips) {
        const txt = c.textContent?.replace(/[×\u2715]/g, '')?.trim();
        if (txt && !chipTexts.includes(txt)) {
          chipTexts.push(txt);
        }
      }

      // Kiểm tra chữ đang gõ trong ô input chưa submit
      const input = container.querySelector('input');
      if (input && input.value) {
        const val = input.value.trim();
        if (val && !chipTexts.includes(val)) chipTexts.push(val);
      }
    }

    if (chipTexts.length === 0) {
      const el = document.querySelector(SEL.tags);
      if (el && el.value) return el.value;
    }

    return chipTexts.join(', ');
  }

  function getValues() {
    return {
      title: getFieldValue(document.querySelector(SEL.title)),
      desc:  getFieldValue(document.querySelector(SEL.desc)),
      tags:  getTagsValue()
    };
  }

  function scoreColor(score) {
    if (score >= 80) return '#10b981';
    if (score >= 65) return '#f59e0b';
    if (score >= 45) return '#f97316';
    return '#ef4444';
  }

  function escapeHtml(s) { return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function escapeAttr(s) { return (s||'').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

  // ── Ring constants ────────────────────────────────────────────────────────
  const RING_R        = 18;   // radius for 46px svg
  const RING_CIRC     = 2 * Math.PI * RING_R; // ~113.1
  const RING_BIG_R    = 30;   // radius for 72px svg
  const RING_BIG_CIRC = 2 * Math.PI * RING_BIG_R; // ~188.5

  // ── Inject Panel ──────────────────────────────────────────────────────────
  function injectPanel() {
    if (document.getElementById('yt-seo-left-panel')) return;
    state.panelInjected = true;

    const panel = document.createElement('div');
    panel.id = 'yt-seo-left-panel';

    panel.innerHTML = `
      <!-- Resizer Handle -->
      <div class="panel-resizer" id="seo-panel-resizer"></div>

      <!-- Header -->
      <div class="panel-header">
        <div class="logo-group">
          <span class="logo-icon">⚡</span>
          <span class="logo-text">SEO Assistant</span>
        </div>
        <button class="panel-toggle" id="seo-panel-toggle" title="Thu gọn">‹</button>
      </div>

      <!-- Body -->
      <div class="panel-body" id="seo-panel-body">

        <!-- Score + Rings row -->
        <div class="score-rings-row">
          <!-- Big overall score with Ring on Left -->
          <div class="big-score-ring" id="ring-big-overall">
            <svg viewBox="0 0 72 72" class="big-ring-svg">
              <circle class="ring-track" cx="36" cy="36" r="${RING_BIG_R}"/>
              <circle class="ring-progress" cx="36" cy="36" r="${RING_BIG_R}"
                stroke-dasharray="${RING_BIG_CIRC}"
                stroke-dashoffset="${RING_BIG_CIRC}"/>
            </svg>
            <div class="big-ring-center">
              <div class="big-score-val" id="seo-score-val">0</div>
              <div class="big-score-lbl">SEO</div>
              <div class="big-score-grade" id="seo-grade">F</div>
            </div>
          </div>

          <div class="score-divider"></div>

          <!-- 4 small rings in 2x2 grid on Right -->
          <div class="rings-grid">
            ${['ring-title:Tiêu đề', 'ring-desc:Mô tả', 'ring-hashtags:Hashtag', 'ring-tags:Thẻ'].map(r => {
              const [id, label] = r.split(':');
              return `
              <div class="ring-item" id="${id}">
                <svg viewBox="0 0 46 46" class="ring-svg">
                  <circle class="ring-track" cx="23" cy="23" r="${RING_R}"/>
                  <circle class="ring-progress" cx="23" cy="23" r="${RING_R}"
                    stroke-dasharray="${RING_CIRC}"
                    stroke-dashoffset="${RING_CIRC}"/>
                </svg>
                <div class="ring-center"><div class="ring-value">0%</div></div>
                <div class="ring-label">${label}</div>
              </div>`;
            }).join('')}
          </div>
        </div>

        <!-- Top Best Posting Time Banner -->
        <div id="top-best-time-banner" class="top-best-time-banner" style="display: none; margin: 6px 0; padding: 7px 10px; background: linear-gradient(135deg, rgba(245,158,11,0.18), rgba(239,68,68,0.18)); border: 1px solid rgba(245,158,11,0.4); border-radius: 8px; cursor: pointer; transition: transform 0.15s ease;" title="Bấm để xem chi tiết Lịch đăng bài trong Tab Time">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px;">
            <div style="display: flex; align-items: center; gap: 6px; min-width: 0;">
              <span style="font-size: 15px; line-height: 1;">🔥</span>
              <div style="font-size: 10px; color: #fef08a; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                Giờ đăng HOT nhất: <span id="top-best-time-val" style="color: #ffffff; font-size: 11px; font-weight: 800; background: rgba(0,0,0,0.35); padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(245,158,11,0.5);">--:--</span>
              </div>
            </div>
            <div id="top-best-time-sub" style="font-size: 9px; color: #fbbf24; font-weight: 600; white-space: nowrap; text-align: right;">
              ⚡ Peak viewers
            </div>
          </div>
        </div>

        <!-- Auto-analyze badge + Script button + Analyze button -->
        <div class="analyze-section">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 2px;">
            <span class="auto-badge" id="auto-badge" style="display:none">✦ Tự động quét</span>
            <div id="detected-file-badge" style="font-size: 10px; color: var(--seo-success); display: none; background: rgba(16,185,129,0.1); padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(16,185,129,0.2);">
              🎬 Đã nhận diện video
            </div>
          </div>
          <div id="detected-filename" style="font-size: 11px; color: var(--seo-dim); margin-bottom: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: none;"></div>

          <button class="script-input-btn" id="seo-gear-btn">
            <span class="script-btn-icon" id="script-btn-icon">📝</span>
            <span class="script-btn-text" id="script-btn-text">Thêm Kịch bản / Nội dung Video</span>
          </button>

          <!-- Inline script box inside panel (vừa đẹp, vừa chống 100% bị YouTube Studio chặn) -->
          <div id="inline-script-container" class="inline-script-box" style="display: none; margin-top: 6px;">
            <div style="font-size: 10px; color: var(--seo-dim); margin-bottom: 5px; line-height: 1.3;">
              Dán nội dung / kịch bản video để AI gợi ý chính xác 100%:
            </div>
            <textarea id="script-textarea" class="inline-script-textarea" placeholder="Dán nội dung hoặc kịch bản video vào đây...\nVí dụ: Nghe thông báo từ trụ sở chính, T1 Valorant lập tức cắm chuột, cắm phím và... bắn cho đàng hoàng!..."></textarea>
            <div style="display: flex; gap: 4px; margin-top: 6px; justify-content: flex-end;">
              <button class="apply-btn" id="paste-script-btn" style="flex: 1; background:rgba(99,102,241,0.2); color:#a5b4fc; border-color:rgba(99,102,241,0.4); font-size: 10px; padding: 4px 6px;">📋 Dán Clipboard</button>
              <button class="apply-btn" id="clear-script-btn" style="background:rgba(239,68,68,0.15); color:#fca5a5; border-color:rgba(239,68,68,0.3); font-size: 10px; padding: 4px 6px;">Xóa</button>
              <button class="apply-btn" id="save-script-btn" style="background:var(--seo-accent); color:white; font-weight:700; font-size: 10px; padding: 4px 8px;">Lưu</button>
            </div>
          </div>

          <!-- Ô chọn / Nhập Thể loại Video -->
          <div class="seo-category-box" style="margin-top: 6px;">
            <select id="seo-category-select" title="Chọn Thể loại / Chủ đề Video" style="width: 100%; background: rgba(255,255,255,0.05); color: var(--seo-text); border: 1px solid var(--seo-border); border-radius: 6px; padding: 6px 8px; font-size: 11px; outline: none; cursor: pointer;">
              <option value="">🎮 Thể loại: AI Tự động nhận diện</option>
              <option value="Gaming / Esport">🎮 Gaming / Esport</option>
              <option value="Highlight / Gameplay">⚡ Highlight / Gameplay</option>
              <option value="Thể thao / Fitness">⚽ Thể thao / Fitness</option>
              <option value="Tình cảm / Gia đình / Vlog">❤️ Tình cảm / Gia đình / Vlog</option>
              <option value="Giải trí / Hài hước">🎬 Giải trí / Hài hước</option>
              <option value="Âm nhạc / Ca nhạc">🎵 Âm nhạc / Ca nhạc</option>
              <option value="Giáo dục / Hướng dẫn">📚 Giáo dục / How-To</option>
              <option value="Tin tức / Thời sự">📰 Tin tức / Thời sự</option>
              <option value="Tài chính / Chứng khoán">📈 Tài chính / Chứng khoán</option>
              <option value="custom">✏ Nhập thể loại khác...</option>
            </select>
            <div id="seo-category-custom-wrap" style="display:none; margin-top:4px; gap:4px; align-items:center;">
              <input type="text" id="seo-category-custom-input" placeholder="Nhập thể loại video của bạn..." style="flex:1; background:rgba(0,0,0,0.4); border:1px solid var(--seo-border); border-radius:6px; color:#fff; padding:6px 8px; font-size:11px; outline:none; pointer-events:auto; user-select:text; -webkit-user-select:text;" />
              <button class="apply-btn" id="paste-category-btn" style="background:rgba(99,102,241,0.2); color:#a5b4fc; border:1px solid rgba(99,102,241,0.4); font-size:10px; padding:6px 9px; border-radius:6px; cursor:pointer; white-space:nowrap;" title="Dán thể loại từ Clipboard">📋 Dán</button>
            </div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; margin-top: 6px; gap: 6px;">
            <select id="seo-tone-select" title="Chọn giọng điệu AI" style="flex:1; background: rgba(255,255,255,0.05); color: var(--seo-text); border: 1px solid var(--seo-border); border-radius: 6px; padding: 6px; font-size: 11px; outline: none; cursor: pointer;">
              <option value="">🎭 Tự động (Mặc định)</option>
              <option value="Hài hước, giải trí">😂 Hài hước / Giải trí</option>
              <option value="Kịch tính, gay cấn">🔥 Kịch tính / Gay cấn</option>
              <option value="Buồn sầu, cảm động">😢 Buồn / Cảm động</option>
              <option value="Căng thẳng, hồi hộp">😨 Căng thẳng / Hồi hộp</option>
              <option value="Chuyên nghiệp, thông tin">💼 Chuyên nghiệp / Tin tức</option>
            </select>
            <button class="analyze-btn" id="analyze-btn" style="flex: 1.5; margin-top: 0;">
              <span id="analyze-btn-text">🤖 Phân tích & Gợi ý AI</span>
            </button>
          </div>
        </div>

        <!-- Tabs -->
        <div class="seo-tabs">
          <button class="seo-tab active" data-tab="titles">Tiêu đề</button>
          <button class="seo-tab" data-tab="desc">Mô tả</button>
          <button class="seo-tab" data-tab="hashtags">Hashtag</button>
          <button class="seo-tab" data-tab="tags">Thẻ</button>
          <button class="seo-tab" data-tab="score">Điểm</button>
          <button class="seo-tab" data-tab="schedule">Time</button>
          <button class="seo-tab" data-tab="clip">Clip</button>
        </div>

        <!-- Tab: Titles -->
        <div class="seo-tab-content active" id="tab-titles">
          <div class="section-header">
            <div class="section-label">
              <span class="iq-badge">IQ</span> Gợi ý tiêu đề
            </div>
            <button class="refresh-btn" id="refresh-titles" title="Tạo lại">↻</button>
          </div>
          <div id="seo-title-suggestions" class="suggestions-list">
            <div class="empty-state">Nhấn <strong>Phân tích AI</strong><br>để nhận gợi ý tiêu đề</div>
          </div>
        </div>

        <!-- Tab: Description -->
        <div class="seo-tab-content" id="tab-desc">
          <div class="section-header">
            <div class="section-label"><span class="iq-badge">IQ</span> Gợi ý mô tả</div>
            <button class="refresh-btn" id="refresh-desc" title="Tạo lại">↻</button>
          </div>
          <div id="seo-desc-suggestions" class="suggestions-list">
            <div class="empty-state">Nhấn <strong>Phân tích AI</strong><br>để nhận gợi ý mô tả</div>
          </div>
        </div>

        <!-- Tab: Hashtag -->
        <div class="seo-tab-content" id="tab-hashtags">
          <div class="section-header">
            <div class="section-label"><span class="iq-badge">IQ</span> Gợi ý Hashtag Mô tả</div>
            <button class="refresh-btn" id="refresh-hashtags" title="Tạo lại">↻</button>
          </div>
          <div id="seo-hashtags-suggestions" class="suggestions-list">
            <div class="empty-state">Nhấn <strong>Phân tích AI</strong><br>để nhận gợi ý Hashtag</div>
          </div>
        </div>

        <!-- Tab: Thẻ (Video Tags cho ô Thẻ của YouTube) -->
        <div class="seo-tab-content" id="tab-tags">
          <div class="section-header">
            <div class="section-label"><span class="iq-badge">IQ</span> Gợi ý Thẻ (từ khóa)</div>
            <button class="refresh-btn" id="refresh-tags" title="Tạo lại">↻</button>
          </div>
          <div id="seo-tags-suggestions" class="suggestions-list">
            <div class="empty-state">Nhấn <strong>Phân tích AI</strong><br>để nhận gợi ý Thẻ từ khóa</div>
          </div>
        </div>

        <!-- Tab: Score detail -->
        <div class="seo-tab-content" id="tab-score">
          <div id="priority-fixes-section" style="display:none; margin-bottom: 12px; padding: 10px; background: rgba(0,0,0,0.4); border-radius: 8px; border: 1px dashed var(--seo-border);">
            <div style="font-size: 11px; font-weight: 600; color: #f87171; margin-bottom: 8px; text-transform: uppercase;">🚨 Đề xuất sửa lỗi ưu tiên (Rulebook)</div>
            <div id="checklist-priority-fixes" class="checklist"></div>
          </div>
          
          <div class="score-subsection-label">📝 Tiêu đề (Tối đa 35đ)</div>
          <div id="checklist-title" class="checklist"></div>
          <div class="score-subsection-label">📋 Mô tả (Tối đa 30đ)</div>
          <div id="checklist-desc"  class="checklist"></div>
          <div class="score-subsection-label">🏷 Thẻ từ khóa (Tối đa 10đ)</div>
          <div id="checklist-tags"  class="checklist"></div>

          <div id="rulebook-badge-footer" class="rulebook-badge-footer">
            <span class="rulebook-icon">📘</span>
            <span>Đã áp dụng quy tắc <strong>YouTube SEO Rulebook v1.0</strong></span>
          </div>
        </div>

        <!-- Tab: Thời gian đăng (Time) -->
        <div class="seo-tab-content" id="tab-schedule">
          <div class="section-header" style="margin-bottom: 6px;">
            <div class="section-label"><span class="iq-badge">IQ</span> Lịch đăng bài tối ưu</div>
            <button class="refresh-btn" id="refresh-schedule" title="Tạo lại giờ đăng">↻</button>
          </div>
          <div id="schedule-advice-content">
            <div class="empty-state">Nhấn <strong>Phân tích AI</strong><br>để nhận gợi ý giờ đăng</div>
          </div>
        </div>

        <!-- Tab: Tóm tắt Clip AI -->
        <div class="seo-tab-content" id="tab-clip">
          <div class="section-header" style="margin-bottom: 6px;">
            <div class="section-label"><span class="iq-badge">IQ</span> Tóm tắt nội dung Clip</div>
            <button class="refresh-btn" id="refresh-clip" title="Tạo lại tóm tắt clip">↻</button>
          </div>
          <div id="clip-summary-content">
            <div class="empty-state">Nhấn <strong>Phân tích AI</strong><br>để xem tóm tắt nội dung clip</div>
          </div>
        </div>

      </div><!-- /panel-body -->
    `;

    document.body.appendChild(panel);

    bindEvents();

    if (state.suggestions) {
      renderSuggestions(state.suggestions);
    }
  }

  // ── Auto-expand "Hiện thêm" / "SHOW MORE" button in YouTube Studio ────────
  function ensureTagsExpanded() {
    const input = document.querySelector(SEL.tags);
    if (input && (input.offsetWidth > 0 || input.offsetHeight > 0)) return true;

    const toggleBtns = document.querySelectorAll('ytcp-button#toggle-button, #toggle-button, ytcp-video-metadata-editor-advanced ytcp-button, ytcp-button');
    for (const btn of toggleBtns) {
      const text = btn.textContent?.trim()?.toLowerCase() || '';
      if (text.includes('hiện thêm') || text.includes('show more') || btn.id === 'toggle-button') {
        if (btn.offsetWidth > 0 || btn.offsetHeight > 0) {
          btn.click();
          return true;
        }
      }
    }
    return false;
  }

  // ── Thêm từ khóa vào ô "Thẻ (từ khóa)" của YouTube ─────────────────────
  function addTagToYoutubeTags(tagText) {
    const tagVal = tagText.replace(/^[,\s#]+|[,\s]+$/g, '');
    if (!tagVal) return;

    // 1. Tự động bấm "Hiện thêm" nếu ô Thẻ đang ẩn
    ensureTagsExpanded();

    setTimeout(() => {
      let input = document.querySelector(SEL.tags);
      if (!input) {
        input = document.querySelector('ytcp-uploads-dialog #tags-container input, ytcp-video-edit-details #tags-container input, #tags-container input');
      }

      // Đảm bảo không bao giờ nhầm với thanh tìm kiếm ở đầu trang YouTube
      if (input && input.closest('ytcp-search-input, ytcp-header, header')) {
        input = document.querySelector('#tags-container input');
      }

      if (!input) {
        showToast('⚠ Vui lòng cuộn xuống bấm "Hiện thêm" ở YouTube Studio', 'error');
        return;
      }

      input.focus();
      if (input.tagName === 'INPUT') {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(input, tagVal + ',');
        else input.value = tagVal + ',';

        input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: tagVal + ',' }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: ',', code: 'Comma', keyCode: 188, which: 188, bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keyup', { key: ',', code: 'Comma', keyCode: 188, which: 188, bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        fillField(SEL.tags, tagVal);
      }
      showToast(`✓ Đã thêm Thẻ: ${tagVal}`);
      setTimeout(updateScores, 350);
    }, 150);
  }

  // ── Thêm Hashtag (#hashtag) vào ô "Mô tả" của YouTube ──────────────────
  // ── Thêm Hashtag (#hashtag) vào ô "Mô tả" của YouTube (xếp nằm ngang) ──
  function addHashtagToYoutubeDesc(tagText) {
    const tagVal = tagText.replace(/^[,\s#]+|[,\s]+$/g, '');
    if (!tagVal) return;

    const hashtag = '#' + tagVal.replace(/\s+/g, '');
    const descInput = document.querySelector(SEL.desc);
    if (!descInput) return;

    const currentDesc = getFieldValue(descInput).trim();
    if (!currentDesc.toLowerCase().includes(hashtag.toLowerCase())) {
      // Nếu cuối văn bản đang là 1 hashtag khác -> Nối nằm ngang bằng khoảng trắng ' '
      const isEndingWithHashtag = /#[\w\u00C0-\u024F\u1E00-\u1EFF]+$/.test(currentDesc);
      const updatedDesc = currentDesc
        ? (isEndingWithHashtag ? `${currentDesc} ${hashtag}` : `${currentDesc}\n\n${hashtag}`)
        : hashtag;

      fillField(SEL.desc, updatedDesc);
      showToast(`✓ Đã thêm Hashtag: ${hashtag}`);
      setTimeout(updateScores, 350);
    }
  }

  // ── Event listeners ───────────────────────────────────────────────────────
  function bindEvents() {
    const panel = document.getElementById('yt-seo-left-panel');
    
    // Toggle collapse
    document.getElementById('seo-panel-toggle')?.addEventListener('click', () => {
      const collapsed = panel.classList.toggle('collapsed');
      document.getElementById('seo-panel-toggle').textContent = collapsed ? '›' : '‹';
    });

    // Resize logic
    const resizer = document.getElementById('seo-panel-resizer');
    if (resizer && panel) {
      let isResizing = false;
      let startX, startWidth;

      resizer.addEventListener('mousedown', (e) => {
        isResizing = true;
        startX = e.clientX;
        // Lấy width hiện tại, loại bỏ chữ 'px'
        startWidth = parseInt(document.defaultView.getComputedStyle(panel).width, 10);
        panel.classList.add('dragging'); // Tắt transition khi kéo
        e.preventDefault(); // Tránh bôi đen text ngẫu nhiên
      });

      document.addEventListener('mousemove', (e) => {
        if (!isResizing) return;
        // Tính toán width mới = width cũ + (tọa độ chuột mới - tọa độ chuột cũ)
        let newWidth = startWidth + (e.clientX - startX);
        
        // Giới hạn chiều rộng
        if (newWidth < 250) newWidth = 250;
        if (newWidth > 800) newWidth = 800;

        panel.style.setProperty('--seo-w', `${newWidth}px`);
      });

      document.addEventListener('mouseup', () => {
        if (isResizing) {
          isResizing = false;
          panel.classList.remove('dragging');
        }
      });
    }

    // Modal Kịch bản video (Gear ⚙️ button)
    const gearBtn = document.getElementById('seo-gear-btn');
    const modal = document.getElementById('seo-script-modal');
    const closeModalBtn = document.getElementById('close-script-modal');
    const saveScriptBtn = document.getElementById('save-script-btn');
    const clearScriptBtn = document.getElementById('clear-script-btn');
    const scriptTextarea = document.getElementById('script-textarea');
    const scriptIndicator = document.getElementById('script-indicator');

    function updateScriptIndicator() {
      const txt = state.videoScript || '';
      const btn = document.getElementById('seo-gear-btn');
      const icon = document.getElementById('script-btn-icon');
      const text = document.getElementById('script-btn-text');
      const badgeFooter = document.getElementById('rulebook-badge-footer');

      if (txt.trim()) {
        const words = txt.trim().split(/\s+/).length;
        if (btn) btn.classList.add('has-script');
        if (icon) icon.textContent = '✅';
        if (text) text.textContent = `Đã lưu Kịch bản (${words} từ)`;

        if (badgeFooter) {
          badgeFooter.style.flexDirection = 'column';
          badgeFooter.style.alignItems = 'flex-start';
          badgeFooter.innerHTML = `
            <div style="display: flex; align-items: center; gap: 6px;">
              <span class="rulebook-icon">📘</span>
              <span>Đã áp dụng quy tắc <strong>YouTube SEO Rulebook v1.0</strong></span>
            </div>
            <div style="font-size: 10px; color: #6ee7b7; margin-top: 4px; display: flex; align-items: center; gap: 4px; font-weight: 600;">
              📝 Đã áp dụng Kịch bản video (${words} từ)
            </div>
          `;
        }
      } else {
        if (btn) btn.classList.remove('has-script');
        if (icon) icon.textContent = '📝';
        if (text) text.textContent = 'Thêm Kịch bản / Nội dung Video';

        if (badgeFooter) {
          badgeFooter.style.flexDirection = 'row';
          badgeFooter.style.alignItems = 'center';
          badgeFooter.innerHTML = `
            <span class="rulebook-icon">📘</span>
            <span>Đã áp dụng quy tắc <strong>YouTube SEO Rulebook v1.0</strong></span>
          `;
        }
      }
    }

    // Đọc kịch bản riêng cho video hiện tại theo liveKey (nếu có)
    function loadScriptForCurrentVideo() {
      const key = state.liveKey || detectFilename() || 'default';
      const storageKey = `yt_script_${key.replace(/[^\w]/g, '_')}`;
      try {
        chrome.storage.local.get([storageKey], res => {
          if (res && res[storageKey]) {
            state.videoScript = res[storageKey];
            if (scriptTextarea) scriptTextarea.value = res[storageKey];
          } else {
            state.videoScript = '';
            if (scriptTextarea) scriptTextarea.value = '';
          }
          updateScriptIndicator();
        });
      } catch(_) {
        state.videoScript = '';
        if (scriptTextarea) scriptTextarea.value = '';
        updateScriptIndicator();
      }
    }

    loadScriptForCurrentVideo();

    const pasteScriptBtn = document.getElementById('paste-script-btn');
    const inlineContainer = document.getElementById('inline-script-container');

    // Chặn YouTube Studio nuốt bàn phím / chuột ở CAPTURING PHASE (useCapture = true)
    if (scriptTextarea) {
      ['click', 'mousedown', 'mouseup', 'keydown', 'keyup', 'keypress', 'input', 'focus'].forEach(evtType => {
        scriptTextarea.addEventListener(evtType, e => {
          e.stopPropagation();
        }, true);
      });
    }

    // Toggle khung dán kịch bản trực tiếp trong sidebar
    gearBtn?.addEventListener('click', () => {
      if (inlineContainer) {
        const isHidden = inlineContainer.style.display === 'none';
        inlineContainer.style.display = isHidden ? 'block' : 'none';
        if (isHidden && scriptTextarea) {
          scriptTextarea.value = state.videoScript || '';
          setTimeout(() => scriptTextarea.focus(), 50);
        }
      }
    });

    // Nút Dán từ Clipboard 1-click
    pasteScriptBtn?.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          if (scriptTextarea) scriptTextarea.value = text.trim();
          showToast('✓ Đã dán kịch bản từ Clipboard!');
        } else {
          showToast('Clipboard trống! Hãy copy kịch bản trước.', 'error');
        }
      } catch (err) {
        showToast('Hãy bấm Ctrl+V để dán trực tiếp', 'error');
      }
    });

    // Nút Lưu kịch bản (lưu theo video hiện tại)
    saveScriptBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const val = scriptTextarea?.value?.trim() || '';
      state.videoScript = val;
      const key = state.liveKey || detectFilename() || 'default';
      const storageKey = `yt_script_${key.replace(/[^\w]/g, '_')}`;
      try {
        const data = {};
        data[storageKey] = val;
        chrome.storage.local.set(data);
      } catch(_) {}
      updateScriptIndicator();
      if (inlineContainer) inlineContainer.style.display = 'none';
      showToast(val ? '✓ Đã lưu kịch bản cho video này' : 'Đã xóa kịch bản video');
    });

    // Nút Xóa kịch bản
    clearScriptBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (scriptTextarea) scriptTextarea.value = '';
      state.videoScript = '';
      const key = state.liveKey || detectFilename() || 'default';
      const storageKey = `yt_script_${key.replace(/[^\w]/g, '_')}`;
      try {
        chrome.storage.local.remove([storageKey, 'yt_video_script']);
      } catch(_) {}
      updateScriptIndicator();
      showToast('Đã xóa kịch bản video');
    });

    // ── Xử lý chọn & lưu Thể loại Video per-video ─────────────────────────────
    const categorySelect = document.getElementById('seo-category-select');
    const categoryCustomWrap = document.getElementById('seo-category-custom-wrap');
    const categoryCustomInput = document.getElementById('seo-category-custom-input');
    const pasteCategoryBtn = document.getElementById('paste-category-btn');

    if (categoryCustomInput) {
      ['click', 'mousedown', 'mouseup', 'keydown', 'keyup', 'keypress', 'input', 'focus'].forEach(evtType => {
        categoryCustomInput.addEventListener(evtType, e => e.stopPropagation(), true);
      });
    }

    categorySelect?.addEventListener('change', () => {
      const val = categorySelect.value;
      if (val === 'custom') {
        if (categoryCustomWrap) categoryCustomWrap.style.display = 'flex';
        if (categoryCustomInput) categoryCustomInput.focus();
      } else {
        if (categoryCustomWrap) categoryCustomWrap.style.display = 'none';
      }
      saveCategoryForCurrentVideo();
      updateAdviceIfPossible();
    });

    categoryCustomInput?.addEventListener('input', () => {
      saveCategoryForCurrentVideo();
      updateAdviceIfPossible();
    });

    // Top best posting time banner click -> Switch to Time tab
    document.getElementById('top-best-time-banner')?.addEventListener('click', () => {
      panel.querySelectorAll('.seo-tab').forEach(t => t.classList.remove('active'));
      panel.querySelectorAll('.seo-tab-content').forEach(t => t.classList.remove('active'));
      const timeTab = panel.querySelector('.seo-tab[data-tab="schedule"]');
      if (timeTab) timeTab.classList.add('active');
      document.getElementById('tab-schedule')?.classList.add('active');
    });

    function updateAdviceIfPossible() {
      if (typeof PostingAdvisor !== 'undefined') {
        try {
          const currentTitle = getFieldValue(document.querySelector(SEL.title));
          const advice = PostingAdvisor.getAdvice(
            state.suggestions,
            state.filename || '',
            currentTitle || '',
            state.videoScript || '',
            state.scheduleDayOffset || 0,
            getSelectedCategory()
          );
          renderScheduleAdvice(advice);
        } catch(e) {
          console.warn('[SEO] Advice update error:', e);
        }
      }
    }

    // Nút Dán thể loại 1-click từ Clipboard
    pasteCategoryBtn?.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          if (categoryCustomInput) categoryCustomInput.value = text.trim();
          saveCategoryForCurrentVideo();
          showToast(`✓ Đã dán Thể loại: ${text.trim()}`);
        } else {
          showToast('Clipboard trống! Hãy copy thể loại trước.', 'error');
        }
      } catch (err) {
        showToast('Hãy bấm Ctrl+V để dán trực tiếp', 'error');
      }
    });

    function saveCategoryForCurrentVideo() {
      const cat = getSelectedCategory();
      const key = state.liveKey || detectFilename() || 'default';
      const storageKey = `yt_cat_${key.replace(/[^\w]/g, '_')}`;
      try {
        const data = {};
        data[storageKey] = cat;
        chrome.storage.local.set(data);
      } catch(_) {}
    }

    function loadCategoryForCurrentVideo() {
      const key = state.liveKey || detectFilename() || 'default';
      const storageKey = `yt_cat_${key.replace(/[^\w]/g, '_')}`;
      try {
        chrome.storage.local.get([storageKey], res => {
          const savedCat = res && res[storageKey] ? res[storageKey] : '';
          const select = document.getElementById('seo-category-select');
          const customWrap = document.getElementById('seo-category-custom-wrap');
          const customInput = document.getElementById('seo-category-custom-input');
          if (!select) return;

          if (!savedCat) {
            select.value = '';
            if (customWrap) customWrap.style.display = 'none';
          } else {
            const options = Array.from(select.options).map(o => o.value);
            if (options.includes(savedCat)) {
              select.value = savedCat;
              if (customWrap) customWrap.style.display = 'none';
            } else {
              select.value = 'custom';
              if (customWrap) customWrap.style.display = 'flex';
              if (customInput) customInput.value = savedCat;
            }
          }
          updateAdviceIfPossible();
        });
      } catch(_) {}
    }

    loadCategoryForCurrentVideo();

    // Analyze button
    document.getElementById('analyze-btn')?.addEventListener('click', () => runAnalysis(false));

    // Nút Reset (↻) từng tab độc lập — chỉ làm mới duy nhất tab được chọn
    ['refresh-titles', 'refresh-desc', 'refresh-hashtags', 'refresh-tags', 'refresh-schedule', 'refresh-clip'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetTab = id.replace('refresh-', '');
        runSingleTabRefresh(targetTab);
      });
    });

    // Tab switching + delegated apply/add buttons
    panel?.addEventListener('click', e => {

      // Tabs
      const tab = e.target.closest('.seo-tab');
      if (tab) {
        panel.querySelectorAll('.seo-tab').forEach(t => t.classList.remove('active'));
        panel.querySelectorAll('.seo-tab-content').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById(`tab-${tab.dataset.tab}`)?.classList.add('active');

        // Tự động kích hoạt nút "Hiện thêm" ở YouTube Studio khi chuyển sang Tab Thẻ
        if (tab.dataset.tab === 'tags') {
          ensureTagsExpanded();
        }
        return;
      }

      // Apply title / desc
      const applyBtn = e.target.closest('.apply-btn[data-type]');
      if (applyBtn) {
        const { type, value } = applyBtn.dataset;
        if (type === 'title') { fillField(SEL.title, value); showToast('✓ Đã áp dụng tiêu đề'); }
        if (type === 'desc')  { fillField(SEL.desc,  value); showToast('✓ Đã áp dụng mô tả'); }
        updateScores();
        return;
      }

      // Copy single tag / hashtag
      const copyBtn = e.target.closest('[data-copy-tag]');
      if (copyBtn) {
        const textToCopy = copyBtn.dataset.copyTag;
        if (textToCopy) {
          navigator.clipboard.writeText(textToCopy).then(() => {
            showToast(`✓ Đã copy: "${textToCopy}"`);
            const orig = copyBtn.textContent;
            copyBtn.textContent = '✓';
            setTimeout(() => { copyBtn.textContent = orig; }, 1200);
          });
        }
        return;
      }

      // Copy all suggested tags
      if (e.target.id === 'copy-all-tags-btn') {
        const tags = state.suggestions?.tags || [];
        if (!tags.length) return;
        const joined = tags.map(t => t.text).join(', ');
        navigator.clipboard.writeText(joined).then(() => {
          showToast(`✓ Đã copy ${tags.length} thẻ từ khóa!`);
        });
        return;
      }

      // Thẻ add (to YouTube Tags box)
      const tagAdd = e.target.closest('.tag-add-btn');
      if (tagAdd) { addTagToYoutubeTags(tagAdd.dataset.tag); return; }

      // Add all tags to YouTube Tags box
      if (e.target.id === 'add-all-tags-btn') {
        state.suggestions?.tags?.forEach(t => addTagToYoutubeTags(t.text));
        return;
      }

      // Hashtag add (to YouTube Description box)
      const hashtagAdd = e.target.closest('.hashtag-add-btn');
      if (hashtagAdd) { addHashtagToYoutubeDesc(hashtagAdd.dataset.tag); return; }

      // Add all hashtags to YouTube Description box (xếp nằm ngang nối bằng khoảng trắng)
      if (e.target.id === 'add-all-hashtags-btn') {
        const rawHashtags = (state.suggestions?.hashtags && state.suggestions.hashtags.length > 0)
          ? state.suggestions.hashtags
          : (state.suggestions?.tags || []);
        if (!rawHashtags.length) return;

        const hashtagsToAdd = rawHashtags
          .map(t => {
            const txt = typeof t === 'string' ? t : t?.text;
            const cleaned = (txt || '').replace(/^[,\s#]+|[,\s]+$/g, '').replace(/\s+/g, '');
            return cleaned ? '#' + cleaned : '';
          })
          .filter(Boolean);

        const descInput = document.querySelector(SEL.desc);
        if (!descInput) return;

        let currentDesc = getFieldValue(descInput).trim();
        const existingHashtags = (currentDesc.match(/#[\w\u00C0-\u024F\u1E00-\u1EFF]+/g) || []).map(h => h.toLowerCase());

        const newHashtags = hashtagsToAdd.filter(h => !existingHashtags.includes(h.toLowerCase()));
        if (newHashtags.length === 0) {
          showToast('Tất cả hashtag đã có trong Mô tả');
          return;
        }

        const horizontalHashtags = newHashtags.join(' ');
        const isEndingWithHashtag = /#[\w\u00C0-\u024F\u1E00-\u1EFF]+$/.test(currentDesc);
        const updatedDesc = currentDesc
          ? (isEndingWithHashtag ? `${currentDesc} ${horizontalHashtags}` : `${currentDesc}\n\n${horizontalHashtags}`)
          : horizontalHashtags;

        fillField(SEL.desc, updatedDesc);
        showToast(`✓ Đã thêm ${newHashtags.length} Hashtag vào Mô tả`);
        setTimeout(updateScores, 350);
        return;
      }
    });

    // Watch field changes for real-time scoring using a robust loop
    // YouTube Studio heavily lazy-loads DOM (like #tags-container under "Show More")
    // so attaching event listeners once is unreliable.
    if (!window._seoScoreInterval) {
      window._seoScoreInterval = setInterval(() => {
        if (state.panelInjected && document.getElementById('yt-seo-left-panel')) {
          updateScores();
        }
      }, 1000);
    }
  }

  // ── Run AI analysis ───────────────────────────────────────────────────────
  async function runAnalysis(isAuto = false, isRefresh = false) {
    if (state.isAnalyzing) return;
    state.isAnalyzing = true;

    const btn     = document.getElementById('analyze-btn');
    const btnText = document.getElementById('analyze-btn-text');
    if (btn)     btn.classList.add('loading');
    if (btnText) btnText.textContent = '⏳ Đang phân tích…';

    showShimmer();

    try {
      // Kiểm tra AIAnalyzer đã được load chưa
      if (typeof AIAnalyzer === 'undefined') {
        showToast('⚠ Module AI chưa tải — hãy reload extension', 'error');
        clearShimmer();
        return;
      }

      const scriptContent = state.videoScript || '';
      const currentTitle  = document.querySelector(SEL.title)?.value?.trim() || '';
      const currentDesc   = document.querySelector(SEL.desc)?.value?.trim()  || '';

      // Ưu tiên: filename thực > title field > fallback
      const filenameCtx = state.filename || currentTitle || '';

      // Hiển thị UI đã nhận diện video
      const badgeEl = document.getElementById('detected-file-badge');
      const fnameEl = document.getElementById('detected-filename');
      if (filenameCtx) {
        if (badgeEl) badgeEl.style.display = 'inline-block';
        if (fnameEl) {
          fnameEl.style.display = 'block';
          fnameEl.textContent = `File: ${filenameCtx}`;
        }
      }

      // Gom kịch bản & nội dung chi tiết để AI phân tích chuẩn xác 100%
      const contextHint = [
        scriptContent ? `NỘI DUNG / KỊCH BẢN CHI TIẾT CỦA VIDEO:\n${scriptContent}` : '',
        currentTitle  ? `Tiêu đề video hiện tại: ${currentTitle}`                    : '',
        currentDesc   ? `Mô tả video hiện tại:\n${currentDesc.slice(0, 400)}`       : ''
      ].filter(Boolean).join('\n\n');

      const toneSelect = document.getElementById('seo-tone-select');
      const tone = toneSelect ? toneSelect.value : '';
      const manualCategory = getSelectedCategory();

      console.log('[SEO] Gọi AI:', { filenameCtx, contextHint, manualCategory, isRefresh, tone });

      const result = await AIAnalyzer.analyze({ filename: filenameCtx, contextHint, manualDesc: scriptContent, manualCategory, isRefresh, tone });

      // Service worker trả về {suggestions: ...} còn direct trả về {data: ...}
      const suggestions = result.data || result.suggestions;

      if (result.ok && suggestions) {
        renderSuggestions(suggestions);

        // Badge & toast theo source
        if (isAuto) {
          const badge = document.getElementById('auto-badge');
          if (badge) badge.style.display = 'inline-flex';
        }

        const src = result.source || '';
        if (src.includes('no-key')) {
          showToast('⚙ Chưa nhập API Key — Mở Options để nhập Key Gemini', 'warning');
        } else if (src.startsWith('gemini')) {
          showToast('✦ AI Gemini đã phân tích xong!', 'success');
        } else if (src.includes('api-error') || src.includes('429')) {
          showToast('⚠ API Key bị hết Quota/Lỗi — Đang dùng Gợi ý Offline', 'warning');
        } else {
          showToast('✦ Đã gợi ý theo từ khóa (Offline)', 'success');
        }
      } else {
        showToast('⚠ Không nhận được gợi ý', 'error');
        clearShimmer();
      }

    } catch (err) {
      console.error('[SEO] runAnalysis crash:', err);
      showToast('⚠ Lỗi: ' + (err.message || 'unknown'), 'error');
      clearShimmer();
    } finally {
      state.isAnalyzing = false;
      if (btn)     btn.classList.remove('loading');
      if (btnText) btnText.textContent = '🤖 Phân tích & Gợi ý AI';
    }
  }

  // ── Shimmer loading placeholders ──────────────────────────────────────────
  function showShimmer() {
    ['seo-title-suggestions', 'seo-desc-suggestions', 'seo-hashtags-suggestions', 'seo-tags-suggestions'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = `<div class="loading-shimmer">
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
      </div>`;
    });

    const schedEl = document.getElementById('schedule-advice-content');
    if (schedEl) {
      schedEl.innerHTML = `<div class="loading-shimmer">
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
      </div><div style="text-align:center;padding:8px 0;font-size:10px;color:var(--seo-dim);">⏳ Đang tính toán khung giờ đăng tối ưu...</div>`;
    }

    const clipEl = document.getElementById('clip-summary-content');
    if (clipEl) {
      clipEl.innerHTML = `<div class="loading-shimmer">
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
      </div><div style="text-align:center;padding:8px 0;font-size:10px;color:var(--seo-dim);">⏳ AI đang phân tích tóm tắt clip...</div>`;
    }
  }

  function clearShimmer() {
    ['seo-title-suggestions', 'seo-desc-suggestions', 'seo-hashtags-suggestions', 'seo-tags-suggestions'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        let label = 'gợi ý';
        if (id.includes('title')) label = 'gợi ý tiêu đề';
        else if (id.includes('desc')) label = 'gợi ý mô tả';
        else if (id.includes('hashtags')) label = 'gợi ý Hashtag';
        else if (id.includes('tags')) label = 'gợi ý Thẻ từ khóa';
        el.innerHTML = `<div class="empty-state">Nhấn <strong>Phân tích AI</strong><br>để nhận ${label}</div>`;
      }
    });

    const schedEl = document.getElementById('schedule-advice-content');
    if (schedEl) schedEl.innerHTML = `<div class="empty-state">Nhấn <strong>Phân tích AI</strong><br>để nhận gợi ý giờ đăng</div>`;

    const clipEl = document.getElementById('clip-summary-content');
    if (clipEl) clipEl.innerHTML = `<div class="empty-state">Nhấn <strong>Phân tích AI</strong><br>để xem tóm tắt nội dung clip</div>`;
  }

  function showTabShimmer(targetTab) {
    const idMap = {
      titles: 'seo-title-suggestions',
      desc: 'seo-desc-suggestions',
      hashtags: 'seo-hashtags-suggestions',
      tags: 'seo-tags-suggestions',
      schedule: 'schedule-advice-content',
      clip: 'clip-summary-content'
    };
    const elId = idMap[targetTab];
    if (!elId) return;
    const el = document.getElementById(elId);
    if (el) {
      el.innerHTML = `<div class="loading-shimmer">
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
        <div class="shimmer-line"></div>
      </div><div style="text-align:center;padding:6px 0;font-size:10px;color:var(--seo-dim);">⏳ Đang làm mới dữ liệu...</div>`;
    }
  }

  // ── Render sub-tab functions ───────────────────────────────────────────────
  function renderTitlesTab(titles) {
    const titlesEl = document.getElementById('seo-title-suggestions');
    if (titlesEl && titles) {
      titlesEl.innerHTML = titles.map((t) => `
        <div class="suggestion-item">
          <div class="score-dot" style="color:${scoreColor(t.score)};background:${scoreColor(t.score)}"></div>
          <div class="suggestion-text-wrap">
            <div class="suggestion-text">${escapeHtml(t.text)}</div>
            ${t.reason ? `<div class="suggestion-reason">${escapeHtml(t.reason)}</div>` : ''}
          </div>
          <div class="score-badge" style="color:${scoreColor(t.score)}">${t.score}</div>
          <button class="apply-btn" data-type="title" data-value="${escapeAttr(t.text)}">Dùng</button>
        </div>
      `).join('');
    }
  }

  function renderDescTab(description) {
    const descEl = document.getElementById('seo-desc-suggestions');
    if (descEl && description) {
      const cleanDesc = description.replace(/#[\w\u00C0-\u024F\u1E00-\u1EFF]+/g, '').trim();
      descEl.innerHTML = `
        <div class="desc-preview" style="font-size: 11px; line-height: 1.5; color: var(--seo-text); background: rgba(0,0,0,0.25); padding: 10px; border-radius: 8px; border: 1px solid var(--seo-border); white-space: pre-wrap; margin-bottom: 8px;">${escapeHtml(cleanDesc)}</div>
        <button class="apply-btn full-width" data-type="desc" data-value="${escapeAttr(cleanDesc)}">
          Áp dụng mô tả đầy đủ
        </button>
      `;
    }
  }

  function renderTagsTab(tags) {
    const tagsEl = document.getElementById('seo-tags-suggestions');
    if (tagsEl && tags) {
      const existingTags = getCurrentYoutubeTags();
      tagsEl.innerHTML = `
        <div class="tags-grid">
          ${tags.map(tag => {
            const isAdded = existingTags.includes((tag.text || '').toLowerCase().trim());
            return `
            <div class="tag-chip${isAdded ? ' tag-existing' : ''}">
              <span class="tag-score" style="color:${scoreColor(tag.score)}">${tag.score}</span>
              <span class="tag-name">${escapeHtml(tag.text)}</span>
              ${isAdded ? '<span class="tag-added-badge" title="Đã có trong ô Thẻ">✓ Đã có</span>' : ''}
              <button class="tag-copy-btn" data-copy-tag="${escapeAttr(tag.text)}" title="Copy thẻ này">📋</button>
              <button class="tag-add-btn" data-tag="${escapeAttr(tag.text)}">+</button>
            </div>
            `;
          }).join('')}
        </div>
        <div style="display:flex;gap:6px;margin-top:6px;">
          <button class="apply-btn" id="add-all-tags-btn" style="flex:1;">Thêm tất cả vào ô Thẻ</button>
          <button class="apply-btn secondary-btn" id="copy-all-tags-btn" style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);color:#a5b4fc;" title="Copy tất cả thẻ gợi ý">📋 Copy All</button>
        </div>
      `;
    }
  }

  function renderHashtagsTab(data) {
    const hashtagsEl = document.getElementById('seo-hashtags-suggestions');
    const hashtagList = data.hashtags || (data.tags ? data.tags.map(t => ({ text: t.text.replace(/\s+/g, ''), score: t.score })) : []);
    if (hashtagsEl && hashtagList.length > 0) {
      hashtagsEl.innerHTML = `
        <div class="tags-grid">
          ${hashtagList.map(tag => {
            const clean = tag.text.replace(/^[,\s#]+|[,\s]+$/g, '').replace(/\s+/g, '');
            const displayTag = clean ? '#' + clean : tag.text;
            return `
            <div class="tag-chip">
              <span class="tag-score" style="color:${scoreColor(tag.score)}">${tag.score}</span>
              <span class="tag-name">${escapeHtml(displayTag)}</span>
              <button class="tag-copy-btn" data-copy-tag="${escapeAttr(displayTag)}" title="Copy hashtag">📋</button>
              <button class="hashtag-add-btn" data-tag="${escapeAttr(clean)}">+</button>
            </div>
            `;
          }).join('')}
        </div>
        <button class="apply-btn full-width" id="add-all-hashtags-btn">Thêm tất cả Hashtag vào Mô tả</button>
      `;
    }
  }

  // ── Single-Tab Refresh Handler ──────────────────────────────────────────────
  async function runSingleTabRefresh(targetTab) {
    const btn = document.getElementById(`refresh-${targetTab}`);
    if (btn) btn.classList.add('spinning');

    // Chỉ làm mới hiệu ứng shimmer trên DUY NHẤT tab được chọn
    showTabShimmer(targetTab);

    try {
      const scriptContent = state.videoScript || '';
      const currentTitle  = getFieldValue(document.querySelector(SEL.title)) || '';
      const currentDesc   = getFieldValue(document.querySelector(SEL.desc))  || '';
      const filenameCtx   = state.filename || currentTitle || '';
      const contextHint   = [
        scriptContent ? `NỘI DUNG / KỊCH BẢN CHI TIẾT CỦA VIDEO:\n${scriptContent}` : '',
        currentTitle  ? `Tiêu đề video hiện tại: ${currentTitle}`                    : '',
        currentDesc   ? `Mô tả video hiện tại:\n${currentDesc.slice(0, 400)}`       : ''
      ].filter(Boolean).join('\n\n');

      const toneSelect = document.getElementById('seo-tone-select');
      const tone = toneSelect ? toneSelect.value : '';
      const manualCategory = getSelectedCategory();

      // Nếu tab là schedule (Time), chỉ tính toán lại giờ đăng cục bộ mà không tốn Quota AI!
      if (targetTab === 'schedule') {
        if (typeof PostingAdvisor !== 'undefined') {
          const advice = PostingAdvisor.getAdvice(
            state.suggestions,
            state.filename || '',
            currentTitle || '',
            state.videoScript || '',
            state.scheduleDayOffset || 0,
            manualCategory
          );
          renderScheduleAdvice(advice);
          showToast('↻ Đã cập nhật lại giờ đăng!');
        }
        return;
      }

      // Với các tab khác, gọi AI với isRefresh = true và targetTab cụ thể
      const result = await AIAnalyzer.analyze({
        filename: filenameCtx,
        contextHint,
        manualDesc: scriptContent,
        manualCategory,
        isRefresh: true,
        targetTab,
        tone
      });

      const newSuggestions = result.data || result.suggestions;
      if (result.ok && newSuggestions) {
        if (!state.suggestions) state.suggestions = {};

        if (targetTab === 'titles' && newSuggestions.titles) {
          state.suggestions.titles = newSuggestions.titles;
          renderTitlesTab(state.suggestions.titles);
          showToast('↻ Đã làm mới 5 Tiêu đề!');
        } else if (targetTab === 'desc' && newSuggestions.description) {
          state.suggestions.description = newSuggestions.description;
          renderDescTab(state.suggestions.description);
          showToast('↻ Đã làm mới Mô tả!');
        } else if (targetTab === 'hashtags' && (newSuggestions.hashtags || newSuggestions.tags)) {
          state.suggestions.hashtags = newSuggestions.hashtags || newSuggestions.tags;
          renderHashtagsTab(state.suggestions);
          showToast('↻ Đã làm mới danh sách Hashtag!');
        } else if (targetTab === 'tags' && newSuggestions.tags) {
          state.suggestions.tags = newSuggestions.tags;
          renderTagsTab(state.suggestions.tags);
          showToast('↻ Đã làm mới danh sách Thẻ từ khóa!');
        } else if (targetTab === 'clip') {
          if (newSuggestions.video_summary) state.suggestions.video_summary = newSuggestions.video_summary;
          renderClipSummary(state.suggestions);
          showToast('↻ Đã làm mới tóm tắt Clip!');
        }
      } else {
        showToast('⚠ Không tạo lại được dữ liệu phần này', 'warning');
      }
    } catch(err) {
      console.error('[SEO] Single tab refresh crash:', err);
      showToast('⚠ Lỗi khi làm mới: ' + (err.message || 'unknown'), 'error');
    } finally {
      if (btn) btn.classList.remove('spinning');
    }
  }

  // ── Render suggestions ────────────────────────────────────────────────────
  function renderSuggestions(data) {
    if (!data) return;
    state.suggestions = data;
    state.keywords    = data.keywords || [];

    renderTitlesTab(data.titles);
    renderDescTab(data.description);
    renderTagsTab(data.tags);
    renderHashtagsTab(data);

    // ── Gợi ý giờ đăng (PostingAdvisor — dựa trên search_intent của Rulebook) ──
    if (typeof PostingAdvisor !== 'undefined') {
      try {
        const currentTitle = getFieldValue(document.querySelector(SEL.title));
        const manualCat = getSelectedCategory();
        const advice = PostingAdvisor.getAdvice(
          data,
          state.filename || '',
          currentTitle || '',
          state.videoScript || '',
          state.scheduleDayOffset || 0,
          manualCat
        );
        renderScheduleAdvice(advice);
      } catch(e) {
        console.warn('[SEO] PostingAdvisor error:', e);
      }
    }

    // ── Tóm tắt AI Clip ───────────────────────────────────────────────────────
    renderClipSummary(data);

    // ── Lưu phiên AI gần nhất để chia sẻ sang Facebook Reels (Cross-Platform Cache) ──
    try {
      const sessionToShare = {
        filename: state.filename || '',
        titles: data.titles || [],
        hashtags: data.hashtags || [],
        tags: data.tags || [],
        video_summary: data.video_summary || null,
        videoScript: state.videoScript || '',
        category: getSelectedCategory(),
        tone: document.getElementById('seo-tone-select')?.value || '',
        timestamp: Date.now(),
        sourcePlatform: 'youtube'
      };
      chrome.storage.local.set({ latest_ai_session: sessionToShare });
      console.log('[SEO Assistant] Đã lưu latest_ai_session sang cache để đồng bộ sang Facebook Reels');
    } catch (_) {}

    updateScores();
  }

  // ── Update Top Posting Time Banner ────────────────────────────────────────
  function updateTopPostingTime(advice) {
    const banner = document.getElementById('top-best-time-banner');
    const valEl  = document.getElementById('top-best-time-val');
    const subEl  = document.getElementById('top-best-time-sub');

    if (!banner || !valEl || !subEl) return;

    if (!advice || !advice.available || !advice.slots) {
      banner.style.display = 'none';
      return;
    }

    const available = advice.slots.filter(s => !s.isPast);
    const bestSlot  = available.find(s => s.isBest) || available[0] || advice.slots[0];

    if (bestSlot) {
      banner.style.display = 'block';
      const dayLabel = advice.isToday ? 'hôm nay' : advice.targetDayName;
      valEl.textContent = `${bestSlot.time} (${dayLabel})`;
      const countdownStr = (bestSlot.countdown && bestSlot.countdown !== 'Đã qua') ? ` • Còn ${bestSlot.countdown}` : '';
      subEl.textContent = `⚡ Peak ${bestSlot.peakTime}${countdownStr}`;
    } else if (advice.goldenHoursDisplay) {
      banner.style.display = 'block';
      const firstPeak = advice.goldenHoursDisplay.split(',')[0].trim();
      valEl.textContent = `${firstPeak} (${advice.targetDayName})`;
      subEl.textContent = `⚡ Peak ${firstPeak}`;
    } else {
      banner.style.display = 'none';
    }
  }

  // ── Render Schedule Advice ────────────────────────────────────────────────
  function renderScheduleAdvice(advice) {
    updateTopPostingTime(advice);

    const el = document.getElementById('schedule-advice-content');
    if (!el) return;

    if (!advice || !advice.available) {
      el.innerHTML = `
        <div class="empty-state" style="padding: 16px 8px;">
          <div style="font-size: 22px; margin-bottom: 8px;">📅</div>
          <div>${escapeHtml(advice?.reason || 'Nhấn Phân tích AI để nhận gợi ý giờ đăng')}</div>
        </div>`;
      return;
    }

    // ── Day Picker (7 nút: Hôm nay + 6 ngày tiếp theo) ───────────────────
    const dayPickerHtml = advice.weekDays ? `
      <div style="margin-bottom:10px;">
        <div style="font-size:9px;color:var(--seo-dim);margin-bottom:5px;font-weight:600;">📆 Chọn ngày xem lịch đăng:</div>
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

    // ── Intent Badge ───────────────────────────────────────────────────
    const intentBadge = `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding:8px 10px;background:rgba(0,0,0,0.3);border-radius:8px;border:1px solid ${escapeHtml(advice.intentColor)}33;">
        <span style="font-size:18px">${advice.intentEmoji}</span>
        <div style="flex:1">
          <div style="font-size:11px;font-weight:700;color:${escapeHtml(advice.intentColor)}">${escapeHtml(advice.intentLabel)}</div>
          <div style="font-size:9px;color:var(--seo-dim);margin-top:1px">
            ${advice.confidenceSource === 'Gemini AI (Rulebook)'
              ? '✦ Xác định bởi Gemini AI (SEO Rulebook v1.0)'
              : `Keyword scoring — độ tin cậy ${advice.confidence}%`}
          </div>
        </div>
        <div style="font-size:9px;background:${escapeHtml(advice.intentColor)}22;color:${escapeHtml(advice.intentColor)};padding:2px 6px;border-radius:4px;border:1px solid ${escapeHtml(advice.intentColor)}44;font-weight:600">${escapeHtml(advice.intent)}</div>
      </div>`;

    // ── Slot cards ────────────────────────────────────────────────────
    const noSlotMsg = advice.isToday
      ? 'Tất cả slot hôm nay đã qua — chọn ngày khác bên trên'
      : `Không có slot phù hợp cho ${escapeHtml(advice.targetDayName)}`;

    const availableSlots = advice.slots.filter(s => !s.isPast);
    const passedSlots    = advice.slots.filter(s =>  s.isPast);

    const slotsHtml = (
      availableSlots.length === 0
        ? `<div style="font-size:11px;color:var(--seo-dim);text-align:center;padding:10px 0;">${noSlotMsg}</div>`
        : availableSlots.map(s => `
          <div style="display:flex;align-items:center;gap:8px;padding:8px 10px;
               background:${s.isBest ? 'rgba(16,185,129,0.08)' : 'rgba(255,255,255,0.03)'};
               border:1px solid ${s.isBest ? 'rgba(16,185,129,0.3)' : 'var(--seo-border)'};
               border-radius:8px;margin-bottom:6px;">
            <div style="text-align:center;min-width:46px">
              <div style="font-size:17px;font-weight:800;color:${s.isBest ? '#10b981' : '#f1f5f9'};line-height:1">${escapeHtml(s.time)}</div>
              <div style="font-size:8px;color:#10b981;margin-top:2px;font-weight:600;">Nên đăng</div>
            </div>
            <div style="flex:1;min-width:0">
              <div style="font-size:9px;color:var(--seo-dim);margin-top:2px">⏳ Đăng trước để kịp peak viewers lúc <strong style="color:#f59e0b">${escapeHtml(s.peakTime)}</strong></div>
              ${!advice.isToday ? '' : `<div style="font-size:9px;color:var(--seo-dim);margin-top:1px">🕐 Còn ${escapeHtml(s.countdown)}</div>`}
            </div>
          </div>`).join('')
    ) + (
      passedSlots.length > 0 ? `
        <div style="font-size:9px;color:var(--seo-dim);margin-top:4px;margin-bottom:3px;opacity:0.6">Slot đã qua hôm nay:</div>
        ${passedSlots.map(s => `
          <div style="display:flex;align-items:center;gap:8px;padding:6px 10px;
               background:rgba(0,0,0,0.15);
               border:1px solid rgba(255,255,255,0.04);
               border-radius:8px;margin-bottom:4px;opacity:0.45;">
            <div style="text-align:center;min-width:46px">
              <div style="font-size:15px;font-weight:700;color:#64748b;line-height:1;text-decoration:line-through;">${escapeHtml(s.time)}</div>
              <div style="font-size:8px;color:#475569;margin-top:2px;">đã qua</div>
            </div>
            <div style="flex:1;font-size:9px;color:#475569;">Peak lúc ${escapeHtml(s.peakTime)}</div>
          </div>`).join('')}` : ''
    );

    // ── Meta stats ────────────────────────────────────────────────────
    const metaHtml = `
      <div style="margin-top:8px;padding:8px 10px;background:rgba(0,0,0,0.2);border-radius:8px;border:1px solid var(--seo-border)">
        <div style="font-size:10px;color:var(--seo-dim);margin-bottom:4px;font-weight:600;">📊 Thống kê theo thể loại</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:9px;color:var(--seo-dim);">
          <div>📅 Ngày tốt: <span style="color:var(--seo-text)">${escapeHtml(advice.bestDays.join(', '))}</span></div>
          <div>📈 Retention: <span style="color:var(--seo-text)">${escapeHtml(advice.retentionExpect)}</span></div>
          <div>🔔 Tần suất: <span style="color:var(--seo-text)">${escapeHtml(advice.frequency)}</span></div>
          <div>⏰ Peak: <span style="color:var(--seo-text)">${escapeHtml(advice.goldenHoursDisplay)}</span></div>
        </div>
        <div style="margin-top:6px;font-size:9px;color:var(--seo-dim);border-top:1px solid var(--seo-border);padding-top:5px;">💡 ${escapeHtml(advice.reasoning)}</div>
      </div>
      <div style="margin-top:6px;font-size:9px;color:var(--seo-dim);text-align:center;opacity:0.7">
        📘 Dựa trên nghiên cứu hành vi người dùng + SEO Rulebook v1.0
      </div>`;

    el.innerHTML = dayPickerHtml + intentBadge +
      `<div style="font-size:10px;color:var(--seo-dim);margin-bottom:6px;font-weight:600;">
        ⏱ Nên đăng lúc nào? <span style="font-weight:400;font-size:9px;">(YouTube cần 1–2h index trước peak)</span>
      </div>` +
      slotsHtml + metaHtml;

    // ── Gắn event cho day picker buttons (dùng delegation qua el chứa) ─────
    el.querySelectorAll('.schedule-day-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const offset = parseInt(btn.dataset.dayOffset, 10);
        if (isNaN(offset)) return;
        state.scheduleDayOffset = offset;
        // Tính lại advice với ngày mới (dùng lại scheduleConfig đã có)
        if (state.suggestions && typeof PostingAdvisor !== 'undefined') {
          try {
            const currentTitle = getFieldValue(document.querySelector(SEL.title));
            const newAdvice = PostingAdvisor.getAdvice(
              state.suggestions,
              state.filename || '',
              currentTitle || '',
              state.videoScript || '',
              offset
            );
            renderScheduleAdvice(newAdvice);
          } catch(err) {
            console.warn('[SEO] Day picker error:', err);
          }
        }
      });
    });
  }

  // ── Render Clip AI Summary ────────────────────────────────────────────────
  function renderClipSummary(data) {
    const el = document.getElementById('clip-summary-content');
    if (!el) return;

    if (!data) {
      el.innerHTML = `<div class="empty-state">Nhấn <strong>Phân tích AI</strong><br>để xem tóm tắt nội dung clip</div>`;
      return;
    }

    const currentTitle = getFieldValue(document.querySelector(SEL.title)) || state.filename || 'Video';
    let summaryObj = data.video_summary;
    const manualCat = getSelectedCategory();

    if (!summaryObj) {
      // Fallback nếu AI chưa trả về video_summary
      let category = manualCat || 'Giải Trí / Trend / Vlog';
      if (!manualCat) {
        if (data.search_intent === 'HIGHLIGHT') category = 'Highlight / Gameplay / Esports';
        else if (data.search_intent === 'HOW-TO') category = 'Hướng Dẫn / Giáo Dục';
        else if (data.search_intent === 'REVIEW') category = 'Review / Đánh Giá';
        else if (data.search_intent === 'NEWS') category = 'Tin Tức / Thời Sự';
      }

      summaryObj = {
        category,
        summary: data.description ? data.description.slice(0, 220) + '...' : `Nội dung tổng hợp chi tiết về ${currentTitle}`,
        core_focus: data.primary_keyword ? `Tập trung chính vào từ khóa: "${data.primary_keyword}"` : `Trọng tâm chính tập trung vào ${currentTitle}`
      };
    } else if (manualCat) {
      summaryObj.category = manualCat;
    }

    el.innerHTML = `
      <div style="padding: 2px 0;">
        <!-- Thể loại -->
        <div style="padding:10px 12px;background:rgba(0,0,0,0.3);border-radius:10px;border:1px solid var(--seo-border);margin-bottom:10px;">
          <div style="font-size:10px;font-weight:700;color:var(--seo-accent);margin-bottom:6px;display:flex;align-items:center;gap:6px;text-transform:uppercase;letter-spacing:0.5px;">
            <span>🏷️</span> Thể loại Video
          </div>
          <div style="font-size:12px;font-weight:700;color:#ffffff;background:rgba(99,102,241,0.18);padding:7px 10px;border-radius:7px;border:1px solid rgba(99,102,241,0.35);display:flex;align-items:center;gap:6px;">
            <span>🎬</span> ${escapeHtml(summaryObj.category)}
          </div>
        </div>

        <!-- Nội dung bài đăng (Tóm tắt AI) -->
        <div style="padding:10px 12px;background:rgba(0,0,0,0.3);border-radius:10px;border:1px solid var(--seo-border);margin-bottom:10px;">
          <div style="font-size:10px;font-weight:700;color:#10b981;margin-bottom:6px;display:flex;align-items:center;gap:6px;text-transform:uppercase;letter-spacing:0.5px;">
            <span>📝</span> Nội dung bài đăng (Tóm tắt AI)
          </div>
          <div style="font-size:11px;color:#cbd5e1;line-height:1.55;background:rgba(16,185,129,0.08);padding:9px 11px;border-radius:7px;border:1px solid rgba(16,185,129,0.22);">
            ${escapeHtml(summaryObj.summary)}
          </div>
        </div>

        <!-- Trọng tâm chính nhất -->
        <div style="padding:10px 12px;background:rgba(0,0,0,0.3);border-radius:10px;border:1px solid var(--seo-border);margin-bottom:10px;">
          <div style="font-size:10px;font-weight:700;color:#f59e0b;margin-bottom:6px;display:flex;align-items:center;gap:6px;text-transform:uppercase;letter-spacing:0.5px;">
            <span>🎯</span> Trọng tâm chính nhất
          </div>
          <div style="font-size:11px;font-weight:600;color:#fef08a;background:rgba(245,158,11,0.12);padding:9px 11px;border-radius:7px;border:1px solid rgba(245,158,11,0.3);line-height:1.45;">
            ${escapeHtml(summaryObj.core_focus)}
          </div>
        </div>

        <div style="font-size:9px;color:var(--seo-dim);text-align:center;margin-top:8px;opacity:0.7">
          🤖 Phân tích tổng hợp bởi AI dựa trên file & kịch bản đã tải lên
        </div>
      </div>
    `;
  }

  // ── Update scores & rings ─────────────────────────────────────────────────
  function updateScores() {
    const v      = getValues();
    const scores = SEOScorer.scoreAll(v.title, v.desc, v.tags, state.keywords);

    // Tính % điểm Hashtags có trong Mô tả (3-5 hashtag = 100%)
    const hashtagMatches = (v.desc || '').match(/#[\w\u00C0-\u024F\u1E00-\u1EFF]+/g) || [];
    const hashtagPercent = Math.min(Math.round((hashtagMatches.length / 4) * 100), 100);

    // Big score
    const valEl   = document.getElementById('seo-score-val');
    const gradeEl = document.getElementById('seo-grade');
    if (valEl)   { valEl.textContent = scores.overall.score; valEl.style.color = scores.overall.gradeColor; }
    if (gradeEl) { gradeEl.textContent = scores.overall.grade; gradeEl.style.color = scores.overall.gradeColor; }

    // Rings (Vòng lớn Tổng thể bên trái + 4 Vòng nhỏ bên phải: Tiêu đề, Mô tả, Hashtag, Thẻ)
    setRing('ring-big-overall', scores.overall.score, RING_BIG_CIRC);
    setRing('ring-title',       scores.title.percent, RING_CIRC);
    setRing('ring-desc',        scores.description.percent, RING_CIRC);
    setRing('ring-hashtags',    hashtagPercent, RING_CIRC);
    setRing('ring-tags',        scores.tags.percent, RING_CIRC);

    // Checklists
    renderChecklist('checklist-title', scores.title.details);
    renderChecklist('checklist-desc',  scores.description.details);
    renderChecklist('checklist-tags',  scores.tags.details);

    // Priority Fixes
    const pfSection = document.getElementById('priority-fixes-section');
    if (pfSection && scores.priorityFixes && scores.priorityFixes.length > 0) {
      pfSection.style.display = 'block';
      const pfEl = document.getElementById('checklist-priority-fixes');
      if (pfEl) {
        pfEl.innerHTML = scores.priorityFixes.map(f => `
          <div class="check-item neutral" style="align-items: flex-start; padding: 6px 8px;">
            <span class="check-icon" style="margin-top:2px;">${f.level}</span>
            <div class="check-label" style="font-weight: 500; color: #e2e8f0; line-height: 1.4;">${f.label}</div>
          </div>
        `).join('');
      }
    } else if (pfSection) {
      pfSection.style.display = 'none';
    }
  }

  function setRing(id, percent, circ = RING_CIRC) {
    const el = document.getElementById(id);
    if (!el) return;
    const circle = el.querySelector('.ring-progress');
    const label  = el.querySelector('.ring-value');
    if (!circle) return;

    const offset = circ - (percent / 100) * circ;
    const color  = scoreColor(percent);
    circle.style.strokeDashoffset = offset;
    circle.style.stroke = color;
    if (label) {
      label.textContent = percent + '%';
      label.style.color = color;
    }
  }

  function renderChecklist(id, details) {
    const el = document.getElementById(id);
    if (!el || !details) return;
    el.innerHTML = details.map(d => `
      <div class="check-item ${d.pass===true?'pass':d.pass===false?'fail':'neutral'}">
        <span class="check-icon">${d.pass===true?'✓':d.pass===false?'✗':'○'}</span>
        <div class="check-label">${d.label}${d.hint?`<span class="check-hint">${d.hint}</span>`:''}</div>
      </div>
    `).join('');
  }

  // ── Toast ─────────────────────────────────────────────────────────────────
  function showToast(msg, type = 'success') {
    let t = document.getElementById('seo-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'seo-toast';
      document.body.appendChild(t);
    }
    t.className = `seo-toast ${type}`;
    t.textContent = msg;
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); }, 2800);
  }

  // ── Detect filename from page (robust multi-strategy) ───────────────────────
  function detectFilename() {
    const videoExtRe = /[\w\-. ()]+\.(mp4|mov|avi|mkv|webm|wmv|flv|m4v|3gp)/i;

    // Chỉ tìm bên trong cửa sổ dialog upload/edit ĐANG MỞ (tránh quét nhầm danh sách video phía dưới trang nền)
    const dialogs = document.querySelectorAll(SEL.uploadDlg);
    let activeDlg = null;
    for (const d of dialogs) {
      const rect = d.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0 || document.body.contains(d)) {
        activeDlg = d;
        break;
      }
    }

    const root = activeDlg || document;

    // Strategy 1: Tìm ô hiển thị tên tệp cụ thể trong YouTube Studio dialog
    const studioSelectors = [
      '#file-name',
      '.file-name',
      '[id*="file-name"]',
      '[class*="file-name"]',
      'ytcp-video-upload-progress',
      '.ytcp-video-upload-progress',
      '[class*="upload"][class*="filename"]'
    ];
    for (const s of studioSelectors) {
      const el = root.querySelector(s);
      const text = el?.textContent?.trim();
      if (text) {
        const m = text.match(videoExtRe);
        if (m) return m[0];
      }
    }

    // Strategy 2: Quét các phần tử văn bản ngắn BÊN TRONG DIALOG ĐANG MỞ
    const elementsInDlg = root.querySelectorAll('span, p, div, label, ytcp-ve, yt-formatted-string');
    for (const el of elementsInDlg) {
      const text = el.textContent?.trim() || '';
      if (text.length > 3 && text.length < 120) {
        const m = text.match(videoExtRe);
        if (m) return m[0];
      }
    }

    // Strategy 3: Lấy ô tiêu đề hiện tại BÊN TRONG DIALOG
    const titleEl = root.querySelector(SEL.title) || document.querySelector(SEL.title);
    const titleVal = getFieldValue(titleEl)?.trim();
    if (titleVal && titleVal.length > 1) return titleVal;

    return '';
  }

  // Lấy định danh cố định của video (tên file .mp4 hoặc Video ID URL), KHÔNG phụ thuộc vào việc người dùng bấm áp dụng tiêu đề
  function getVideoIdentity() {
    // 1. Nếu URL có Video ID (trang edit video của YouTube Studio)
    const urlMatch = window.location.href.match(/studio\.youtube\.com\/video\/([\w\-]+)\/edit/i);
    if (urlMatch) return `yt_video_${urlMatch[1]}`;

    // 2. Tìm tên file thực trong dialog upload (.mp4, .mov...)
    const filename = detectFilename();
    if (filename && /\.(mp4|mov|avi|mkv|webm|wmv|flv|m4v|3gp)/i.test(filename)) {
      return `yt_file_${filename.toLowerCase()}`;
    }

    // 3. Fallback: Dùng tên file/tiêu đề ban đầu. Nếu đã khởi tạo liveKey thì giữ nguyên liveKey (không reset khi đổi tiêu đề)
    if (state.liveKey) return state.liveKey;
    const initialTitle = filename || getFieldValue(document.querySelector(SEL.title)) || 'default';
    return `yt_init_${initialTitle.toLowerCase().slice(0, 50)}`;
  }

  // ── Main Controller ───────────────────────────────────────────────────────
  // Panel tồn tại XUYÊN SUỐT toàn bộ luồng upload (step 1 → 2 → 3).
  // Chỉ tắt khi CHẮC CHẮN không còn upload/edit dialog nào trên trang.
  // Dùng debounce để tránh false-negative khi YouTube re-render DOM giữa các bước.

  let _hideDebounceTimer = null;
  const HIDE_DEBOUNCE_MS = 5000; // chờ 5s trước khi thực sự xóa panel để tránh giật khi chuyển step

  // Kiểm tra xem đây có thực sự là một lượt upload / video MỚI KHÁC BẬT LÊN không
  function isDifferentVideoSession(prevKey, newKey) {
    if (!prevKey || !newKey) return false;
    const pk = prevKey.toLowerCase();
    const nk = newKey.toLowerCase();
    if (pk === nk) return false;

    // 1. Nếu cửa sổ upload dialog vẫn đang mở trên trang -> Chắc chắn là cùng 1 lượt upload video!
    if (document.querySelector('ytcp-uploads-dialog')) {
      return false;
    }

    // 2. Nâng cấp định danh trong cùng session (yt_init_... -> yt_file_... -> yt_video_...) -> Cùng 1 video
    if (pk.startsWith('yt_init_') && (nk.startsWith('yt_file_') || nk.startsWith('yt_video_'))) return false;
    if (pk.startsWith('yt_file_') && nk.startsWith('yt_video_')) return false;

    // 3. Cùng loại key nhưng ID/File khác hẳn -> Thực sự đổi sang video khác
    if (pk.startsWith('yt_video_') && nk.startsWith('yt_video_') && pk !== nk) return true;
    if (pk.startsWith('yt_file_') && nk.startsWith('yt_file_') && pk !== nk) return true;

    return false;
  }

  // Kiểm tra có bất kỳ dấu hiệu nào của upload/edit flow không
  function isUploadFlowActive() {
    // 1. Selector gốc — dialog chính hoặc editor
    const primarySelectors = [
      'ytcp-uploads-dialog',
      'ytcp-video-edit-details',
      'ytcp-video-metadata-editor',
      'ytcp-bulk-actions-editor'
    ];
    for (const sel of primarySelectors) {
      const el = document.querySelector(sel);
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) return true;
        // Có trong DOM nhưng kích thước 0 → có thể đang transition giữa step
        // → vẫn coi là "active" (sẽ được debounce xử lý)
        if (document.body.contains(el)) return true;
      }
    }

    // 2. Fallback: kiểm tra URL — YouTube Studio edit page
    const url = window.location.href;
    if (url.includes('studio.youtube.com/video/') && url.includes('/edit')) return true;

    // 3. Fallback: có ô title/desc của upload form trong DOM không?
    const titleEl = document.querySelector(SEL.title);
    const descEl  = document.querySelector(SEL.desc);
    if (titleEl || descEl) return true;

    // 4. Fallback: nút "Đăng bài" / "Lên lịch" / "Lưu" còn trên trang không?
    const publishBtns = document.querySelectorAll(
      'ytcp-button[id*="done-button"], ytcp-button[id*="publish"], ' +
      'ytcp-button[id*="schedule"], #done-button, #publish-button'
    );
    for (const btn of publishBtns) {
      if (btn.offsetParent !== null) return true; // visible
    }

    return false;
  }

  let _enabledYoutube = true;
  chrome.storage.sync.get(['enableYoutube'], (res) => {
    if (res && res.enableYoutube !== undefined) _enabledYoutube = res.enableYoutube;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.enableYoutube !== undefined) {
      _enabledYoutube = changes.enableYoutube.newValue !== false;
      if (!_enabledYoutube && state.panelInjected) {
        document.getElementById('yt-seo-left-panel')?.remove();
        state.panelInjected = false;
      }
    }
  });

  setInterval(() => {
    if (!_enabledYoutube) return;

    const active = isUploadFlowActive();

    if (active) {
      // Hủy bỏ debounce xóa nếu đang đếm ngược
      if (_hideDebounceTimer) {
        clearTimeout(_hideDebounceTimer);
        _hideDebounceTimer = null;
      }

      if (!state.panelInjected) {
        // ── Lần đầu mở panel ─────────────────────────────────────────────
        state.panelInjected = true;
        state.filename = detectFilename();
        state.liveKey  = getVideoIdentity();
        injectPanel();
        setTimeout(updateScores, 1200);
        setTimeout(updateScores, 3000);
      } else {
        // ── Panel đã mở: kiểm tra xem người dùng có thực sự mở VIDEO MỚI KHÁC không ──
        const liveKey = getVideoIdentity();
        const prevKey = (state.liveKey || '').toLowerCase();

        if (liveKey && liveKey !== prevKey) {
          if (isDifferentVideoSession(prevKey, liveKey)) {
            // Chỉ khi thực sự ĐỔI SANG VIDEO MỚI KHÁC mới reset giao diện!
            console.log('[SEO Assistant] Phát hiện đổi video mới:', prevKey, '→', liveKey);
            state.liveKey        = liveKey;
            state.filename       = detectFilename() || liveKey;
            state.suggestions    = null;
            state.autoAnalyzed   = false;
            state.scheduleDayOffset = 0;
            state.videoScript    = '';

            // 1. Xóa sạch kết quả cũ, reset các tab về trạng thái chờ bấm Phân tích AI
            clearShimmer();

            // 2. Kiểm tra kịch bản & thể loại riêng của video MỚI (nếu có)
            const storageKey = `yt_script_${liveKey.replace(/[^\w]/g, '_')}`;
            try {
              loadCategoryForCurrentVideo();
              chrome.storage.local.get([storageKey], res => {
                if (res && res[storageKey]) {
                  state.videoScript = res[storageKey];
                }
                const scriptTextarea = document.getElementById('script-textarea');
                if (scriptTextarea) scriptTextarea.value = state.videoScript || '';
                const btn = document.getElementById('seo-gear-btn');
                const icon = document.getElementById('script-btn-icon');
                const text = document.getElementById('script-btn-text');
                const badgeFooter = document.getElementById('rulebook-badge-footer');
                if (!state.videoScript) {
                  if (btn) btn.classList.remove('has-script');
                  if (icon) icon.textContent = '📝';
                  if (text) text.textContent = 'Thêm Kịch bản / Nội dung Video';
                  if (badgeFooter) {
                    badgeFooter.style.flexDirection = 'row';
                    badgeFooter.style.alignItems = 'center';
                    badgeFooter.innerHTML = `<span class="rulebook-icon">📘</span><span>Đã áp dụng quy tắc <strong>YouTube SEO Rulebook v1.0</strong></span>`;
                  }
                }
              });
            } catch(_) {}

            // 3. Cập nhật badge hiển thị file tên mới
            const fnameEl = document.getElementById('detected-filename');
            const badgeEl = document.getElementById('detected-file-badge');
            if (state.filename) {
              if (badgeEl) badgeEl.style.display = 'inline-block';
              if (fnameEl) { fnameEl.style.display = 'block'; fnameEl.textContent = `File: ${state.filename}`; }
            }
          } else {
            // Cùng 1 video upload session (nâng cấp định danh từ temp key sang filename/video ID)
            // Cập nhật liveKey và filename mà KHÔNG XÓA gợi ý state.suggestions!
            state.liveKey = liveKey;
            const newFname = detectFilename();
            if (newFname) state.filename = newFname;

            const fnameEl = document.getElementById('detected-filename');
            const badgeEl = document.getElementById('detected-file-badge');
            if (state.filename) {
              if (badgeEl) badgeEl.style.display = 'inline-block';
              if (fnameEl) { fnameEl.style.display = 'block'; fnameEl.textContent = `File: ${state.filename}`; }
            }
          }
        }
      }
    } else {
      // Không thấy dialog → debounce 5s rồi mới xóa
      if (state.panelInjected && !_hideDebounceTimer) {
        _hideDebounceTimer = setTimeout(() => {
          _hideDebounceTimer = null;
          if (!isUploadFlowActive()) {
            document.getElementById('yt-seo-left-panel')?.remove();
            state.panelInjected  = false;
            state.suggestions    = null;
            state.autoAnalyzed   = false;
            state.scheduleDayOffset = 0;
            state.liveKey        = '';
          }
        }, HIDE_DEBOUNCE_MS);
      }
    }
  }, 800);

})();
