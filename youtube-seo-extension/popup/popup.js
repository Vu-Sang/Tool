document.getElementById('btn-options').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

// Load trạng thái API key
chrome.storage.sync.get(['geminiApiKey', 'geminiApiKeys'], (data) => {
  const keys = [...(data.geminiApiKeys || [])];
  if (data.geminiApiKey && !keys.includes(data.geminiApiKey)) {
    keys.unshift(data.geminiApiKey);
  }
  const validKeys = keys.filter(k => k && k.length >= 8);

  const badge      = document.getElementById('api-badge');
  const status     = document.getElementById('status-text');
  const keyCountRow = document.getElementById('key-count-row');
  const keyCount   = document.getElementById('key-count');

  if (validKeys.length > 0) {
    badge.textContent = '✓ Đã cấu hình';
    badge.className = 'api-badge api-ok';
    status.textContent = 'Sẵn sàng phân tích với Gemini AI';
    keyCountRow.style.display = 'flex';
    keyCount.textContent = validKeys.length + ' key';
  } else {
    badge.textContent = '✗ Chưa có key';
    badge.className = 'api-badge api-none';
    status.textContent = 'Cần thêm API Key Gemini để dùng AI';
  }
});
