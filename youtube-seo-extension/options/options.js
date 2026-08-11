// Options Page Script — Multi-key manager with drag-to-reorder + live validation

document.addEventListener('DOMContentLoaded', async () => {

  // ─── State ──────────────────────────────────────────────────────────────────
  // Each key entry: { value: string, status: 'idle'|'valid'|'invalid'|'checking'|'exhausted' }
  let keys = [];
  let activeKeyIndex = 0;
  let rotationStrategy = 'sequential';
  let dragSrcIndex = null;

  // ─── Load settings ───────────────────────────────────────────────────────────
  const settings = await chrome.storage.sync.get([
    'geminiApiKeys', 'activeKeyIndex', 'rotationStrategy', 'exhaustedKeys',
    'language', 'enableSEOPanel', 'enableCompletionRings', 'enableAISuggestions'
  ]);

  // Migrate from single key to array if needed
  if (settings.geminiApiKeys && settings.geminiApiKeys.length > 0) {
    keys = settings.geminiApiKeys.map(k => ({ value: k, status: 'idle' }));
  } else {
    // Check old single-key storage for migration
    const old = await chrome.storage.sync.get(['geminiApiKey']);
    if (old.geminiApiKey) {
      keys = [{ value: old.geminiApiKey, status: 'idle' }];
    } else {
      keys = [{ value: '', status: 'idle' }]; // Start with one empty slot
    }
  }

  activeKeyIndex = settings.activeKeyIndex || 0;
  rotationStrategy = settings.rotationStrategy || 'sequential';

  // Mark exhausted keys
  const exhaustedKeys = settings.exhaustedKeys || [];
  keys.forEach((k, i) => {
    if (exhaustedKeys.includes(k.value)) k.status = 'exhausted';
  });

  // Restore other settings
  document.getElementById('language').value = settings.language || 'vi';
  document.getElementById('toggle-seo-panel').checked = settings.enableSEOPanel !== false;
  document.getElementById('toggle-rings').checked = settings.enableCompletionRings !== false;
  document.getElementById('toggle-ai').checked = settings.enableAISuggestions !== false;

  // Set strategy UI
  setStrategyUI(rotationStrategy);

  renderKeyList();

  // ─── Toast Feedback Helper ──────────────────────────────────────────────────
  function showToastMsg(msg, isSuccess = true) {
    const toast = document.getElementById('save-toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.style.borderColor = isSuccess ? 'rgba(16,185,129,0.4)' : 'rgba(239,68,68,0.4)';
    toast.style.color = isSuccess ? '#34d399' : '#f87171';
    toast.style.background = isSuccess ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)';
    toast.classList.add('show');
    setTimeout(() => {
      toast.classList.remove('show');
      toast.style.borderColor = '';
      toast.style.color = '';
      toast.style.background = '';
    }, 2500);
  }

  // ─── Find Duplicates ─────────────────────────────────────────────────────────
  function findDuplicateIndexes() {
    const dupes = new Map(); // index -> firstOccurrenceIndex
    const seen = new Map();  // value -> firstOccurrenceIndex
    keys.forEach((k, i) => {
      const val = (k.value || '').trim();
      if (!val) return;
      if (seen.has(val)) {
        dupes.set(i, seen.get(val));
      } else {
        seen.set(val, i);
      }
    });
    return dupes;
  }

  // ─── Parse Multi-Key Text ────────────────────────────────────────────────────
  function parseKeyListText(text) {
    if (!text) return [];
    return text
      .split(/[\r\n,;]+/)
      .map(s => s.trim())
      .filter(s => s.length > 0);
  }

  // ─── Render key list ─────────────────────────────────────────────────────────
  function renderKeyList() {
    const list = document.getElementById('key-list');
    list.innerHTML = '';

    if (keys.length === 0) {
      list.innerHTML = '<div style="text-align:center;color:#475569;font-size:12px;padding:16px 0">Chưa có key nào. Nhấn "Thêm API Key" để bắt đầu.</div>';
      updateSummary();
      return;
    }

    const dupes = findDuplicateIndexes();

    keys.forEach((key, i) => {
      const isActive = i === activeKeyIndex;
      const isDupe = dupes.has(i);
      const firstIdx = dupes.get(i);
      const row = document.createElement('div');
      row.className = `key-row${isActive ? ' active-key' : ''}${key.status === 'exhausted' ? ' exhausted' : ''}${isDupe ? ' duplicate' : ''}`;
      row.dataset.index = i;
      row.draggable = true;

      let statusCls = '';
      let statusLabel = '';
      let dotCol = '#475569';

      if (isDupe) {
        statusCls = 'duplicate';
        statusLabel = `⚠️ Trùng key #${firstIdx + 1}`;
        dotCol = '#f59e0b';
      } else {
        const statusMap = {
          idle:      { cls: '',          label: '' },
          valid:     { cls: 'valid',     label: '✓ Hợp lệ' },
          invalid:   { cls: 'invalid',   label: '✗ Lỗi' },
          checking:  { cls: 'checking',  label: '...' },
          exhausted: { cls: 'exhausted', label: '⚠ Hết quota' }
        };
        const st = statusMap[key.status] || statusMap.idle;
        statusCls = st.cls;
        statusLabel = st.label;
        dotCol = dotColor(key.status);
      }

      row.innerHTML = `
        ${isActive ? '<div class="active-badge">ĐANG DÙNG</div>' : ''}
        <span class="drag-handle" title="Kéo để sắp xếp">⠿</span>
        <div class="key-index">${i + 1}</div>
        <div class="key-input-wrap">
          <input class="key-input" type="password" placeholder="Nhập API key..."
            value="${escapeAttr(key.value)}" data-index="${i}" autocomplete="off" spellcheck="false"/>
        </div>
        <div class="key-status">
          <div class="key-dot ${statusCls}"></div>
          <span style="color:${dotCol};font-size:10px">${statusLabel}</span>
        </div>
        <div class="key-actions">
          <button class="key-btn copy-btn" data-action="copy" data-index="${i}" title="Copy key">📋</button>
          <button class="key-btn" data-action="toggle-vis" data-index="${i}" title="Hiện/ẩn">👁</button>
          <button class="key-btn active-btn" data-action="set-active" data-index="${i}" title="Đặt làm key chính">★</button>
          <button class="key-btn" data-action="validate" data-index="${i}" title="Kiểm tra key">✓</button>
          <button class="key-btn danger" data-action="remove" data-index="${i}" title="Xóa key">✕</button>
        </div>
      `;

      // Drag events
      row.addEventListener('dragstart', e => {
        dragSrcIndex = i;
        row.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragend', () => row.classList.remove('dragging'));
      row.addEventListener('dragover', e => { e.preventDefault(); row.classList.add('drag-over'); });
      row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
      row.addEventListener('drop', e => {
        e.preventDefault();
        row.classList.remove('drag-over');
        if (dragSrcIndex !== null && dragSrcIndex !== i) {
          const moved = keys.splice(dragSrcIndex, 1)[0];
          keys.splice(i, 0, moved);
          if (activeKeyIndex === dragSrcIndex) activeKeyIndex = i;
          else if (dragSrcIndex < activeKeyIndex && i >= activeKeyIndex) activeKeyIndex--;
          else if (dragSrcIndex > activeKeyIndex && i <= activeKeyIndex) activeKeyIndex++;
          dragSrcIndex = null;
          renderKeyList();
        }
      });

      // Smart paste & Input change
      const input = row.querySelector('.key-input');

      input.addEventListener('paste', e => {
        const pasted = (e.clipboardData || window.clipboardData)?.getData('text') || '';
        const items = parseKeyListText(pasted);
        if (items.length > 1) {
          e.preventDefault();
          keys.splice(i, 1, ...items.map(val => ({ value: val, status: 'idle' })));
          renderKeyList();
          showToastMsg(`✓ Đã dán ${items.length} API key! Đang kiểm tra...`);
          validateAllKeys();
        }
      });

      let timer;
      input.addEventListener('input', () => {
        keys[i].value = input.value.trim();
        keys[i].status = 'idle';
        updateSummary();
        clearTimeout(timer);
        if (keys[i].value.length >= 20) {
          keys[i].status = 'checking';
          refreshRow(i);
          timer = setTimeout(() => validateKey(i), 900);
        }
      });

      list.appendChild(row);
    });

    updateSummary();
  }

  // ─── Refresh single row without full re-render ───────────────────────────────
  function refreshRow(index) {
    const rows = document.querySelectorAll('.key-row');
    const row = rows[index];
    if (!row) { renderKeyList(); return; }

    const dupes = findDuplicateIndexes();
    const isDupe = dupes.has(index);

    if (isDupe) {
      const firstIdx = dupes.get(index);
      const dot = row.querySelector('.key-dot');
      const span = row.querySelector('.key-status span');
      row.classList.add('duplicate');
      if (dot) dot.className = 'key-dot duplicate';
      if (span) { span.textContent = `⚠️ Trùng key #${firstIdx + 1}`; span.style.color = '#f59e0b'; }
    } else {
      row.classList.remove('duplicate');
      const st = { idle:'', valid:'valid', invalid:'invalid', checking:'checking', exhausted:'exhausted' }[keys[index].status] || '';
      const label = keys[index].statusMsg || { idle:'', valid:'✓ Hợp lệ & Còn Quota', invalid:'✗ Lỗi Key', checking:'⏳ Đang test Quota...', exhausted:'⚠️ Hết quota (HTTP 429)' }[keys[index].status] || '';
      const dot = row.querySelector('.key-dot');
      const span = row.querySelector('.key-status span');
      if (dot) { dot.className = `key-dot ${st}`; }
      if (span) { span.textContent = label; span.style.color = dotColor(keys[index].status); }
    }
    updateSummary();
  }

  function dotColor(status) {
    return { valid:'#10b981', invalid:'#ef4444', checking:'#f59e0b', exhausted:'#f97316' }[status] || '#475569';
  }

  // ─── Update summary chips & toolbar buttons ──────────────────────────────────
  function updateSummary() {
    const summary = document.getElementById('key-summary');
    const dedupeBtn = document.getElementById('dedupe-btn');
    const dupes = findDuplicateIndexes();
    const total = keys.length;
    const valid = keys.filter(k => k.status === 'valid').length;
    const exhausted = keys.filter(k => k.status === 'exhausted').length;
    const dupCount = dupes.size;

    if (dedupeBtn) {
      dedupeBtn.style.display = dupCount > 0 ? 'inline-flex' : 'none';
    }

    summary.innerHTML = `
      <div class="summary-chip"><div class="chip-dot" style="background:#94a3b8"></div>${total} key tổng</div>
      ${valid > 0 ? `<div class="summary-chip"><div class="chip-dot" style="background:#10b981"></div>${valid} hợp lệ</div>` : ''}
      ${exhausted > 0 ? `<div class="summary-chip"><div class="chip-dot" style="background:#f97316"></div>${exhausted} hết quota</div>` : ''}
      ${dupCount > 0 ? `<div class="summary-chip" style="color:#fcd34d;border-color:rgba(245,158,11,0.35)"><div class="chip-dot" style="background:#f59e0b"></div>⚠️ ${dupCount} key trùng</div>` : ''}
    `;
  }

  // ─── Validate a single key by index (Direct Content Generation Quota Check) ──
  async function validateKey(index) {
    const key = (keys[index]?.value || '').trim();
    if (!key || key.length < 10) {
      keys[index].status = 'invalid';
      keys[index].statusMsg = 'Key quá ngắn hoặc trống';
      refreshRow(index);
      return;
    }

    keys[index].status = 'checking';
    keys[index].statusMsg = '⏳ Đang test Quota...';
    refreshRow(index);

    const testModels = [
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.6-flash',
      'gemini-flash-latest',
      'gemini-2.5-flash'
    ];
    let success = false;
    let lastStatus = 404;

    for (const model of testModels) {
      try {
        const resQuota = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: "hi" }] }],
              generationConfig: { maxOutputTokens: 5 }
            }),
            signal: AbortSignal.timeout(8000)
          }
        );

        lastStatus = resQuota.status;

        if (resQuota.ok) {
          success = true;
          keys[index].status = 'valid';
          keys[index].statusMsg = '✓ Key hợp lệ & Còn Quota tạo nội dung';
          break;
        } else if (resQuota.status === 429 || resQuota.status === 503) {
          success = true;
          keys[index].status = 'exhausted';
          keys[index].statusMsg = '⚠️ Key hợp lệ nhưng ĐÃ HẾT QUOTA ngày (HTTP 429)';
          break;
        }
      } catch (_) {}
    }

    if (!success) {
      keys[index].status = 'invalid';
      keys[index].statusMsg = `✗ Key không hợp lệ (HTTP ${lastStatus})`;
    }

    refreshRow(index);
  }

  // ─── Validate all keys ──────────────────────────────────────────────────────
  async function validateAllKeys() {
    const validatable = keys
      .map((k, i) => ({ index: i, key: (k.value || '').trim() }))
      .filter(item => item.key.length >= 10);

    if (validatable.length === 0) {
      showToastMsg('Không có key hợp lệ để kiểm tra!', false);
      return;
    }

    showToastMsg(`⏳ Đang kiểm tra ${validatable.length} API key...`);

    validatable.forEach(item => {
      keys[item.index].status = 'checking';
      refreshRow(item.index);
    });

    await Promise.allSettled(validatable.map(item => validateKey(item.index)));

    const validCount = keys.filter(k => k.status === 'valid').length;
    const invalidCount = keys.filter(k => k.status === 'invalid').length;
    showToastMsg(`✓ Kiểm tra xong: ${validCount} hợp lệ, ${invalidCount} lỗi`);
  }

  // ─── Button delegation ───────────────────────────────────────────────────────
  document.getElementById('key-list').addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const idx = parseInt(btn.dataset.index);
    const action = btn.dataset.action;

    if (action === 'copy') {
      const val = keys[idx]?.value;
      if (!val) {
        showToastMsg('Key trống!', false);
        return;
      }
      navigator.clipboard.writeText(val).then(() => {
        btn.textContent = '✓';
        showToastMsg('✓ Đã copy API key!');
        setTimeout(() => { btn.textContent = '📋'; }, 1500);
      }).catch(() => {
        showToastMsg('Không thể copy key', false);
      });
    }

    if (action === 'remove') {
      if (keys.length === 1) { keys[0] = { value: '', status: 'idle' }; }
      else {
        keys.splice(idx, 1);
        if (activeKeyIndex >= keys.length) activeKeyIndex = keys.length - 1;
      }
      renderKeyList();
    }

    if (action === 'set-active') {
      activeKeyIndex = idx;
      renderKeyList();
    }

    if (action === 'validate') {
      validateKey(idx);
    }

    if (action === 'toggle-vis') {
      const row = btn.closest('.key-row');
      const input = row?.querySelector('.key-input');
      if (input) {
        input.type = input.type === 'password' ? 'text' : 'password';
        btn.textContent = input.type === 'password' ? '👁' : '🙈';
      }
    }
  });

  // ─── Dán Tất Cả Keys từ Clipboard ─────────────────────────────────────────
  const pasteAllBtn = document.getElementById('paste-all-btn');
  if (pasteAllBtn) {
    pasteAllBtn.addEventListener('click', async () => {
      try {
        let text = '';
        if (navigator.clipboard && navigator.clipboard.readText) {
          text = await navigator.clipboard.readText();
        }
        if (!text) {
          text = prompt('Dán danh sách API keys vào đây (tách biệt theo dòng, dấu phẩy hoặc khoảng trắng):') || '';
        }
        const parsed = parseKeyListText(text);
        if (parsed.length === 0) {
          showToastMsg('Clipboard trống hoặc không tìm thấy key hợp lệ!', false);
          return;
        }

        if (keys.length === 1 && !keys[0].value) {
          keys = parsed.map(v => ({ value: v, status: 'idle' }));
        } else {
          parsed.forEach(v => {
            if (!keys.some(k => k.value === v)) {
              keys.push({ value: v, status: 'idle' });
            }
          });
        }

        renderKeyList();
        showToastMsg(`✓ Đã dán ${parsed.length} API Key! Đang kiểm tra...`);
        validateAllKeys();
      } catch (_) {
        const text = prompt('Dán danh sách API keys vào đây (tách biệt theo dòng, dấu phẩy hoặc khoảng trắng):') || '';
        const parsed = parseKeyListText(text);
        if (parsed.length > 0) {
          if (keys.length === 1 && !keys[0].value) {
            keys = parsed.map(v => ({ value: v, status: 'idle' }));
          } else {
            parsed.forEach(v => {
              if (!keys.some(k => k.value === v)) {
                keys.push({ value: v, status: 'idle' });
              }
            });
          }
          renderKeyList();
          showToastMsg(`✓ Đã dán ${parsed.length} API Key! Đang kiểm tra...`);
          validateAllKeys();
        }
      }
    });
  }

  // ─── Check Tất Cả Keys ──────────────────────────────────────────────────────
  const checkAllBtn = document.getElementById('check-all-btn');
  if (checkAllBtn) {
    checkAllBtn.addEventListener('click', () => {
      validateAllKeys();
    });
  }

  // ─── Copy Tất Cả Keys vào Clipboard ───────────────────────────────────────
  const copyAllBtn = document.getElementById('copy-all-btn');
  if (copyAllBtn) {
    copyAllBtn.addEventListener('click', () => {
      const valid = keys.map(k => (k.value || '').trim()).filter(Boolean);
      if (valid.length === 0) {
        showToastMsg('Chưa có key nào để copy!', false);
        return;
      }
      const joined = valid.join('\n');
      navigator.clipboard.writeText(joined).then(() => {
        showToastMsg(`✓ Đã copy ${valid.length} API Key vào Clipboard!`);
      }).catch(() => {
        showToastMsg('Lỗi khi sao chép danh sách key', false);
      });
    });
  }

  // ─── Lọc Key Trùng Lặp ──────────────────────────────────────────────────────
  const dedupeBtn = document.getElementById('dedupe-btn');
  if (dedupeBtn) {
    dedupeBtn.addEventListener('click', () => {
      const seen = new Set();
      const newKeys = [];
      let removed = 0;

      keys.forEach(k => {
        const val = (k.value || '').trim();
        if (!val) {
          newKeys.push(k);
        } else if (seen.has(val)) {
          removed++;
        } else {
          seen.add(val);
          newKeys.push(k);
        }
      });

      if (removed === 0) {
        showToastMsg('Không có key bị trùng lặp!');
        return;
      }

      keys = newKeys;
      if (activeKeyIndex >= keys.length) activeKeyIndex = Math.max(0, keys.length - 1);
      renderKeyList();
      showToastMsg(`✓ Đã lọc bỏ ${removed} key bị trùng lặp!`);
    });
  }

  // ─── Add key ─────────────────────────────────────────────────────────────────
  document.getElementById('add-key-btn').addEventListener('click', () => {
    keys.push({ value: '', status: 'idle' });
    renderKeyList();
    // Focus the new input
    setTimeout(() => {
      const inputs = document.querySelectorAll('.key-input');
      inputs[inputs.length - 1]?.focus();
    }, 50);
  });

  // ─── Reset quota ─────────────────────────────────────────────────────────────
  document.getElementById('reset-quota-btn').addEventListener('click', async () => {
    keys.forEach(k => { if (k.status === 'exhausted') k.status = 'idle'; });
    await chrome.storage.sync.set({ exhaustedKeys: [] });
    renderKeyList();
  });

  // ─── Strategy pills ──────────────────────────────────────────────────────────
  document.querySelectorAll('.strategy-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      rotationStrategy = pill.dataset.strategy;
      setStrategyUI(rotationStrategy);
    });
  });

  function setStrategyUI(strategy) {
    document.querySelectorAll('.strategy-pill').forEach(p => {
      p.classList.toggle('selected', p.dataset.strategy === strategy);
    });
  }

  // ─── Save ────────────────────────────────────────────────────────────────────
  document.getElementById('save-btn').addEventListener('click', async () => {
    const btn = document.getElementById('save-btn');
    btn.disabled = true;
    btn.textContent = '⏳ Đang lưu...';

    // Collect latest input values before saving
    document.querySelectorAll('.key-input').forEach((input, i) => {
      if (keys[i]) keys[i].value = input.value.trim();
    });

    const validKeys = keys.map(k => k.value).filter(v => v.length > 0);

    await chrome.storage.sync.set({
      geminiApiKeys: validKeys,
      activeKeyIndex: Math.min(activeKeyIndex, Math.max(0, validKeys.length - 1)),
      rotationStrategy,
      exhaustedKeys: [], // Reset danh sách key bị đánh dấu hết quota khi lưu mới
      language: document.getElementById('language').value,
      enableSEOPanel: document.getElementById('toggle-seo-panel').checked,
      enableCompletionRings: document.getElementById('toggle-rings').checked,
      enableAISuggestions: document.getElementById('toggle-ai').checked,
      // Keep backward compat
      geminiApiKey: validKeys[0] || ''
    });

    btn.disabled = false;
    btn.textContent = '💾 Lưu Cài Đặt';

    showToastMsg(`✓ Đã lưu ${validKeys.length} API key!`);
  });

  function escapeAttr(str) {
    return (str || '').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
});
