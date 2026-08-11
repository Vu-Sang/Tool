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

  // ─── Render key list ─────────────────────────────────────────────────────────
  function renderKeyList() {
    const list = document.getElementById('key-list');
    list.innerHTML = '';

    if (keys.length === 0) {
      list.innerHTML = '<div style="text-align:center;color:#475569;font-size:12px;padding:16px 0">Chưa có key nào. Nhấn "Thêm API Key" để bắt đầu.</div>';
      updateSummary();
      return;
    }

    keys.forEach((key, i) => {
      const isActive = i === activeKeyIndex;
      const row = document.createElement('div');
      row.className = `key-row${isActive ? ' active-key' : ''}${key.status === 'exhausted' ? ' exhausted' : ''}`;
      row.dataset.index = i;
      row.draggable = true;

      const statusMap = {
        idle:      { cls: '',          label: '' },
        valid:     { cls: 'valid',     label: '✓ Hợp lệ' },
        invalid:   { cls: 'invalid',   label: '✗ Lỗi' },
        checking:  { cls: 'checking',  label: '...' },
        exhausted: { cls: 'exhausted', label: '⚠ Hết quota' }
      };
      const st = statusMap[key.status] || statusMap.idle;

      row.innerHTML = `
        ${isActive ? '<div class="active-badge">ĐANG DÙNG</div>' : ''}
        <span class="drag-handle" title="Kéo để sắp xếp">⠿</span>
        <div class="key-index">${i + 1}</div>
        <div class="key-input-wrap">
          <input class="key-input" type="password" placeholder="Nhập API key..."
            value="${escapeAttr(key.value)}" data-index="${i}" autocomplete="off" spellcheck="false"/>
        </div>
        <div class="key-status">
          <div class="key-dot ${st.cls}"></div>
          <span style="color:${dotColor(key.status)};font-size:10px">${st.label}</span>
        </div>
        <div class="key-actions">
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
          // Update activeKeyIndex after reorder
          if (activeKeyIndex === dragSrcIndex) activeKeyIndex = i;
          else if (dragSrcIndex < activeKeyIndex && i >= activeKeyIndex) activeKeyIndex--;
          else if (dragSrcIndex > activeKeyIndex && i <= activeKeyIndex) activeKeyIndex++;
          dragSrcIndex = null;
          renderKeyList();
        }
      });

      // Input change
      const input = row.querySelector('.key-input');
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

    const st = { idle:'', valid:'valid', invalid:'invalid', checking:'checking', exhausted:'exhausted' }[keys[index].status] || '';
    const label = { idle:'', valid:'✓ Hợp lệ', invalid:'✗ Lỗi', checking:'...', exhausted:'⚠ Hết quota' }[keys[index].status] || '';
    const dot = row.querySelector('.key-dot');
    const span = row.querySelector('.key-status span');
    if (dot) { dot.className = `key-dot ${st}`; }
    if (span) { span.textContent = label; span.style.color = dotColor(keys[index].status); }
    updateSummary();
  }

  function dotColor(status) {
    return { valid:'#10b981', invalid:'#ef4444', checking:'#f59e0b', exhausted:'#f97316' }[status] || '#475569';
  }

  // ─── Update summary chips ────────────────────────────────────────────────────
  function updateSummary() {
    const summary = document.getElementById('key-summary');
    const total = keys.length;
    const valid = keys.filter(k => k.status === 'valid').length;
    const exhausted = keys.filter(k => k.status === 'exhausted').length;
    const idle = total - valid - exhausted - keys.filter(k => k.status === 'invalid').length;

    summary.innerHTML = `
      <div class="summary-chip"><div class="chip-dot" style="background:#94a3b8"></div>${total} key tổng</div>
      ${valid > 0 ? `<div class="summary-chip"><div class="chip-dot" style="background:#10b981"></div>${valid} hợp lệ</div>` : ''}
      ${exhausted > 0 ? `<div class="summary-chip"><div class="chip-dot" style="background:#f97316"></div>${exhausted} hết quota</div>` : ''}
    `;
  }

  // ─── Validate a single key by index ─────────────────────────────────────────
  async function validateKey(index) {
    const key = keys[index]?.value;
    if (!key || key.length < 10) {
      keys[index].status = 'invalid';
      refreshRow(index);
      return;
    }
    keys[index].status = 'checking';
    refreshRow(index);

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${key}`,
        { signal: AbortSignal.timeout(8000) }
      );
      keys[index].status = res.ok ? 'valid' : 'invalid';
    } catch {
      keys[index].status = 'invalid';
    }
    refreshRow(index);
  }

  // ─── Button delegation ───────────────────────────────────────────────────────
  document.getElementById('key-list').addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const idx = parseInt(btn.dataset.index);
    const action = btn.dataset.action;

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
      language: document.getElementById('language').value,
      enableSEOPanel: document.getElementById('toggle-seo-panel').checked,
      enableCompletionRings: document.getElementById('toggle-rings').checked,
      enableAISuggestions: document.getElementById('toggle-ai').checked,
      // Keep backward compat
      geminiApiKey: validKeys[0] || ''
    });

    btn.disabled = false;
    btn.textContent = '💾 Lưu Cài Đặt';

    const toast = document.getElementById('save-toast');
    toast.textContent = `✓ Đã lưu ${validKeys.length} API key!`;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2500);
  });

  function escapeAttr(str) {
    return (str || '').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
});
