document.addEventListener('DOMContentLoaded', () => {
  const container = document.getElementById('apiKeysContainer');
  const addKeyBtn = document.getElementById('addKeyBtn');
  const checkAllKeysBtn = document.getElementById('checkAllKeysBtn');
  const moodSelect = document.getElementById('moodSelect');
  const enableToggle = document.getElementById('enableToggle');
  const saveBtn = document.getElementById('saveBtn');
  const statusMessage = document.getElementById('statusMessage');

  // State: Array of { key: string, visible: boolean, status: null|'testing'|'valid'|'invalid', message: string }
  let keyItems = [{ key: '', visible: false, status: null, message: '' }];

  const SVG_EYE = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
  const SVG_EYE_OFF = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;
  const SVG_TEST = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
  const SVG_SPINNER = `<svg class="spin-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83"/></svg>`;
  const SVG_TRASH = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`;

  function renderKeys() {
    container.innerHTML = '';
    
    keyItems.forEach((item, index) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'api-key-item';

      const inputGroup = document.createElement('div');
      inputGroup.className = 'input-group';

      // Input field
      const input = document.createElement('input');
      input.type = item.visible ? 'text' : 'password';
      input.className = 'key-input';
      input.placeholder = `Nhập Gemini API Key ${index + 1}...`;
      input.value = item.key;
      input.oninput = (e) => {
        item.key = e.target.value;
        // Reset status on typing
        if (item.status) {
          item.status = null;
          item.message = '';
          updateStatusBadge(statusBadge, item);
        }
      };

      // Eye Toggle Button
      const eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.className = 'btn-action btn-eye';
      eyeBtn.title = item.visible ? 'Ẩn Key' : 'Hiện Key';
      eyeBtn.innerHTML = item.visible ? SVG_EYE_OFF : SVG_EYE;
      eyeBtn.onclick = () => {
        item.visible = !item.visible;
        input.type = item.visible ? 'text' : 'password';
        eyeBtn.innerHTML = item.visible ? SVG_EYE_OFF : SVG_EYE;
        eyeBtn.title = item.visible ? 'Ẩn Key' : 'Hiện Key';
      };

      // Test Single Key Button
      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.className = 'btn-action btn-test';
      testBtn.title = 'Kiểm tra Key này';
      testBtn.innerHTML = item.status === 'testing' ? SVG_SPINNER : SVG_TEST;
      testBtn.disabled = item.status === 'testing';
      testBtn.onclick = () => {
        testSingleKey(index);
      };

      // Delete Button
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn-action btn-delete';
      deleteBtn.title = 'Xóa Key này';
      deleteBtn.innerHTML = SVG_TRASH;
      deleteBtn.onclick = () => {
        keyItems.splice(index, 1);
        if (keyItems.length === 0) {
          keyItems = [{ key: '', visible: false, status: null, message: '' }];
        }
        renderKeys();
      };

      inputGroup.appendChild(input);
      inputGroup.appendChild(eyeBtn);
      inputGroup.appendChild(testBtn);
      inputGroup.appendChild(deleteBtn);
      wrapper.appendChild(inputGroup);

      // Status Badge below input
      const statusBadge = document.createElement('div');
      statusBadge.className = 'key-status-badge';
      updateStatusBadge(statusBadge, item);
      wrapper.appendChild(statusBadge);

      container.appendChild(wrapper);
    });
  }

  function updateStatusBadge(badgeElem, item) {
    badgeElem.className = 'key-status-badge';
    if (!item.status) {
      badgeElem.style.display = 'none';
      badgeElem.innerHTML = '';
      return;
    }

    badgeElem.style.display = 'flex';
    if (item.status === 'testing') {
      badgeElem.classList.add('status-testing');
      badgeElem.innerHTML = `${SVG_SPINNER} <span>Đang kiểm tra Key...</span>`;
    } else if (item.status === 'valid') {
      badgeElem.classList.add('status-valid');
      badgeElem.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg> <span>${item.message || 'Key hợp lệ, sẵn sàng sử dụng!'}</span>`;
    } else if (item.status === 'invalid') {
      badgeElem.classList.add('status-invalid');
      badgeElem.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg> <span>${item.message || 'Key không hợp lệ hoặc bị lỗi!'}</span>`;
    }
  }

  async function testSingleKey(index) {
    const item = keyItems[index];
    const rawKey = item.key ? item.key.trim() : '';

    if (!rawKey) {
      item.status = 'invalid';
      item.message = 'Chưa nhập API Key!';
      renderKeys();
      return;
    }

    item.status = 'testing';
    item.message = 'Đang gửi yêu cầu xác thực...';
    renderKeys();

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(rawKey)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Hello' }] }]
        })
      });

      if (response.ok) {
        item.status = 'valid';
        item.message = 'API Key hợp lệ và hoạt động tốt!';
      } else {
        const errorData = await response.json().catch(() => ({}));
        const rawMsg = errorData.error?.message || '';
        item.status = 'invalid';
        if (response.status === 400 || rawMsg.toLowerCase().includes('key not valid')) {
          item.message = 'API Key không chính xác hoặc không tồn tại.';
        } else if (response.status === 429 || rawMsg.toLowerCase().includes('quota')) {
          item.message = 'Key đúng nhưng đã HẾT QUOTA (Giới hạn truy cập).';
        } else {
          item.message = `Lỗi API (${response.status}): ${rawMsg || 'Không thể xác thực'}`;
        }
      }
    } catch (err) {
      item.status = 'invalid';
      item.message = 'Lỗi kết nối mạng hoặc không thể gọi Google API.';
    }

    renderKeys();
  }

  async function testAllKeys() {
    checkAllKeysBtn.disabled = true;
    const promises = keyItems.map((_, idx) => testSingleKey(idx));
    await Promise.all(promises);
    checkAllKeysBtn.disabled = false;
  }

  // Load saved settings from Chrome Storage
  chrome.storage.local.get(['geminiApiKeys', 'geminiApiKey', 'autoCmtMood', 'autoCmtEnabled'], (result) => {
    let loadedKeys = [];
    if (result.geminiApiKeys && Array.isArray(result.geminiApiKeys) && result.geminiApiKeys.length > 0) {
      loadedKeys = result.geminiApiKeys;
    } else if (result.geminiApiKey) {
      loadedKeys = [result.geminiApiKey];
    }

    if (loadedKeys.length > 0) {
      keyItems = loadedKeys.map(k => ({
        key: k,
        visible: false,
        status: null,
        message: ''
      }));
    } else {
      keyItems = [{ key: '', visible: false, status: null, message: '' }];
    }

    renderKeys();

    if (result.autoCmtMood) moodSelect.value = result.autoCmtMood;
    if (result.autoCmtEnabled !== undefined) enableToggle.checked = result.autoCmtEnabled;
  });

  // Event Listeners
  addKeyBtn.addEventListener('click', () => {
    keyItems.push({ key: '', visible: false, status: null, message: '' });
    renderKeys();
  });

  checkAllKeysBtn.addEventListener('click', () => {
    testAllKeys();
  });

  saveBtn.addEventListener('click', () => {
    // Filter out completely empty keys
    const cleanKeys = keyItems.map(item => item.key.trim()).filter(k => k.length > 0);
    
    // Update state to match clean keys
    if (cleanKeys.length > 0) {
      keyItems = cleanKeys.map(k => ({
        key: k,
        visible: false,
        status: null,
        message: ''
      }));
    } else {
      keyItems = [{ key: '', visible: false, status: null, message: '' }];
    }
    renderKeys();

    const mood = moodSelect.value;
    const enabled = enableToggle.checked;

    chrome.storage.local.set({
      geminiApiKeys: cleanKeys,
      geminiApiKey: cleanKeys[0] || '',
      autoCmtMood: mood,
      autoCmtEnabled: enabled
    }, () => {
      statusMessage.classList.remove('hidden');
      setTimeout(() => {
        statusMessage.classList.add('hidden');
      }, 2200);
    });
  });

  enableToggle.addEventListener('change', () => {
    chrome.storage.local.set({
      autoCmtEnabled: enableToggle.checked
    });
  });
});
