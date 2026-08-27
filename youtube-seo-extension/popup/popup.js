document.getElementById('btn-options').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

// Quản lý toggle YouTube & Facebook
const toggleYt = document.getElementById('toggle-youtube');
const toggleFb = document.getElementById('toggle-facebook');

// Load cài đặt toggle
chrome.storage.sync.get(['enableYoutube', 'enableFacebook'], (data) => {
  toggleYt.checked = data.enableYoutube !== false; // mặc định true
  toggleFb.checked = data.enableFacebook !== false; // mặc định true
});

toggleYt.addEventListener('change', () => {
  chrome.storage.sync.set({ enableYoutube: toggleYt.checked });
});

toggleFb.addEventListener('change', () => {
  chrome.storage.sync.set({ enableFacebook: toggleFb.checked });
});

// Nút mở Facebook Tạo Thước Phim (luôn mở tab mới tương tự YouTube, tự động theo Page gần nhất)
document.getElementById('btn-fb')?.addEventListener('click', () => {
  chrome.storage.local.get(['last_facebook_asset_id', 'last_facebook_url'], (res) => {
    let targetUrl = 'https://business.facebook.com/latest/posts/published_posts';
    if (res && res.last_facebook_asset_id) {
      targetUrl = `https://business.facebook.com/latest/posts/published_posts/?asset_id=${res.last_facebook_asset_id}`;
    } else if (res && res.last_facebook_url) {
      targetUrl = res.last_facebook_url;
    }
    // Luôn luôn tạo một Tab Mới
    chrome.tabs.create({ url: targetUrl });
  });
});

// Load trạng thái API key
chrome.storage.sync.get(['geminiApiKey', 'geminiApiKeys'], (data) => {
  const keys = [...(data.geminiApiKeys || [])];
  if (data.geminiApiKey && !keys.includes(data.geminiApiKey)) {
    keys.unshift(data.geminiApiKey);
  }
  const validKeys = keys.filter(k => k && k.length >= 8);

  const badge       = document.getElementById('api-badge');
  const status      = document.getElementById('status-text');
  const keyCountRow = document.getElementById('key-count-row');
  const keyCount    = document.getElementById('key-count');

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
