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
  const SVG_COPY = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`;
  const SVG_CHECK = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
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

      const triggerAutoCheck = (delay = 600) => {
        if (item.timer) clearTimeout(item.timer);
        const val = item.key.trim();
        if (!val) {
          item.status = null;
          item.message = '';
          updateStatusBadge(statusBadge, item);
          return;
        }
        if (isDuplicateKey(index, val)) {
          item.status = 'invalid';
          item.message = 'API Key này bị trùng lặp với ô khác!';
          updateStatusBadge(statusBadge, item);
          return;
        }
        item.timer = setTimeout(() => {
          if (item.key.trim().length >= 10) {
            testSingleKey(index);
          }
        }, delay);
      };

      input.oninput = (e) => {
        item.key = e.target.value;
        if (item.status) {
          item.status = null;
          item.message = '';
          updateStatusBadge(statusBadge, item);
        }
        triggerAutoCheck(600);
      };

      input.onpaste = () => {
        setTimeout(() => {
          item.key = input.value;
          triggerAutoCheck(150);
        }, 50);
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

      // Copy Key Button
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn-action btn-copy';
      copyBtn.title = 'Sao chép Key';
      copyBtn.innerHTML = SVG_COPY;
      copyBtn.onclick = () => {
        const val = item.key ? item.key.trim() : '';
        if (!val) return;
        navigator.clipboard.writeText(val).then(() => {
          copyBtn.innerHTML = SVG_CHECK;
          copyBtn.style.color = '#34D399';
          copyBtn.title = 'Đã sao chép!';
          setTimeout(() => {
            copyBtn.innerHTML = SVG_COPY;
            copyBtn.style.color = '';
            copyBtn.title = 'Sao chép Key';
          }, 1500);
        }).catch(() => {
          // Fallback if clipboard API is restricted
          input.select();
          document.execCommand('copy');
          copyBtn.innerHTML = SVG_CHECK;
          copyBtn.style.color = '#34D399';
          copyBtn.title = 'Đã sao chép!';
          setTimeout(() => {
            copyBtn.innerHTML = SVG_COPY;
            copyBtn.style.color = '';
            copyBtn.title = 'Sao chép Key';
          }, 1500);
        });
      };

      // Test Single Key Button
      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.className = 'btn-action btn-test';
      testBtn.title = 'Kiểm tra Key này';
      testBtn.innerHTML = item.status === 'testing' ? SVG_SPINNER : SVG_TEST;
      testBtn.disabled = item.status === 'testing';
      testBtn.onclick = () => {
        if (item.timer) clearTimeout(item.timer);
        testSingleKey(index);
      };

      // Delete Button
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn-action btn-delete';
      deleteBtn.title = 'Xóa Key này';
      deleteBtn.innerHTML = SVG_TRASH;
      deleteBtn.onclick = () => {
        if (item.timer) clearTimeout(item.timer);
        keyItems.splice(index, 1);
        if (keyItems.length === 0) {
          keyItems = [{ key: '', visible: false, status: null, message: '' }];
        }
        renderKeys();
      };

      inputGroup.appendChild(input);
      inputGroup.appendChild(eyeBtn);
      inputGroup.appendChild(copyBtn);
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

  function isDuplicateKey(index, keyVal) {
    if (!keyVal) return false;
    return keyItems.some((item, i) => i !== index && item.key.trim() === keyVal);
  }

  async function testSingleKey(index) {
    const item = keyItems[index];
    if (!item) return;
    const rawKey = item.key ? item.key.trim() : '';

    if (!rawKey) {
      item.status = 'invalid';
      item.message = 'Chưa nhập API Key!';
      renderKeys();
      return;
    }

    if (isDuplicateKey(index, rawKey)) {
      item.status = 'invalid';
      item.message = 'API Key này bị trùng lặp với ô khác!';
      renderKeys();
      return;
    }

    item.status = 'testing';
    item.message = 'Đang gửi yêu cầu xác thực...';
    renderKeys();

    const modelsToTry = ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-1.5-flash'];
    let verified = false;
    let lastErrorMsg = '';

    for (const model of modelsToTry) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(rawKey)}`;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: 'Hello' }] }]
          })
        });

        if (response.ok) {
          verified = true;
          item.status = 'valid';
          item.message = 'API Key hợp lệ! (Đã xác thực thành công ✓)';
          break;
        } else {
          const errorData = await response.json().catch(() => ({}));
          const rawMsg = errorData.error?.message || '';
          if (response.status === 404) {
            lastErrorMsg = rawMsg;
            continue; // Try next model on 404
          }

          item.status = 'invalid';
          if (response.status === 400 || rawMsg.toLowerCase().includes('key not valid')) {
            item.message = 'API Key không chính xác hoặc không tồn tại.';
          } else if (response.status === 429 || rawMsg.toLowerCase().includes('quota')) {
            item.message = 'Key đúng nhưng đã HẾT QUOTA (Giới hạn truy cập).';
          } else {
            item.message = `Lỗi API (${response.status}): ${rawMsg || 'Không thể xác thực'}`;
          }
          break;
        }
      } catch (err) {
        lastErrorMsg = 'Lỗi kết nối mạng hoặc không thể gọi Google API.';
        break;
      }
    }

    if (!verified && item.status === 'testing') {
      item.status = 'invalid';
      item.message = lastErrorMsg ? `Lỗi API: ${lastErrorMsg}` : 'API Key không hợp lệ.';
    }

    renderKeys();

    if (item.status === 'valid') {
      if (item.clearStatusTimer) clearTimeout(item.clearStatusTimer);
      item.clearStatusTimer = setTimeout(() => {
        if (item.status === 'valid') {
          item.status = null;
          item.message = '';
          renderKeys();
        }
      }, 10000);
    }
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

    // Auto-check saved keys on popup open
    keyItems.forEach((item, index) => {
      if (item.key && item.key.trim().length >= 10) {
        testSingleKey(index);
      }
    });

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
    // Filter out empty keys and remove duplicate keys
    const rawKeys = keyItems.map(item => item.key.trim()).filter(k => k.length > 0);
    const cleanKeys = Array.from(new Set(rawKeys));

    // Update state to match clean unique keys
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
