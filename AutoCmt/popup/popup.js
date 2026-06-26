document.addEventListener('DOMContentLoaded', () => {
  const container = document.getElementById('apiKeysContainer');
  const addKeyBtn = document.getElementById('addKeyBtn');
  const moodSelect = document.getElementById('moodSelect');
  const enableToggle = document.getElementById('enableToggle');
  const saveBtn = document.getElementById('saveBtn');
  const statusMessage = document.getElementById('statusMessage');

  let keys = ['']; // Default 1 empty key

  function renderKeys() {
    container.innerHTML = '';
    keys.forEach((key, index) => {
      const row = document.createElement('div');
      row.className = 'api-key-row';
      
      const input = document.createElement('input');
      input.type = 'password';
      input.placeholder = `API Key ${index + 1}...`;
      input.value = key;
      input.oninput = (e) => {
        keys[index] = e.target.value;
      };
      
      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'btn-delete';
      deleteBtn.innerHTML = '✕';
      deleteBtn.title = "Xóa Key này";
      deleteBtn.onclick = () => {
        keys.splice(index, 1);
        if (keys.length === 0) keys = ['']; // Always keep at least 1 row
        renderKeys();
      };
      
      row.appendChild(input);
      row.appendChild(deleteBtn);
      container.appendChild(row);
    });
  }

  // Load existing settings
  chrome.storage.local.get(['geminiApiKeys', 'geminiApiKey', 'autoCmtMood', 'autoCmtEnabled'], (result) => {
    if (result.geminiApiKeys && Array.isArray(result.geminiApiKeys) && result.geminiApiKeys.length > 0) {
      keys = result.geminiApiKeys;
    } else if (result.geminiApiKey) {
      // Migrate from old string
      keys = [result.geminiApiKey];
    }
    renderKeys();

    if (result.autoCmtMood) moodSelect.value = result.autoCmtMood;
    if (result.autoCmtEnabled !== undefined) enableToggle.checked = result.autoCmtEnabled;
  });

  addKeyBtn.addEventListener('click', () => {
    keys.push('');
    renderKeys();
  });

  // Save settings
  saveBtn.addEventListener('click', () => {
    // Clean up keys
    keys = keys.map(k => k.trim()).filter(k => k.length > 0);
    if (keys.length === 0) keys = [''];
    renderKeys();

    const mood = moodSelect.value;
    const enabled = enableToggle.checked;

    chrome.storage.local.set({
      geminiApiKeys: keys,
      geminiApiKey: keys[0] || '', // keep backwards compatibility just in case
      autoCmtMood: mood,
      autoCmtEnabled: enabled
    }, () => {
      // Show success message
      statusMessage.classList.remove('hidden');
      setTimeout(() => {
        statusMessage.classList.add('hidden');
      }, 2000);
    });
  });

  // Auto-save toggle immediately
  enableToggle.addEventListener('change', () => {
    chrome.storage.local.set({
      autoCmtEnabled: enableToggle.checked
    });
  });
});
