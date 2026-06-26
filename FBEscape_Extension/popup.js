let currentData = [];
let allScrapedData = {};
let autoDownload = false;
let listVisible = false;
let targetCount = 100;
const defaultTopics = [
  { value: "thể thao", label: "Thể thao" },
  { value: "giải trí", label: "Giải trí" },
  { value: "công nghệ", label: "Công nghệ" },
  { value: "giáo dục", label: "Giáo dục" },
  { value: "ẩm thực", label: "Ẩm thực" },
  { value: "mua sắm", label: "Mua sắm" },
  { value: "du lịch", label: "Du lịch" },
  { value: "sức khỏe", label: "Sức khỏe" },
  { value: "doanh nghiệp", label: "Doanh nghiệp" },
  { value: "cộng đồng", label: "Cộng đồng" }
];


function updateStatus(text, color = '#000') {
  const statusEl = document.getElementById('status');
  if (statusEl) {
    statusEl.innerText = text;
    statusEl.style.color = color;
  }
}

function updateResultCount(text) {
  const resultCountEl = document.getElementById('resultCount');
  if (resultCountEl) {
    resultCountEl.innerText = text;
  }
}

function updateSavedSummary() {
  const savedSummary = document.getElementById('savedSummary');
  const listEl = document.getElementById('linkList');
  const exportContainer = document.getElementById('exportButtonsContainer');
  
  if (!savedSummary || !listEl) return;

  if (currentData.length === 0) {
    savedSummary.style.display = 'none';
    listEl.style.display = 'none';
    if (exportContainer) exportContainer.style.display = 'none';
    return;
  }

  savedSummary.style.display = 'block';
  savedSummary.innerText = `Đã lưu ${currentData.length} fanpage. Nhấn để xem.`;

  if (listVisible) {
    listEl.style.display = 'block';
    renderList(currentData);
  } else {
    listEl.style.display = 'none';
  }

  if (exportContainer) {
    exportContainer.style.display = 'flex';
    exportContainer.innerHTML = '';
    const numBatches = Math.ceil(currentData.length / 100);
    for (let i = 0; i < numBatches; i++) {
      const start = i * 100;
      const end = Math.min((i + 1) * 100, currentData.length);
      const btn = document.createElement('button');
      btn.className = 'btn-export-small';
      btn.innerText = `Xuất Excel (${start + 1}-${end})`;
      btn.onclick = () => exportPartialData(start, end);
      exportContainer.appendChild(btn);
    }
  }
}

function normalizeFacebookUrl(rawUrl) {
  let url = String(rawUrl || '').trim();
  if (!url) return '';
  url = url.split('?')[0].split('#')[0];
  url = url.replace(/^https?:\/\/(?:m\.|www\.)?/i, 'https://www.');
  if (url.endsWith('/')) {
    url = url.slice(0, -1);
  }
  return url;
}

function renderList(data) {
  const listEl = document.getElementById('linkList');
  if (!listEl) return;
  listEl.innerHTML = '';
  data.forEach((page, index) => {
    const item = document.createElement('div');
    item.className = 'link-item';
    item.innerHTML = `
      <div style="display: flex; width: 100%; align-items: center;">
        <span class="link-stt" style="margin-right: 10px;">${index + 1}</span>
        <div class="link-info" style="flex: 1; overflow: hidden; margin-right: 5px;">
          <div class="link-name">${escapeHtml(page.name)}</div>
          <a class="link-url" href="${page.url}" target="_blank">${page.url}</a>
        </div>
      </div>
    `;

    listEl.appendChild(item);
  });
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function exportPartialData(startIndex, endIndex) {
  if (currentData.length === 0) return;

  const dataToExport = currentData.slice(startIndex, endIndex);
  if (dataToExport.length === 0) return;

  const sheetData = dataToExport.map((page, index) => ({
    'STT': startIndex + index + 1,
    'Tên Fanpage': page.name,
    'Đường dẫn (Link)': page.url
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetData, { header: ['STT', 'Tên Fanpage', 'Đường dẫn (Link)'] });

  // Make links clickable in Excel
  dataToExport.forEach((page, index) => {
    const rowIndex = index + 2; // Data rows start at index 2 (row 1 is headers)
    const cellRef = `C${rowIndex}`;
    if (ws[cellRef]) {
      ws[cellRef].l = { Target: page.url, Tooltip: page.url };
    }
  });

  ws['!cols'] = [
    { wch: 6 },
    { wch: 40 },
    { wch: 60 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, `Fanpages ${startIndex + 1}-${endIndex}`);

  const topic = document.getElementById('topicSelect')?.value || 'fanpages';
  const fileName = `${topic}_${startIndex + 1}-${endIndex}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

function exportCurrentData() {
  if (currentData.length === 0) return;

  const sheetData = currentData.map((page, index) => ({
    'STT': index + 1,
    'Tên Fanpage': page.name,
    'Đường dẫn (Link)': page.url
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetData, { header: ['STT', 'Tên Fanpage', 'Đường dẫn (Link)'] });

  // Make links clickable in Excel
  currentData.forEach((page, index) => {
    const rowIndex = index + 2;
    const cellRef = `C${rowIndex}`;
    if (ws[cellRef]) {
      ws[cellRef].l = { Target: page.url, Tooltip: page.url };
    }
  });

  ws['!cols'] = [
    { wch: 6 },
    { wch: 40 },
    { wch: 60 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Fanpages');

  const topic = document.getElementById('topicSelect')?.value || 'fanpages';
  const fileName = `${topic}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

function checkAndAutoDownload(storage) {
  if (!autoDownload || currentData.length < targetCount) return;

  storage.get(['downloadedCounts'], (result) => {
    let downloadedCounts = result.downloadedCounts || {};
    const currentTopic = document.getElementById('topicSelect').value;
    let lastDownloaded = downloadedCounts[currentTopic] || 0;

    let updated = false;
    const numBatches = Math.floor(currentData.length / 100);
    
    for (let i = 0; i < numBatches; i++) {
      const batchEnd = (i + 1) * 100;
      if (lastDownloaded < batchEnd) {
        const start = i * 100;
        exportPartialData(start, batchEnd);
        lastDownloaded = batchEnd;
        updated = true;
      }
    }

    if (updated) {
      downloadedCounts[currentTopic] = lastDownloaded;
      storage.set({ downloadedCounts: downloadedCounts });
    }
  });
}

function clearSavedData(storage) {
  const savedSummary = document.getElementById('savedSummary');
  const exportBtn = document.getElementById('exportBtn');
  const startBtn = document.getElementById('startBtn');
  const topicSelect = document.getElementById('topicSelect');

  if (!storage) return;

  storage.get(['scrapedData', 'downloadedCounts'], (result) => {
    let allData = result.scrapedData || {};
    if (Array.isArray(allData)) allData = {};
    const currentTopic = topicSelect ? topicSelect.value : 'default';
    allData[currentTopic] = [];
    
    let downloadedCounts = result.downloadedCounts || {};
    downloadedCounts[currentTopic] = 0;
    
    storage.set({ scrapedData: allData, downloadedCounts: downloadedCounts }, () => {
      allScrapedData = allData;
      currentData = [];
      listVisible = false;
      updateStatus(`Dữ liệu của chủ đề "${currentTopic}" đã được xóa.`, '#ef4444');
      updateResultCount('Dữ liệu đã xóa.');
      updateSavedSummary();
      if (exportBtn) exportBtn.disabled = true;
      if (startBtn) startBtn.disabled = false;
      if (savedSummary) savedSummary.innerText = 'Dữ liệu đã xóa. Bắt đầu quét mới.';
    });
  });
}
function initializePopup() {
  const exportBtn = document.getElementById('exportBtn');
  const autoDownloadCheckbox = document.getElementById('autoDownloadCheckbox');
  const startBtn = document.getElementById('startBtn');
  const topicSelect = document.getElementById('topicSelect');
  const clearBtn = document.getElementById('clearBtn');
  const savedSummary = document.getElementById('savedSummary');
  const limitInput = document.getElementById('limitInput');
  const autoDownloadLimitText = document.getElementById('autoDownloadLimitText');

  if (!autoDownloadCheckbox || !startBtn || !topicSelect || !clearBtn || !savedSummary || !limitInput || !autoDownloadLimitText) {
    updateStatus('Popup thiếu thành phần giao diện.', '#ef4444');
    return;
  }

  const storage = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local ? chrome.storage.local : null;
  const runtime = typeof chrome !== 'undefined' && chrome.runtime ? chrome.runtime : null;

  if (!storage) {
    updateStatus('Không thể truy cập chrome.storage trong popup.', '#ef4444');
    return;
  }

  // Get UI elements for adding new topic and deleting active topic
  const addTopicBtn = document.getElementById('addTopicBtn');
  const deleteTopicBtn = document.getElementById('deleteTopicBtn');
  const newTopicForm = document.getElementById('newTopicForm');
  const newTopicInput = document.getElementById('newTopicInput');
  const saveTopicBtn = document.getElementById('saveTopicBtn');
  const cancelTopicBtn = document.getElementById('cancelTopicBtn');

  const updateDeleteBtnVisibility = () => {
    if (!deleteTopicBtn) return;
    const isDefault = defaultTopics.some(t => t.value === topicSelect.value);
    deleteTopicBtn.style.display = isDefault ? 'none' : 'block';
  };

  storage.get(['scrapedData', 'autoDownload', 'customTopics', 'targetCount'], (result) => {
    // Populate select elements dynamically
    const custom = (result && result.customTopics) || [];
    topicSelect.innerHTML = '';

    defaultTopics.forEach(topic => {
      const opt = document.createElement('option');
      opt.value = topic.value;
      opt.textContent = topic.label;
      topicSelect.appendChild(opt);
    });

    custom.forEach(topicName => {
      const opt = document.createElement('option');
      opt.value = topicName;
      opt.textContent = topicName;
      topicSelect.appendChild(opt);
    });

    if (result && result.targetCount !== undefined) {
      targetCount = parseInt(result.targetCount, 10) || 100;
      limitInput.value = targetCount;
    } else {
      targetCount = 100;
      limitInput.value = '';
    }
    autoDownloadLimitText.textContent = targetCount;

    if (result && result.autoDownload !== undefined) {
      autoDownload = result.autoDownload;
      autoDownloadCheckbox.checked = autoDownload;
    }

    if (result && result.scrapedData) {
      allScrapedData = Array.isArray(result.scrapedData) ? {} : result.scrapedData;
      const currentTopic = topicSelect.value;
      currentData = allScrapedData[currentTopic] || [];
      if (currentData.length > 0) {
        updateStatus(`Chủ đề: ${currentTopic}. Dữ liệu cũ: ${currentData.length} fanpage.`, '#10b981');
        updateResultCount(`Đã lưu: ${currentData.length}`);
      }
    }

    updateSavedSummary();
    checkAndAutoDownload(storage);
    updateDeleteBtnVisibility();
  });

  limitInput.addEventListener('input', () => {
    const val = parseInt(limitInput.value, 10);
    if (!isNaN(val) && val > 0) {
      targetCount = val;
    } else {
      targetCount = 100;
    }
    storage.set({ targetCount: targetCount });
    autoDownloadLimitText.textContent = targetCount;
  });

  if (addTopicBtn && newTopicForm && newTopicInput && saveTopicBtn && cancelTopicBtn) {
    addTopicBtn.addEventListener('click', () => {
      newTopicForm.style.display = 'flex';
      newTopicInput.focus();
      newTopicInput.value = '';
    });

    cancelTopicBtn.addEventListener('click', () => {
      newTopicForm.style.display = 'none';
      newTopicInput.value = '';
    });

    saveTopicBtn.addEventListener('click', () => {
      const value = newTopicInput.value.trim();
      if (!value) return;

      storage.get(['customTopics'], (res) => {
        let custom = (res && res.customTopics) || [];
        if (!custom.includes(value)) {
          custom.push(value);
          storage.set({ customTopics: custom }, () => {
            const opt = document.createElement('option');
            opt.value = value;
            opt.textContent = value;
            topicSelect.appendChild(opt);
            topicSelect.value = value;
            
            topicSelect.dispatchEvent(new Event('change'));
            
            newTopicForm.style.display = 'none';
            newTopicInput.value = '';
          });
        } else {
          topicSelect.value = value;
          topicSelect.dispatchEvent(new Event('change'));
          newTopicForm.style.display = 'none';
          newTopicInput.value = '';
        }
      });
    });

    newTopicInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        saveTopicBtn.click();
      }
    });
  }

  if (deleteTopicBtn) {
    deleteTopicBtn.addEventListener('click', () => {
      const topicToDelete = topicSelect.value;
      const isDefault = defaultTopics.some(t => t.value === topicToDelete);
      if (isDefault) return;

      if (confirm(`Bạn có chắc chắn muốn xóa danh mục "${topicToDelete}" và tất cả fanpage đã quét thuộc danh mục này?`)) {
        storage.get(['customTopics', 'scrapedData', 'downloadedCounts'], (res) => {
          let custom = (res && res.customTopics) || [];
          custom = custom.filter(t => t !== topicToDelete);

          let allData = (res && res.scrapedData) || {};
          if (allData[topicToDelete]) {
            delete allData[topicToDelete];
          }

          let downloadedCounts = (res && res.downloadedCounts) || {};
          if (downloadedCounts[topicToDelete] !== undefined) {
            delete downloadedCounts[topicToDelete];
          }

          storage.set({
            customTopics: custom,
            scrapedData: allData,
            downloadedCounts: downloadedCounts
          }, () => {
            allScrapedData = allData;
            
            // Re-populate select
            topicSelect.innerHTML = '';
            defaultTopics.forEach(topic => {
              const opt = document.createElement('option');
              opt.value = topic.value;
              opt.textContent = topic.label;
              topicSelect.appendChild(opt);
            });
            custom.forEach(topicName => {
              const opt = document.createElement('option');
              opt.value = topicName;
              opt.textContent = topicName;
              topicSelect.appendChild(opt);
            });

            // Select default first
            topicSelect.value = defaultTopics[0].value;
            topicSelect.dispatchEvent(new Event('change'));
            updateStatus(`Đã xóa danh mục "${topicToDelete}".`, '#ef4444');
          });
        });
      }
    });
  }

  topicSelect.addEventListener('change', () => {
    const currentTopic = topicSelect.value;
    currentData = allScrapedData[currentTopic] || [];
    if (currentData.length > 0) {
      updateStatus(`Chủ đề: ${currentTopic}. Dữ liệu cũ: ${currentData.length} fanpage.`, '#10b981');
      updateResultCount(`Đã lưu: ${currentData.length}`);
    } else {
      updateStatus('Hãy chọn chủ đề và bắt đầu.', '#fcd34d');
      updateResultCount('');
    }
    listVisible = false;
    document.getElementById('linkList').innerHTML = '';
    updateSavedSummary();
    updateDeleteBtnVisibility();
  });

  autoDownloadCheckbox.addEventListener('change', () => {
    autoDownload = autoDownloadCheckbox.checked;
    storage.set({ autoDownload: autoDownload });
  });

  clearBtn.addEventListener('click', () => {
    clearSavedData(storage);
  });

  startBtn.addEventListener('click', () => {
    const topic = topicSelect.value;
    updateStatus('Đang mở tab Facebook và bắt đầu cào...', '#fcd34d');
    updateResultCount('Đang chờ dữ liệu...');
    startBtn.disabled = true;
    if (exportBtn) exportBtn.disabled = true;
    document.getElementById('linkList').innerHTML = '';
    listVisible = false;
    updateSavedSummary();

    if (runtime) {
      runtime.sendMessage({ action: 'startScraping', topic: topic });
    } else {
      updateStatus('Không thể gửi thông điệp đến background.', '#ef4444');
      startBtn.disabled = false;
    }
  });

  savedSummary.addEventListener('click', () => {
    if (currentData.length === 0) return;
    listVisible = !listVisible;
    updateSavedSummary();
  });

  if (runtime) {
    runtime.onMessage.addListener((message) => {
      if (!message || !message.action) return;

      if (message.action === 'updateCount') {
        updateResultCount(`Đã thu thập: ${message.count} / ${targetCount}`);
      }

      if (message.action === 'scrapingComplete') {
        const topic = message.topic || topicSelect.value;
        allScrapedData[topic] = message.data || [];
        
        if (topic === topicSelect.value) {
          currentData = allScrapedData[topic];
          updateStatus('Thu thập hoàn tất! Đã lưu trữ.', '#10b981');
          updateResultCount(`Đã lưu: ${currentData.length}`);
          startBtn.disabled = false;
          if (exportBtn) exportBtn.disabled = currentData.length === 0;
          updateSavedSummary();

          checkAndAutoDownload(storage);
        }
      }
    });
  }

  if (exportBtn) exportBtn.addEventListener('click', exportCurrentData);
}

document.addEventListener('DOMContentLoaded', initializePopup);
