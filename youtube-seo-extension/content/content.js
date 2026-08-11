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
    autoAnalyzed: false  // prevent double auto-trigger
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

        <!-- Tabs (Thứ tự mới: Tiêu đề -> Mô tả -> Hashtag -> Thẻ -> Điểm) -->
        <div class="seo-tabs">
          <button class="seo-tab active" data-tab="titles">Tiêu đề</button>
          <button class="seo-tab" data-tab="desc">Mô tả</button>
          <button class="seo-tab" data-tab="hashtags">Hashtag</button>
          <button class="seo-tab" data-tab="tags">Thẻ</button>
          <button class="seo-tab" data-tab="score">Điểm</button>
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

      </div><!-- /panel-body -->
    `;

    document.body.appendChild(panel);

    bindEvents();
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

    try {
      chrome.storage.local.get(['yt_video_script'], res => {
        if (res?.yt_video_script) {
          state.videoScript = res.yt_video_script;
          if (scriptTextarea) scriptTextarea.value = res.yt_video_script;
          updateScriptIndicator();
        }
      });
    } catch(_) {}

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

    // Nút Lưu kịch bản
    saveScriptBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const val = scriptTextarea?.value?.trim() || '';
      state.videoScript = val;
      try { chrome.storage.local.set({ yt_video_script: val }); } catch(_) {}
      updateScriptIndicator();
      if (inlineContainer) inlineContainer.style.display = 'none';
      showToast(val ? '✓ Đã lưu kịch bản video cho AI' : 'Đã xóa kịch bản video');
    });

    // Nút Xóa kịch bản
    clearScriptBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (scriptTextarea) scriptTextarea.value = '';
      state.videoScript = '';
      try { chrome.storage.local.remove('yt_video_script'); } catch(_) {}
      updateScriptIndicator();
      showToast('Đã xóa kịch bản video');
    });

    // Analyze button
    document.getElementById('analyze-btn')?.addEventListener('click', () => runAnalysis(false));

    // Refresh buttons re-trigger analysis with isRefresh = true
    ['refresh-titles','refresh-desc','refresh-tags','refresh-hashtags'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', () => {
        const btn = document.getElementById(id);
        btn.classList.add('spinning');
        runAnalysis(false, true).finally(() => btn.classList.remove('spinning'));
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

      console.log('[SEO] Gọi AI:', { filenameCtx, contextHint, isRefresh, tone });

      const result = await AIAnalyzer.analyze({ filename: filenameCtx, contextHint, manualDesc: scriptContent, isRefresh, tone });

      // Service worker trả về {suggestions: ...} còn direct trả về {data: ...}
      const suggestions = result.data || result.suggestions;

      if (result.ok && suggestions) {
        renderSuggestions(suggestions);

        // Badge & toast theo source
        if (isAuto) {
          const badge = document.getElementById('auto-badge');
          if (badge) badge.style.display = 'inline-flex';
        }

        if (result.source === 'no-key') {
          showToast('⚙ Chưa có API key — Mở Options để thêm key Gemini', 'error');
        } else if (result.source && result.source.startsWith('gemini')) {
          showToast('✦ AI đã phân tích xong!', 'success');
        } else {
          // rule-based fallback
          const errHint = result.error ? ` (${result.error.slice(0,50)})` : '';
          showToast('✦ Gợi ý cơ bản (Offline)' + errHint, 'success');
          if (result.error) console.warn('[SEO] Lỗi API:', result.error);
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
  }

  // ── Render suggestions ────────────────────────────────────────────────────
  function renderSuggestions(data) {
    if (!data) return;
    state.suggestions = data;
    state.keywords    = data.keywords || [];

    // ── Titles ──
    const titlesEl = document.getElementById('seo-title-suggestions');
    if (titlesEl && data.titles) {
      titlesEl.innerHTML = data.titles.map((t, i) => `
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

    // ── Description (Tự động loại bỏ hashtag khỏi văn bản mô tả) ──
    const descEl = document.getElementById('seo-desc-suggestions');
    if (descEl && data.description) {
      const cleanDesc = data.description.replace(/#[\w\u00C0-\u024F\u1E00-\u1EFF]+/g, '').trim();
      descEl.innerHTML = `
        <div class="desc-preview" style="font-size: 11px; line-height: 1.5; color: var(--seo-text); background: rgba(0,0,0,0.25); padding: 10px; border-radius: 8px; border: 1px solid var(--seo-border); white-space: pre-wrap; margin-bottom: 8px;">${escapeHtml(cleanDesc)}</div>
        <button class="apply-btn full-width" data-type="desc" data-value="${escapeAttr(cleanDesc)}">
          Áp dụng mô tả đầy đủ
        </button>
      `;
    }

    // ── Thẻ (Video Tags cho ô Thẻ của YouTube) ──
    const tagsEl = document.getElementById('seo-tags-suggestions');
    if (tagsEl && data.tags) {
      const existingTags = getCurrentYoutubeTags();
      tagsEl.innerHTML = `
        <div class="tags-grid">
          ${data.tags.map(tag => {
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

    // ── Hashtags (Sử dụng danh sách data.hashtags riêng biệt) ──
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

    updateScores();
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
    // Strategy 1: YouTube Studio shows "Tên tệp" / "File name" label with .mp4 next to it
    // Scan ALL text in the page for a video filename pattern
    const videoExtRe = /[\w\-. ()]+\.(mp4|mov|avi|mkv|webm|wmv|flv|m4v|3gp)/i;

    // Check all visible text elements for a filename-like string
    const allElements = document.querySelectorAll(
      'span, p, div, label, ytcp-ve, yt-formatted-string'
    );
    for (const el of allElements) {
      const text = el.textContent?.trim() || '';
      // Match short elements that look like filenames (not long paragraphs)
      if (text.length < 120) {
        const m = text.match(videoExtRe);
        if (m) return m[0];
      }
    }

    // Strategy 2: Look for specific YouTube Studio upload progress / file info area
    const studioSelectors = [
      '.ytcp-video-upload-progress',
      '[class*="upload"][class*="filename"]',
      '[class*="file-name"]',
      '.ytcp-uploads-file-picker',
      'ytcp-video-upload-progress'
    ];
    for (const s of studioSelectors) {
      const el = document.querySelector(s);
      const text = el?.textContent?.trim();
      if (text) {
        const m = text.match(videoExtRe);
        if (m) return m[0];
      }
    }

    // Strategy 3: Read the current title field — it often reflects the filename
    const titleEl = document.querySelector(SEL.title);
    const titleVal = titleEl?.value?.trim();
    if (titleVal && titleVal.length > 1) return titleVal;

    return '';
  }

  // ── Main Controller ───────────────────────────────────────────────────────
  // Giữ panel luôn hiển thị khi cửa sổ Upload / Edit đang mở.
  // Chỉ xóa panel khi cửa sổ này bị đóng hoàn toàn.
  setInterval(() => {
    const dialogs = document.querySelectorAll(SEL.uploadDlg);
    let isDialogOpen = false;

    for (const d of dialogs) {
      const rect = d.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        isDialogOpen = true;
        break;
      }
    }

    if (isDialogOpen) {
      if (!state.panelInjected) {
        state.panelInjected = true;
        state.filename = detectFilename();
        injectPanel();
        setTimeout(updateScores, 1200);
        setTimeout(updateScores, 3000);

        if (!state.autoAnalyzed) {
          state.autoAnalyzed = true;
          setTimeout(async () => {
            const detected = detectFilename();
            if (detected) state.filename = detected;
            console.log('[SEO Assistant] Auto-analyzing, filename:', state.filename);
            await runAnalysis(true);
          }, 2500);
        }
      }
    } else {
      // Khi cửa sổ đã đóng hoàn toàn -> gỡ bỏ panel
      if (state.panelInjected) {
        document.getElementById('yt-seo-left-panel')?.remove();
        state.panelInjected = false;
        state.suggestions   = null;
        state.autoAnalyzed  = false;
      }
    }
  }, 1000);

})();
