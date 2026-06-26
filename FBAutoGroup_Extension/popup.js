// Configs & State
let activeTab = 'tab-post';
let groups = [];
let logs = [];
let postImagesBase64 = []; // Stores Base64 of selected images


// DOM Elements
const tabButtons = document.querySelectorAll('.tab-btn');
const tabPanes = document.querySelectorAll('.tab-pane');

// Tab Switching
tabButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    const targetTab = btn.getAttribute('data-tab');
    
    tabButtons.forEach(b => b.classList.remove('active'));
    tabPanes.forEach(p => p.classList.remove('active'));
    
    btn.classList.add('active');
    const pane = document.getElementById(targetTab);
    if (pane) pane.classList.add('active');
    
    activeTab = targetTab;
    
    if (activeTab === 'tab-groups') {
      renderGroupsTable();
    }
  });
});

// Write sample house info
const sampleHouseText = `202 - 167/14 NGUYỄN VĂN THƯƠNG [Ẩn/hiện]
15/05/2026 09:25:15
167/14 NGUYỄN VĂN THƯƠNG, Phường 25, Quận Bình Thạnh, Thành phố Hồ Chí Minh
Giá cho thuê: 5,000,000
Cọc thuê: HĐ 12 th - cọc 1 th
Điện: 3,800/kWh
Nước: 100,000/ng
Xe: 0/xe
Quản lý: 0/ph
Wifi: Miễn phí
M.giặt: 0/ng
Thẻ: 0/ng
Phí DV: 150,000

Phòng: Phòng Studio
Toilet: Riêng
Khóa cổng: Vân tay
Cọc giữ chỗ: 2,000,000
Vị trí: Lầu 2
Để xe: Chung
Giờ giấc: Tự do
Hẹn bổ sung cọc: 3
Diện tích: 20m2
Sân phơi: Chung
Hẹn dọn vào: 5

Gác: X | Cửa sổ: ✓ | Ban công: X
Tủ lạnh: ✓ | Tivi: X | Máy giặt: Chung
Kệ bếp: ✓ | Bồn rửa chén: ✓ | Nước nóng: X
Giường: ✓ | Nệm: ✓ | Tủ quần áo: ✓
Chung chủ: X | Thang máy: X | Bảo vệ: X
Máy lạnh: ✓ | Giếng trời: X
Nuôi thú cưng: Có (kèm điều kiện)
Tiện ích xung quanh:
PHỐ VĂN PHÒNG | Vị trí: Đường D1 cũ | Thực tế: Dân trí cao, nhiều cafe decor | Tiện ích: Pearl Plaza, ĐH GTVT, Cao ốc văn phòng dày đặc.
Trạng thái: Trống`;

document.getElementById('btnSampleHouse').addEventListener('click', () => {
  document.getElementById('rawHouseText').value = sampleHouseText.trim();
  addLog('Đã nạp thông tin căn nhà mẫu.', 'system');
  parseHouseInfo();
});

// Smart House Parser
// Smart House Parser
function parseHouseInfo() {
  const text = document.getElementById('rawHouseText').value;
  if (!text.trim()) {
    alert('Vui lòng nhập hoặc dán thông tin căn nhà trước!');
    return;
  }

  addLog('Đang phân tích thông tin căn nhà...', 'system');

  // Helper to parse key-value pairs
  const parseKeyValues = (rawText) => {
    const kv = {};
    const lines = rawText.split('\n');
    lines.forEach(line => {
      // Split by '|' for multiple items per line
      const parts = line.split('|');
      parts.forEach(part => {
        const colonIdx = part.indexOf(':');
        if (colonIdx > -1) {
          const key = part.substring(0, colonIdx).trim().toLowerCase();
          const value = part.substring(colonIdx + 1).trim();
          if (key && value) {
            kv[key] = value;
          }
        }
      });
    });
    return kv;
  };

  // Helper to check if a value is positive (e.g. ✓, có, riêng)
  const isPositive = (val) => {
    if (!val) return false;
    const lower = val.toLowerCase().trim();
    return lower === '✓' || 
           lower === 'yes' || 
           lower === 'có' || 
           lower.startsWith('có') || 
           lower === 'riêng' || 
           lower === 'tự do' || 
           lower === 'vân tay' || 
           lower === 'miễn phí';
  };

  const kv = parseKeyValues(text);

  let address = '';
  let district = '';
  let price = '';
  let area = '';
  let holdingDeposit = '';
  let rentDeposit = '';

  // 1. Extract Address Line
  const lines = text.split('\n');
  for (let line of lines) {
    const cleanLine = line.replace(/^[➔➔\->\s*]+/g, '').trim();
    if (
      (cleanLine.includes('Phường') || cleanLine.includes('P.') || cleanLine.includes('Quận') || cleanLine.includes('Thành phố') || cleanLine.includes('Q.')) &&
      (cleanLine.includes('Hồ Chí Minh') || cleanLine.includes('HCM') || cleanLine.includes('Đường') || cleanLine.split(',').length >= 3 || cleanLine.includes('Cần Thơ'))
    ) {
      address = cleanLine.split('[Ẩn/hiện]')[0].trim();
      break;
    }
  }

  // Fallback for address
  if (!address) {
    const addressMatch = text.match(/(?:Dia chi|Địa chỉ)?[^\n]+(?:Bình Thạnh|Thủ Đức|Quận \d+|Q\.\d+|District \d+|Phường \d+|Hồ Chí Minh|Cần Thơ)/i);
    if (addressMatch) {
      address = addressMatch[0].replace(/^[➔➔\->\s*]+/g, '').trim();
    }
  }

  // 2. Extract District
  const districtSource = address || text;
  const districtMatch = districtSource.match(/(Quận\s+\d+|Quận\s+[A-Za-zÀ-Ỹa-zà-ỹ]+(?:\s+[A-Za-zÀ-Ỹa-zà-ỹ]+)*|Q\.\s*\d+|Q\.[A-Za-z0-9]+|Bình Thạnh|Thủ Đức|Gò Vấp|Phú Nhuận|Tân Bình|Tân Phú|Bình Tân|Cái Răng|Ninh Kiều|Bình Thủy)/i);
  if (districtMatch) {
    district = districtMatch[0].trim();
  } else {
    district = 'Chưa rõ';
  }

  // Clean up district name display
  if (district.toLowerCase().startsWith('q.')) {
    district = district.replace(/q\./i, 'Quận ').trim();
  }

  // 3. Extract Price
  const priceMatch = text.match(/(?:Giá cho thuê|Giá thuê|Giá|Price):\s*([0-9\.,]+)/i) 
                  || text.match(/([0-9\.,]+)\s*(?:triệu|tr|đ|VND|vnd)/i);
  if (priceMatch) {
    price = priceMatch[1].trim();
    if (!price.includes('000') && parseFloat(price.replace(',', '.')) < 100) {
      price = price + ' Triệu/tháng';
    } else {
      price = formatCurrency(price) + ' đ/tháng';
    }
  }

  // 4. Extract Area (Diện tích)
  const areaMatch = text.match(/(?:Diện tích|Dtg|S):\s*([0-9]+)\s*m2/i)
                 || text.match(/([0-9]+)\s*m2/i);
  if (areaMatch) {
    area = areaMatch[1].trim() + ' m²';
  }

  // 5. Extract Deposits (Cọc thuê & Cọc giữ chỗ)
  const holdingDepMatch = text.match(/(?:Cọc giữ chỗ|Giữ chỗ|Đặt cọc):\s*([0-9\.,]+)/i);
  if (holdingDepMatch) {
    const rawVal = holdingDepMatch[1].replace(/[^0-9]/g, '');
    if (rawVal) {
      const millions = parseInt(rawVal) / 1000000;
      holdingDeposit = millions % 1 === 0 ? `${millions}M` : formatCurrency(rawVal) + 'đ';
    }
  } else {
    holdingDeposit = '3M';
  }

  const rentDepMatch = text.match(/(?:Cọc thuê|Tiền cọc):\s*([^\n]+)/i);
  if (rentDepMatch) {
    rentDeposit = rentDepMatch[1].trim();
  } else {
    rentDeposit = 'Cọc 1 tháng';
  }

  // 6. Dynamic Room/Building amenities extraction
  const roomItems = [];
  const buildingItems = [];

  // Define known building keys
  const buildingKeys = ['chung chủ', 'thang máy', 'bảo vệ', 'sân phơi', 'nuôi thú cưng', 'thú cưng', 'toilet', 'giờ giấc', 'khóa cổng', 'để xe'];

  // Map of custom display names for room amenities
  const roomKeyDisplayNames = {
    'máy lạnh': 'Máy lạnh',
    'gác': 'Có gác',
    'kệ bếp': 'Kệ bếp',
    'bồn rửa chén': 'Bồn rửa chén',
    'giường': 'Giường',
    'nệm': 'Nệm',
    'tủ quần áo': 'Tủ quần áo',
    'tủ lạnh': 'Tủ lạnh',
    'tivi': 'Tivi',
    'nước nóng': 'Máy nước nóng',
    'cửa sổ': 'Cửa sổ thoáng mát',
    'ban công': 'Ban công rộng rãi',
    'giếng trời': 'Giếng trời thông thoáng'
  };

  // Process all keys parsed from the text
  Object.keys(kv).forEach(rawKey => {
    const key = rawKey.trim();
    const val = kv[key];
    
    // Check if it is a building key
    if (buildingKeys.includes(key)) {
      return;
    }

    // Otherwise, it is a room item.
    // If it has a checkmark or is positive, add to roomItems
    if (isPositive(val)) {
      const displayName = roomKeyDisplayNames[key] || (key.charAt(0).toUpperCase() + key.slice(1));
      roomItems.push(displayName);
    }
  });

  // Handle building keys specifically
  // Toilet
  const toiletVal = kv['toilet'];
  if (toiletVal) {
    if (toiletVal.toLowerCase().includes('riêng')) {
      buildingItems.push('Toilet riêng biệt, khép kín');
    } else if (toiletVal.toLowerCase().includes('chung')) {
      buildingItems.push('Toilet chung');
    }
  }

  // Giờ giấc
  const gioGiacVal = kv['giờ giấc'];
  if (gioGiacVal) {
    if (gioGiacVal.toLowerCase().includes('tự do')) {
      buildingItems.push('Giờ giấc tự do, không hạn chế');
    } else {
      buildingItems.push(`Giờ giấc: ${gioGiacVal}`);
    }
  }

  // Chung chủ
  const chungChuVal = kv['chung chủ'];
  if (chungChuVal) {
    const lowerChung = chungChuVal.toLowerCase();
    if (lowerChung.includes('x') || lowerChung.includes('không')) {
      buildingItems.push('Không chung chủ');
    } else if (isPositive(chungChuVal)) {
      buildingItems.push('Chung chủ');
    }
  }

  // Khóa cổng
  const khoaCongVal = kv['khóa cổng'];
  if (khoaCongVal) {
    if (khoaCongVal.toLowerCase().includes('vân tay')) {
      buildingItems.push('Khóa cổng vân tay cực kỳ an ninh');
    } else if (khoaCongVal.toLowerCase().includes('thường')) {
      buildingItems.push('Khóa cổng an toàn');
    } else if (isPositive(khoaCongVal)) {
      buildingItems.push('Khóa cổng vân tay / thẻ từ an ninh');
    }
  }

  // Bảo vệ
  if (kv['bảo vệ']) {
    if (isPositive(kv['bảo vệ'])) {
      buildingItems.push('Có bảo vệ an ninh 24/7');
    }
  }

  // Thang máy
  if (kv['thang máy']) {
    if (isPositive(kv['thang máy'])) {
      buildingItems.push('Thang máy di chuyển hiện đại');
    }
  }

  // Sân phơi
  if (kv['sân phơi']) {
    if (isPositive(kv['sân phơi']) || kv['sân phơi'].toLowerCase().includes('chung')) {
      buildingItems.push('Sân phơi đồ rộng rãi, đón nắng');
    }
  }

  // Thú cưng (explicitly check for "không" vs "có")
  const petVal = kv['nuôi thú cưng'] || kv['thú cưng'];
  if (petVal) {
    const lowerPet = petVal.toLowerCase();
    if (lowerPet.includes('không') || lowerPet.includes('x') || lowerPet.includes('no')) {
      buildingItems.push('Không được nuôi thú cưng');
    } else if (isPositive(petVal)) {
      if (lowerPet.includes('điều kiện')) {
        buildingItems.push('Cho phép nuôi thú cưng (kèm điều kiện)');
      } else {
        buildingItems.push('Cho phép nuôi thú cưng');
      }
    }
  }

  // Specific room items like may giat
  const mayGiatVal = kv['máy giặt'] || kv['m.giặt'];
  if (mayGiatVal) {
    const lowerGiat = mayGiatVal.toLowerCase();
    if (isPositive(mayGiatVal)) {
      roomItems.push('Máy giặt');
    } else if (lowerGiat.includes('chung')) {
      roomItems.push('Máy giặt dùng chung');
    }
  }

  let roomItemsStr = '';
  if (roomItems.length > 0) {
    roomItemsStr = 'Phòng có sẵn:\n' + roomItems.map(item => `* ${item}`).join('\n');
  } else {
    roomItemsStr = 'Phòng sạch sẽ, thoáng mát.';
  }

  let buildingItemsStr = '';
  if (buildingItems.length > 0) {
    buildingItemsStr = 'Tiện ích:\n' + buildingItems.map(item => `* ${item}`).join('\n');
  }

  // 8. Parse utility costs (Chi phí)
  const formatCost = (val, defaultVal) => {
    if (!val) return defaultVal;
    const lower = val.toLowerCase().trim();
    if (lower === '0' || lower.startsWith('0/') || lower === 'miễn phí' || lower === 'free') {
      return 'Miễn phí';
    }
    if (lower === 'không' || lower === 'không có' || lower === 'x') {
      return 'Không có';
    }
    let formatted = val.replace(/,/g, '.');
    if (!formatted.includes('đ') && !formatted.includes('VND') && !formatted.includes('vnd')) {
      if (/[0-9]/.test(formatted)) {
        formatted = formatted.replace(/(\d+(\.\d+)?)/, '$1đ');
      }
    }
    return formatted;
  };

  const dien = formatCost(kv['điện'], '3.800đ/kWh');
  const nuoc = formatCost(kv['nước'], '20.000đ/m3');
  const phiDv = formatCost(kv['phí dv'] || kv['phí dịch vụ'], 'Miễn phí');
  const xe = formatCost(kv['xe'], 'Miễn phí');
  const wifi = formatCost(kv['wifi'], 'Miễn phí');
  const quanLy = formatCost(kv['quản lý'], 'Miễn phí');
  const mayGiatCost = formatCost(kv['m.giặt'] || kv['máy giặt'], 'Miễn phí');

  let costsList = [];
  costsList.push(`Điện: ${dien}`);
  costsList.push(`Nước: ${nuoc}`);
  if (phiDv !== 'Miễn phí' && phiDv !== 'Không có') costsList.push(`Phí dịch vụ: ${phiDv}`);
  if (quanLy !== 'Miễn phí' && quanLy !== 'Không có') costsList.push(`Phí quản lý: ${quanLy}`);
  costsList.push(`Xe máy: ${xe}`);
  if (wifi !== 'Không có') costsList.push(`Wifi: ${wifi}`);
  if (mayGiatCost !== 'Không có') {
    costsList.push(`Máy giặt: ${mayGiatCost}`);
  }

  let costsStr = 'Chi phí:\n' + costsList.map(item => `* ${item}`).join('\n');

  // Set Values in UI
  document.getElementById('valDistrict').innerText = district || 'Thủ Đức';
  document.getElementById('valPrice').innerText = price || 'Chưa rõ';
  document.getElementById('valAddress').innerText = address || 'Chưa rõ';
  document.getElementById('valArea').innerText = area || 'Chưa rõ';
  document.getElementById('parsedCard').style.display = 'block';

  // Automatically suggest keywords for group matching
  let keywords = [];
  if (district) keywords.push(district.trim());
  if (address) {
    const streetMatch = address.match(/(?:Đường|Phố)?\s*([A-ZÀ-Ỹa-zà-ỹ0-9\s]+),/);
    if (streetMatch && streetMatch[1] && !streetMatch[1].includes('Phường')) {
      keywords.push(streetMatch[1].trim());
    }
  }
  keywords.push('Phòng trọ');
  keywords.push('Căn hộ');
  
  const uniqueKeywords = [...new Set(keywords)].filter(k => k.length > 2);
  document.getElementById('areaKeywords').value = uniqueKeywords.join(', ');

  // Generate Attractive Post Content
  let generatedTitle = `CHO THUÊ PHÒNG TRỌ FULL NỘI THẤT – ${district.toUpperCase()} – DỌN VÀO Ở ĐƯỢC NGAY`;

  let generatedPost = `📍 ${address || 'Địa chỉ chưa rõ'}

💰 Giá thuê: ${price || 'Liên hệ'}
📐 Diện tích: ${area || 'Chưa rõ'}
🔒 ${rentDeposit} (giữ chỗ ${holdingDeposit})

${roomItemsStr}

${buildingItemsStr}

${costsStr}

Khu vực thuận tiện di chuyển, gần nhiều tiện ích sinh hoạt hằng ngày.

Phòng đang trống – xem phòng được luôn.

📞 Liên hệ Zalo 0342633403 ( Vũ Đình Sang )`;

  document.getElementById('postTitle').value = generatedTitle;
  document.getElementById('postTemplate').value = generatedPost;
  addLog('Đã trích xuất thông tin căn hộ và sinh bài viết mẫu thành công!', 'success');
  
  // Render matched groups list right under keywords
  renderMatchedGroupsTable();

  // Save details to storage
  saveStateToStorage();
}

document.getElementById('btnParseHouse').addEventListener('click', parseHouseInfo);

// Helper formatting function
function formatCurrency(val) {
  const cleanVal = val.replace(/[^0-9]/g, '');
  if (!cleanVal) return val;
  return new Intl.NumberFormat('vi-VN').format(parseInt(cleanVal));
}

// Log Terminal Handler
function addLog(text, type = 'system', save = true, forceTime = null) {
  const logTerminal = document.getElementById('logTerminal');
  if (!logTerminal) return;

  const now = new Date();
  const timeStr = forceTime || `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  
  const logLine = document.createElement('div');
  logLine.className = `log-line ${type}`;
  logLine.innerHTML = `<span style="color: #64748b;">[${timeStr}]</span> ${text}`;
  logTerminal.appendChild(logLine);
  
  // Keep scrolling to the bottom
  logTerminal.scrollTop = logTerminal.scrollHeight;

  // Add to in-memory logs
  logs.push({ time: timeStr, text, type });
  if (logs.length > 200) logs.shift(); // Cap logs
  
  if (save) {
    chrome.storage.local.set({ appLogs: logs });
  }
}

document.getElementById('btnClearLogs').addEventListener('click', () => {
  const logTerminal = document.getElementById('logTerminal');
  if (logTerminal) {
    logTerminal.innerHTML = '<div class="log-line system">[Hệ thống] Đã xóa nhật ký.</div>';
  }
  logs = [];
  chrome.storage.local.set({ appLogs: [] });
});

// Local Storage & State Management
function saveStateToStorage() {
  const state = {
    rawHouseText: document.getElementById('rawHouseText').value,
    postTitle: document.getElementById('postTitle').value,
    postTemplate: document.getElementById('postTemplate').value,
    areaKeywords: document.getElementById('areaKeywords').value,
    postDelay: document.getElementById('postDelay').value,
    searchKeywords: document.getElementById('searchKeywords').value,
    joinLimit: document.getElementById('joinLimit').value,
    joinDelay: document.getElementById('joinDelay').value,
    groups: groups,
    postImagesBase64: postImagesBase64
  };

  chrome.storage.local.set({ extensionState: state, facebookGroups: groups }, () => {
    // Saved successfully
  });
}


function restoreStateFromStorage() {
  chrome.storage.local.get(['extensionState', 'facebookGroups', 'appLogs'], (result) => {
    if (result.extensionState) {
      const state = result.extensionState;
      document.getElementById('rawHouseText').value = state.rawHouseText || '';
      document.getElementById('postTitle').value = state.postTitle || '';
      document.getElementById('postTemplate').value = state.postTemplate || '';
      document.getElementById('areaKeywords').value = state.areaKeywords || '';
      document.getElementById('postDelay').value = state.postDelay || '30';
      document.getElementById('searchKeywords').value = state.searchKeywords || 'cho thuê phòng trọ bình thạnh';
      document.getElementById('joinLimit').value = state.joinLimit || '10';
      document.getElementById('joinDelay').value = state.joinDelay || '20';
      postImagesBase64 = state.postImagesBase64 || [];
      renderImagePreviews();

      if (state.rawHouseText) {
        // Trigger a parse so the visual card shows up if there was previous text
        setTimeout(parseHouseInfo, 100);
      }
    }
    
    if (result.facebookGroups) {
      groups = result.facebookGroups;
      let changed = false;
      groups.forEach(g => {
        if (g.checked === undefined) {
          g.checked = true;
          changed = true;
        }
        const cleaned = cleanAreaName(g.area);
        if (g.area !== cleaned) {
          g.area = cleaned;
          changed = true;
        }
      });
      if (changed) {
        chrome.storage.local.set({ facebookGroups: groups });
      }
    } else if (result.extensionState && result.extensionState.groups) {
      groups = result.extensionState.groups;
      groups.forEach(g => {
        if (g.checked === undefined) {
          g.checked = true;
        }
        g.area = cleanAreaName(g.area);
      });
    }
    
    // Load logs
    if (result.appLogs && Array.isArray(result.appLogs)) {
      logs = [];
      const logTerminal = document.getElementById('logTerminal');
      if (logTerminal) logTerminal.innerHTML = '';
      result.appLogs.forEach(log => {
        addLog(log.text, log.type, false, log.time);
      });
    }
    
    renderGroupsTable();
    updateGroupStats();
    renderMatchedGroupsTable();
  });
}


// Render Groups Table
function renderGroupsTable() {
  const tbody = document.getElementById('groupsTableBody');
  if (!tbody) return;

  updateAreaDropdown();

  const filterText = document.getElementById('groupFilterInput').value.toLowerCase().trim();
  const selectedArea = document.getElementById('areaSelectFilter').value;

  // Cập nhật số lượng nhóm thuộc khu vực đã chọn
  const totalInArea = groups.filter(g => {
    if (selectedArea === 'all') return true;
    return (g.area || 'Chưa rõ') === selectedArea;
  }).length;
  const areaGroupCountBadge = document.getElementById('areaGroupCountBadge');
  if (areaGroupCountBadge) {
    areaGroupCountBadge.innerText = `${totalInArea} nhóm`;
  }

  const filteredGroups = groups.filter(g => {
    // 1. Filter by Area
    if (selectedArea !== 'all' && (g.area || 'Chưa rõ') !== selectedArea) {
      return false;
    }
    // 2. Filter by Search Text
    if (!filterText) return true;
    return g.name.toLowerCase().includes(filterText) || 
           (g.area && g.area.toLowerCase().includes(filterText));
  });


  if (filteredGroups.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="4" style="text-align: center; color: #a1a1aa; padding: 20px;">
          Không tìm thấy nhóm nào phù hợp.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = '';
  filteredGroups.forEach((g, index) => {
    const tr = document.createElement('tr');
    
    // Status Badge
    let badgeClass = 'badge-joined';
    let statusText = 'Đã tham gia';
    if (g.status === 'pending') {
      badgeClass = 'badge-pending';
      statusText = 'Đang chờ';
    } else if (g.status === 'queued') {
      badgeClass = 'badge-queued';
      statusText = 'Hàng đợi';
    } else if (g.status === 'posted') {
      badgeClass = 'badge-posted';
      statusText = 'Đã đăng bài';
    }

    tr.innerHTML = `
      <td><input type="checkbox" class="group-select" data-id="${g.id}" ${g.checked !== false ? 'checked' : ''}></td>
      <td>
        <div class="group-name-col">
          <a href="${g.url}" target="_blank">${escapeHtml(g.name)}</a>
        </div>
      </td>
      <td><span style="color: #60a5fa; font-weight: 500;">${escapeHtml(g.area || 'Chưa rõ')}</span></td>
      <td><span class="badge ${badgeClass}">${statusText}</span></td>
    `;

    // Hook checkbox event
    const cb = tr.querySelector('.group-select');
    cb.addEventListener('change', (e) => {
      const gid = e.target.getAttribute('data-id');
      const grp = groups.find(x => x.id == gid);
      if (grp) {
        grp.checked = e.target.checked;
        saveStateToStorage();
        updateGroupStats();
      }
    });

    tbody.appendChild(tr);
  });
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function updateGroupStats() {
  document.getElementById('totalGroupsCount').innerText = groups.length;
  const selectedCount = groups.filter(g => g.checked !== false).length;
  document.getElementById('selectedGroupsCount').innerText = selectedCount;
}

// Search filter group list
document.getElementById('groupFilterInput').addEventListener('input', renderGroupsTable);

// Check all checkbox
document.getElementById('checkAllGroups').addEventListener('change', (e) => {
  const isChecked = e.target.checked;
  groups.forEach(g => {
    g.checked = isChecked;
  });
  saveStateToStorage();
  renderGroupsTable();
  updateGroupStats();
});

// Import Groups Simulation & Reality
document.getElementById('btnImportGroups').addEventListener('click', () => {
  addLog('Đang quét danh sách nhóm từ tài khoản Facebook của bạn...', 'system');
  
  chrome.runtime.sendMessage({ action: 'syncFacebookGroups' }, (response) => {
    if (chrome.runtime.lastError) {
      // Fallback/Simulate for development
      addLog('Không tìm thấy tab Facebook active để đồng bộ. Đang giả lập dữ liệu nhóm để phát triển...', 'warning');
      simulateGroupsImport();
    } else if (response && response.status === 'started') {
      addLog('Đã bắt đầu quét tài khoản Facebook để lấy danh sách nhóm. Vui lòng giữ tab Facebook mở.', 'success');
    }
  });
});

document.getElementById('btnDeleteAllGroups').addEventListener('click', () => {
  const selectedArea = document.getElementById('areaSelectFilter').value;
  
  if (selectedArea === 'all') {
    const checkedCount = groups.filter(g => g.checked !== false).length;
    if (checkedCount === 0) {
      alert('Không có nhóm nào được tích chọn để xóa!');
      return;
    }
    if (confirm(`Bạn có chắc chắn muốn xóa ${checkedCount} nhóm đang được tích chọn không? Hành động này không thể hoàn tác.`)) {
      groups = groups.filter(g => g.checked === false);
      saveStateToStorage();
      chrome.storage.local.set({ facebookGroups: groups }, () => {
        renderGroupsTable();
        updateGroupStats();
        renderMatchedGroupsTable();
        addLog(`Đã xóa ${checkedCount} nhóm được tích chọn.`, 'warning');
      });
    }
  } else {
    const checkedCount = groups.filter(g => (g.area || 'Chưa rõ') === selectedArea && g.checked !== false).length;
    if (checkedCount === 0) {
      alert(`Không có nhóm nào được tích chọn thuộc khu vực "${selectedArea}" để xóa!`);
      return;
    }
    if (confirm(`Bạn có chắc chắn muốn xóa ${checkedCount} nhóm đang được tích chọn thuộc khu vực "${selectedArea}" không? Hành động này không thể hoàn tác.`)) {
      groups = groups.filter(g => !((g.area || 'Chưa rõ') === selectedArea && g.checked !== false));
      saveStateToStorage();
      chrome.storage.local.set({ facebookGroups: groups }, () => {
        renderGroupsTable();
        updateGroupStats();
        renderMatchedGroupsTable();
        addLog(`Đã xóa ${checkedCount} nhóm được tích chọn thuộc khu vực "${selectedArea}".`, 'warning');
      });
    }
  }
});

function simulateGroupsImport() {
  const sampleGroups = [
    { id: 1, name: 'Hội Cho Thuê Phòng Trọ Bình Thạnh giá rẻ', url: 'https://www.facebook.com/groups/phongtrobinhthanh', area: 'Bình Thạnh', status: 'joined', checked: true },
    { id: 2, name: 'Mua Bán Nhà Đất Quận Bình Thạnh HCM', url: 'https://www.facebook.com/groups/nhadatbinhthanh', area: 'Bình Thạnh', status: 'joined', checked: true },
    { id: 3, name: 'Tìm phòng trọ, Nhà nguyên căn Quận Bình Thạnh', url: 'https://www.facebook.com/groups/timphongbinhthanh', area: 'Bình Thạnh', status: 'joined', checked: true },
    { id: 4, name: 'Cho Thuê Căn Hộ Dịch Vụ, Chung Cư Mini TP.HCM', url: 'https://www.facebook.com/groups/canhohcm', area: 'Hồ Chí Minh', status: 'joined', checked: false },
    { id: 5, name: 'Hội Bất Động Sản Quận 1 & Quận 3', url: 'https://www.facebook.com/groups/nhadatq1q3', area: 'Quận 1', status: 'joined', checked: false },
    { id: 6, name: 'Cho thuê phòng trọ Quận Bình Thạnh - D1 - Nguyễn Văn Thương', url: 'https://www.facebook.com/groups/phongtrod1', area: 'Bình Thạnh', status: 'joined', checked: true }
  ];

  // Merge thay vì ghi đè hoàn toàn để tránh mất các nhóm mới thêm
  let addedCount = 0;
  sampleGroups.forEach(sampleG => {
    const exists = groups.some(g => g.url.toLowerCase() === sampleG.url.toLowerCase());
    if (!exists) {
      groups.push(sampleG);
      addedCount++;
    }
  });

  saveStateToStorage();
  chrome.storage.local.set({ facebookGroups: groups });
  renderGroupsTable();
  updateGroupStats();
  renderMatchedGroupsTable();
  addLog(`Đồng bộ thành công! Đã thêm ${addedCount} nhóm mẫu mới, giữ nguyên ${groups.length - addedCount} nhóm hiện tại của bạn.`, 'success');
}

// Start Posting Process
const btnStartPosting = document.getElementById('btnStartPosting');
const btnStopPosting = document.getElementById('btnStopPosting');

btnStartPosting.addEventListener('click', () => {
  const postTitle = document.getElementById('postTitle').value.trim();
  const postTemplateRaw = document.getElementById('postTemplate').value;
  const postTemplate = postTitle ? `${postTitle}\n\n${postTemplateRaw}` : postTemplateRaw;
  const areaKeywords = document.getElementById('areaKeywords').value;
  const postDelay = parseInt(document.getElementById('postDelay').value) || 30;

  if (!postTemplate) {
    alert('Vui lòng nhập nội dung bài viết trước khi đăng!');
    return;
  }

  // Chỉ lấy những nhóm đã tích chọn và ở trạng thái Chưa đăng (Đã tham gia hoặc Đang chờ duyệt)
  let targetGroups = groups.filter(g => g.checked !== false && (g.status === 'joined' || g.status === 'pending' || !g.status));

  if (targetGroups.length === 0) {
    alert('Không tìm thấy nhóm nào được tích chọn hoặc tất cả nhóm đã chọn đã được đăng bài!');
    addLog('Huỷ đăng bài: Chưa chọn nhóm hoặc các nhóm đã chọn đã đăng bài.', 'error');
    return;
  }

  addLog(`Bắt đầu đăng bài lên ${targetGroups.length} nhóm phù hợp khu vực...`, 'success');
  addLog(`Khoảng trễ: ${postDelay} giây giữa mỗi bài đăng để chống checkpoint.`, 'system');

  btnStartPosting.disabled = true;
  btnStopPosting.disabled = false;
  document.getElementById('globalStatus').innerText = 'Đang đăng bài...';
  document.getElementById('globalStatus').style.color = 'var(--color-success)';

  // Send message to background to handle posting queue
  chrome.runtime.sendMessage({
    action: 'startPostingQueue',
    targetGroups: targetGroups,
    postTitle: postTitle,
    postText: postTemplateRaw, // Send pure text, not concatenated
    postDelay: postDelay,
    postImages: postImagesBase64
  });
});


btnStopPosting.addEventListener('click', () => {
  chrome.runtime.sendMessage({ action: 'stopPostingQueue' });
  addLog('Đã gửi yêu cầu dừng đăng bài.', 'warning');
  const box = document.getElementById('postingCountdownBox');
  if (box) box.style.display = 'none';
});

// Start Joining Process
const btnStartJoining = document.getElementById('btnStartJoining');
const btnStopJoining = document.getElementById('btnStopJoining');

btnStartJoining.addEventListener('click', () => {
  const searchKeywords = document.getElementById('searchKeywords').value;
  const joinLimit = parseInt(document.getElementById('joinLimit').value) || 10;
  const joinDelay = parseInt(document.getElementById('joinDelay').value) || 20;

  if (!searchKeywords.trim()) {
    alert('Vui lòng nhập từ khóa tìm kiếm nhóm!');
    return;
  }

  addLog(`Bắt đầu tìm kiếm & tự động tham gia nhóm với từ khóa: "${searchKeywords}"`, 'success');
  
  btnStartJoining.disabled = true;
  btnStopJoining.disabled = false;
  document.getElementById('globalStatus').innerText = 'Đang tham gia nhóm...';
  document.getElementById('globalStatus').style.color = 'var(--color-warning)';

  chrome.runtime.sendMessage({
    action: 'startJoiningQueue',
    searchKeywords: searchKeywords,
    joinLimit: joinLimit,
    joinDelay: joinDelay
  });
});

btnStopJoining.addEventListener('click', () => {
  chrome.runtime.sendMessage({ action: 'stopJoiningQueue' });
  addLog('Đã gửi yêu cầu dừng tham gia nhóm.', 'warning');
});

// Toggle custom area input in import
const btnToggleCustomImportArea = document.getElementById('btnToggleCustomImportArea');
const importAreaSelect = document.getElementById('importAreaSelect');
const importAreaCustom = document.getElementById('importAreaCustom');
if (btnToggleCustomImportArea && importAreaSelect && importAreaCustom) {
  btnToggleCustomImportArea.addEventListener('click', () => {
    if (importAreaCustom.style.display === 'none') {
      importAreaCustom.style.display = 'block';
      importAreaSelect.style.display = 'none';
      btnToggleCustomImportArea.innerText = 'Chọn Sẵn';
    } else {
      importAreaCustom.style.display = 'none';
      importAreaSelect.style.display = 'block';
      btnToggleCustomImportArea.innerText = 'KV Mới';
      importAreaCustom.value = '';
    }
  });
}

// Import direct group links
const btnImportDirectUrls = document.getElementById('btnImportDirectUrls');
if (btnImportDirectUrls) {
  btnImportDirectUrls.addEventListener('click', () => {
    const textarea = document.getElementById('directGroupUrls');
    if (!textarea) return;

    const rawText = textarea.value;
    if (!rawText.trim()) {
      alert('Vui lòng nhập ít nhất một link nhóm Facebook!');
      return;
    }

    const lines = rawText.split('\n');
    let addedCount = 0;
    let duplicateCount = 0;

    const isCustomActive = importAreaCustom && importAreaCustom.style.display === 'block';

    lines.forEach(line => {
      let trimmed = line.trim();
      if (!trimmed) return;

      // Simple normalisation / validation of Facebook group URLs
      if (!trimmed.includes('facebook.com/groups/')) {
        if (/^[0-9a-zA-Z.-]+$/.test(trimmed)) {
          trimmed = 'https://www.facebook.com/groups/' + trimmed;
        } else {
          addLog(`Bỏ qua dòng không hợp lệ: "${trimmed}"`, 'warning');
          return;
        }
      }

      // Ensure scheme is present
      if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
        trimmed = 'https://' + trimmed;
      }

      // Clean URL: strip query parameters and trailing slash
      let cleanUrl = trimmed.split('?')[0];
      if (cleanUrl.endsWith('/')) {
        cleanUrl = cleanUrl.slice(0, -1);
      }

      // Check duplicate in existing groups
      const isDuplicate = groups.some(g => g.url.toLowerCase() === cleanUrl.toLowerCase());
      if (isDuplicate) {
        duplicateCount++;
        return;
      }

      // Extract a guess name/ID from the URL slug
      let extractedName = 'Nhóm Facebook';
      try {
        const urlObj = new URL(cleanUrl);
        const paths = urlObj.pathname.split('/').filter(p => p && p !== 'groups');
        if (paths[0]) {
          extractedName = decodeURIComponent(paths[0]).replace(/[-_.]/g, ' ');
        }
      } catch (e) {}

      // Capitalize first letters of each word
      if (extractedName && extractedName !== 'Nhóm Facebook') {
        extractedName = extractedName.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      }

      // Guess or assign the area
      let assignedArea = '';
      if (isCustomActive && importAreaCustom.value.trim()) {
        assignedArea = importAreaCustom.value.trim();
      } else if (!isCustomActive && importAreaSelect && importAreaSelect.value !== 'auto') {
        assignedArea = importAreaSelect.value;
      } else {
        assignedArea = cleanAreaName(extractedName);
      }

      const newGroup = {
        id: Date.now() + Math.random(),
        name: extractedName,
        url: cleanUrl,
        area: assignedArea,
        status: 'joined',
        checked: true
      };

      groups.push(newGroup);
      addedCount++;
    });

    if (addedCount > 0) {
      saveStateToStorage();
      chrome.storage.local.set({ facebookGroups: groups }, () => {
        renderGroupsTable();
        updateGroupStats();
        renderMatchedGroupsTable();
        addLog(`Đã thêm thành công ${addedCount} nhóm mới từ link trực tiếp! Trạng thái: "Đã tham gia".${duplicateCount > 0 ? ` (Bỏ qua ${duplicateCount} nhóm trùng lặp)` : ''}`, 'success');
      });
      textarea.value = '';
      if (isCustomActive && importAreaCustom) {
        // Toggle back to select dropdown and update options
        importAreaCustom.style.display = 'none';
        importAreaSelect.style.display = 'block';
        btnToggleCustomImportArea.innerText = 'KV Mới';
        importAreaCustom.value = '';
      }
    } else if (duplicateCount > 0) {
      alert(`Tất cả các link nhóm bạn nhập (${duplicateCount} nhóm) đều đã tồn tại trong danh sách.`);
      addLog(`Không thêm được nhóm nào vì tất cả đều đã trùng lặp.`, 'warning');
    } else {
      alert('Không tìm thấy link nhóm Facebook hợp lệ nào.');
    }
  });
}

// Listen to updates from background.js
chrome.runtime.onMessage.addListener((message) => {
  if (!message || !message.action) return;

  if (message.action === 'logMessage') {
    if (message.log) {
      addLog(message.log.text, message.log.type, false, message.log.time);
    } else {
      addLog(message.text, message.logType || 'system', false);
    }
  }

  if (message.action === 'postingCountdown') {
    const box = document.getElementById('postingCountdownBox');
    const timer = document.getElementById('postingCountdownTimer');
    if (box && timer) {
      if (message.seconds > 0) {
        timer.innerText = message.seconds;
        box.style.display = 'flex';
      } else {
        box.style.display = 'none';
      }
    }
  }

  if (message.action === 'postingQueueFinished') {
    btnStartPosting.disabled = false;
    btnStopPosting.disabled = true;
    document.getElementById('globalStatus').innerText = 'Đang dừng';
    document.getElementById('globalStatus').style.color = 'var(--text-secondary)';
    const box = document.getElementById('postingCountdownBox');
    if (box) box.style.display = 'none';
    addLog('Tiến trình đăng bài đã kết thúc.', 'system');
  }

  if (message.action === 'joiningQueueFinished') {
    btnStartJoining.disabled = false;
    btnStopJoining.disabled = true;
    document.getElementById('globalStatus').innerText = 'Đang dừng';
    document.getElementById('globalStatus').style.color = 'var(--text-secondary)';
    addLog('Tiến trình tham gia nhóm đã kết thúc.', 'system');
  }

  if (message.action === 'updateGroupsList') {
    if (message.groups) {
      groups = message.groups;
      groups.forEach(g => {
        if (g.checked === undefined) {
          g.checked = true;
        }
        g.area = cleanAreaName(g.area);
      });
      renderGroupsTable();
      updateGroupStats();
      renderMatchedGroupsTable();
    }
  }
});

// Restore State on Startup
document.addEventListener('DOMContentLoaded', () => {
  restoreStateFromStorage();
  setupImageUploadHandlers();
  setupAreaSelectionHandlers();
  setupMatchedGroupsSelector();
  updateCountdownUI();
  updateActiveButtonsUI();
  addLog('Khởi động giao diện hoàn tất.', 'system');
});

// Image Upload Helpers
function setupImageUploadHandlers() {
  const btnSelect = document.getElementById('btnSelectImages');
  const fileInput = document.getElementById('postImages');

  if (btnSelect && fileInput) {
    btnSelect.addEventListener('click', () => fileInput.click());
    
    fileInput.addEventListener('change', (e) => {
      const files = Array.from(e.target.files);
      const remainingSlots = 6 - postImagesBase64.length;
      
      if (remainingSlots <= 0) {
        alert('Chỉ được chọn tối đa 6 hình ảnh!');
        return;
      }

      const filesToProcess = files.slice(0, remainingSlots);
      
      filesToProcess.forEach(file => {
        const reader = new FileReader();
        reader.onload = (event) => {
          postImagesBase64.push(event.target.result);
          saveStateToStorage();
          renderImagePreviews();
        };
        reader.readAsDataURL(file);
      });
      
      // Clear input so same file can be selected again
      fileInput.value = '';
    });
  }
}

function renderImagePreviews() {
  const container = document.getElementById('imagePreviewContainer');
  if (!container) return;

  container.innerHTML = '';
  postImagesBase64.forEach((base64, index) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'preview-img-wrapper';
    
    wrapper.innerHTML = `
      <img src="${base64}" alt="Xem trước">
      <button class="btn-remove-img" data-index="${index}">&times;</button>
    `;
    
    wrapper.querySelector('.btn-remove-img').addEventListener('click', () => {
      postImagesBase64.splice(index, 1);
      saveStateToStorage();
      renderImagePreviews();
    });
    
    container.appendChild(wrapper);
  });
}

// Area Selection Handlers
function setupAreaSelectionHandlers() {
  const btnSelect = document.getElementById('btnSelectAllInArea');
  const btnUnselect = document.getElementById('btnUnselectAllInArea');
  const btnReset = document.getElementById('btnResetAllInArea');
  const btnSetPosted = document.getElementById('btnSetPostedAllInArea');
  const areaSelect = document.getElementById('areaSelectFilter');
  
  if (btnSelect && btnUnselect) {
    btnSelect.addEventListener('click', () => {
      const selectedArea = areaSelect.value;
      groups.forEach(g => {
        const areaName = g.area || 'Chưa rõ';
        if (selectedArea === 'all' || areaName === selectedArea) {
          g.checked = true;
        }
      });
      saveStateToStorage();
      renderGroupsTable();
      updateGroupStats();
      addLog(`Đã TÍCH CHỌN tất cả các nhóm thuộc khu vực: "${selectedArea === 'all' ? 'Tất cả' : selectedArea}"`, 'success');
    });

    btnUnselect.addEventListener('click', () => {
      const selectedArea = areaSelect.value;
      groups.forEach(g => {
        const areaName = g.area || 'Chưa rõ';
        if (selectedArea === 'all' || areaName === selectedArea) {
          g.checked = false;
        }
      });
      saveStateToStorage();
      renderGroupsTable();
      updateGroupStats();
      addLog(`Đã BỎ TÍCH tất cả các nhóm thuộc khu vực: "${selectedArea === 'all' ? 'Tất cả' : selectedArea}"`, 'warning');
    });
  }

  if (btnReset) {
    btnReset.addEventListener('click', () => {
      const selectedArea = areaSelect.value;
      let count = 0;
      groups.forEach(g => {
        const areaName = g.area || 'Chưa rõ';
        if (selectedArea === 'all' || areaName === selectedArea) {
          // Chỉ reset nếu nhóm được tích chọn (checked !== false) và đang có trạng thái posted/failed
          if (g.checked !== false && (g.status === 'posted' || g.status === 'failed')) {
            g.status = 'joined';
            count++;
          }
        }
      });
      if (count > 0) {
        saveStateToStorage();
        chrome.storage.local.set({ facebookGroups: groups });
        renderGroupsTable();
        updateGroupStats();
        renderMatchedGroupsTable();
        addLog(`Đã RESET trạng thái cho ${count} nhóm được tích chọn thuộc khu vực: "${selectedArea === 'all' ? 'Tất cả' : selectedArea}"`, 'success');
      } else {
        addLog(`Không có nhóm được tích chọn nào cần reset trạng thái thuộc khu vực: "${selectedArea === 'all' ? 'Tất cả' : selectedArea}"`, 'warning');
      }
    });
  }

  if (btnSetPosted) {
    btnSetPosted.addEventListener('click', () => {
      const selectedArea = areaSelect.value;
      let count = 0;
      groups.forEach(g => {
        const areaName = g.area || 'Chưa rõ';
        if (selectedArea === 'all' || areaName === selectedArea) {
          // Chỉ đổi trạng thái nếu nhóm được tích chọn (checked !== false) và chưa ở trạng thái posted
          if (g.checked !== false && g.status !== 'posted') {
            g.status = 'posted';
            count++;
          }
        }
      });
      if (count > 0) {
        saveStateToStorage();
        chrome.storage.local.set({ facebookGroups: groups });
        renderGroupsTable();
        updateGroupStats();
        renderMatchedGroupsTable();
        addLog(`Đã chuyển trạng thái ĐÃ ĐĂNG BÀI cho ${count} nhóm được tích chọn thuộc khu vực: "${selectedArea === 'all' ? 'Tất cả' : selectedArea}"`, 'success');
      } else {
        addLog(`Không có nhóm được tích chọn nào cần chuyển trạng thái thuộc khu vực: "${selectedArea === 'all' ? 'Tất cả' : selectedArea}"`, 'warning');
      }
    });
  }

  if (areaSelect) {
    areaSelect.addEventListener('change', () => {
      renderGroupsTable();
    });
  }
}


function updateAreaDropdown() {
  const select = document.getElementById('areaSelectFilter');
  const importSelect = document.getElementById('importAreaSelect');
  if (!select) return;

  const currentVal = select.value;
  const currentImportVal = importSelect ? importSelect.value : 'auto';
  
  // Extract unique areas
  const areas = [...new Set(groups.map(g => g.area || 'Chưa rõ'))].filter(a => a.trim().length > 0);
  
  select.innerHTML = '<option value="all">-- Tất cả khu vực --</option>';
  areas.forEach(area => {
    const opt = document.createElement('option');
    opt.value = area;
    opt.innerText = area;
    select.appendChild(opt);
  });

  // Restore previous selection if valid
  if (areas.includes(currentVal)) {
    select.value = currentVal;
  } else {
    select.value = 'all';
  }

  // Populate import dropdown
  if (importSelect) {
    importSelect.innerHTML = '<option value="auto">-- Tự động nhận diện --</option>';
    areas.forEach(area => {
      const opt = document.createElement('option');
      opt.value = area;
      opt.innerText = area;
      importSelect.appendChild(opt);
    });
    if (areas.includes(currentImportVal) || currentImportVal === 'auto') {
      importSelect.value = currentImportVal;
    } else {
      importSelect.value = 'auto';
    }
  }
}

// Matched Groups Selector in Tab 1 (Đăng Bài)
function setupMatchedGroupsSelector() {
  const keywordsInput = document.getElementById('areaKeywords');
  if (keywordsInput) {
    keywordsInput.addEventListener('input', renderMatchedGroupsTable);
  }
}

// Global object to track expanded states of area accordions
let expandedAreas = {};

function renderMatchedGroupsTable() {
  const container = document.getElementById('matchedGroupsContainer');
  const areaList = document.getElementById('matchedGroupsAreaList');
  if (!container || !areaList) return;

  if (groups.length === 0) {
    container.style.display = 'none';
    return;
  }

  container.style.display = 'block';
  areaList.innerHTML = '';

  // Nhóm toàn bộ các nhóm theo khu vực (lấy tất cả từ quản lý nhóm)
  const grouped = {};
  groups.forEach(g => {
    const areaName = g.area || 'Chưa rõ';
    if (!grouped[areaName]) {
      grouped[areaName] = [];
    }
    grouped[areaName].push(g);
  });

  // Render each area group
  Object.keys(grouped).forEach(areaName => {
    const list = grouped[areaName];
    const totalCount = list.length;
    const checkedCount = list.filter(g => g.checked !== false).length;
    const allChecked = totalCount > 0 && checkedCount === totalCount;
    
    // Check if this area is set to expanded (default to true)
    if (expandedAreas[areaName] === undefined) {
      expandedAreas[areaName] = true;
    }
    const isExpanded = expandedAreas[areaName];

    const card = document.createElement('div');
    card.className = 'area-group-card';

    card.innerHTML = `
      <div class="area-group-header">
        <div class="area-group-label-container">
          <input type="checkbox" class="area-group-checkbox" data-area="${escapeHtml(areaName)}" ${allChecked ? 'checked' : ''}>
          <span>KV ${escapeHtml(areaName)}</span>
          <span class="area-group-badge">${checkedCount}/${totalCount} nhóm</span>
        </div>
        <span class="area-group-toggle ${isExpanded ? 'open' : ''}">▼</span>
      </div>
      <div class="area-group-sublist" style="display: ${isExpanded ? 'flex' : 'none'};">
        <!-- Subgroups -->
      </div>
    `;

    const sublist = card.querySelector('.area-group-sublist');

    // Populate subgroups
    list.forEach(g => {
      const item = document.createElement('div');
      item.className = 'sublist-item';
      
      let statusIcon = '';
      if (g.status === 'posted') {
        statusIcon = '<span class="status-icon-posted" style="color: var(--color-success); font-weight: bold; margin-left: 6px; font-size: 14px;" title="Đã đăng bài thành công">✓</span>';
      } else if (g.status === 'failed') {
        statusIcon = '<span class="status-icon-failed" style="color: var(--color-danger); font-weight: bold; margin-left: 6px; font-size: 14px;" title="Đăng bài thất bại">✗</span>';
      }
      
      item.innerHTML = `
        <input type="checkbox" class="matched-group-select" data-id="${g.id}" ${g.checked !== false ? 'checked' : ''}>
        <div class="group-name-col" style="display: flex; align-items: center; gap: 4px;">
          <a href="${g.url}" target="_blank">${escapeHtml(g.name)}</a>
          ${statusIcon}
        </div>
      `;

      // Subgroup checkbox change
      item.querySelector('.matched-group-select').addEventListener('change', (e) => {
        const gid = e.target.getAttribute('data-id');
        const grp = groups.find(x => x.id == gid);
        if (grp) {
          grp.checked = e.target.checked;
          saveStateToStorage();
          renderMatchedGroupsTable(); // Re-render to update counts
          renderGroupsTable(); // Sync other tabs
          updateGroupStats();
        }
      });

      sublist.appendChild(item);
    });

    // Toggle accordion expand/collapse
    card.querySelector('.area-group-header').addEventListener('click', (e) => {
      // Prevent toggling if user clicked the checkbox directly
      if (e.target.classList.contains('area-group-checkbox')) return;

      expandedAreas[areaName] = !expandedAreas[areaName];
      const arrow = card.querySelector('.area-group-toggle');
      if (expandedAreas[areaName]) {
        sublist.style.display = 'flex';
        arrow.classList.add('open');
      } else {
        sublist.style.display = 'none';
        arrow.classList.remove('open');
      }
    });

    // Area-level checkbox change (Select/Deselect all in area)
    card.querySelector('.area-group-checkbox').addEventListener('change', (e) => {
      const isChecked = e.target.checked;
      list.forEach(g => {
        g.checked = isChecked;
      });
      saveStateToStorage();
      renderMatchedGroupsTable();
      renderGroupsTable();
      updateGroupStats();
      addLog(`Đã ${isChecked ? 'tích chọn' : 'bỏ tích'} toàn bộ nhóm khu vực: "${areaName}"`, isChecked ? 'success' : 'warning');
    });

    areaList.appendChild(card);
  });
}

function cleanAreaName(keyword) {
  if (!keyword) return 'Chưa rõ';
  
  const locations = [
    'Bình Thạnh', 'Thủ Đức', 'Gò Vấp', 'Phú Nhuận', 'Tân Bình', 'Tân Phú', 'Bình Tân',
    'Quận 1', 'Quận 2', 'Quận 3', 'Quận 4', 'Quận 5', 'Quận 6', 'Quận 7', 'Quận 8', 'Quận 9', 'Quận 10', 'Quận 11', 'Quận 12',
    'Cần Thơ', 'Đà Nẵng', 'Hải Phòng', 'Hà Nội', 'Hồ Chí Minh', 'Bình Dương', 'Đồng Nai'
  ];
  
  const lowerKeyword = keyword.toLowerCase();
  for (let loc of locations) {
    if (lowerKeyword.includes(loc.toLowerCase())) {
      return loc;
    }
  }
  
  const prefixes = [
    'cho thuê phòng trọ', 'cho thuê căn hộ', 'cho thuê nhà trọ', 'cho thuê',
    'thuê phòng trọ', 'thuê căn hộ', 'thuê nhà', 'phòng trọ', 'căn hộ',
    'tìm phòng', 'tìm nhà', 'hội', 'diễn đàn', 'nhóm', 'chia sẻ'
  ];
  
  let cleaned = keyword;
  prefixes.forEach(pref => {
    const reg = new RegExp('\\b' + pref + '\\b', 'gi');
    cleaned = cleaned.replace(reg, '');
  });
  
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  
  if (cleaned.length > 0) {
    return cleaned.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
  
  return 'Chưa rõ';
}

let localCountdownInterval = null;

function updateCountdownUI() {
  chrome.storage.local.get(['postingActive', 'nextPostTime'], (result) => {
    const postingActive = result.postingActive;
    const nextPostTime = result.nextPostTime;
    const box = document.getElementById('postingCountdownBox');
    const textSpan = document.getElementById('postingCountdownText');
    
    if (!box) return;

    if (postingActive) {
      box.style.display = 'flex';
      if (nextPostTime && nextPostTime > Date.now()) {
        const remainingSeconds = Math.ceil((nextPostTime - Date.now()) / 1000);
        if (textSpan) {
          textSpan.innerHTML = `Bài đăng tiếp theo sau: <strong id="postingCountdownTimer">${remainingSeconds}</strong> giây`;
        }
        
        // Start local interval if not already running
        if (!localCountdownInterval) {
          localCountdownInterval = setInterval(updateCountdownUI, 1000);
        }
      } else {
        if (textSpan) {
          textSpan.innerHTML = `Đang tiến hành đăng bài lên nhóm...`;
        }
        if (localCountdownInterval) {
          clearInterval(localCountdownInterval);
          localCountdownInterval = null;
        }
      }
    } else {
      box.style.display = 'none';
      if (localCountdownInterval) {
        clearInterval(localCountdownInterval);
        localCountdownInterval = null;
      }
    }
  });
}

function updateActiveButtonsUI() {
  chrome.storage.local.get(['postingActive', 'joiningActive'], (result) => {
    const btnStartPosting = document.getElementById('btnStartPosting');
    const btnStopPosting = document.getElementById('btnStopPosting');
    const btnStartJoining = document.getElementById('btnStartJoining');
    const btnStopJoining = document.getElementById('btnStopJoining');
    const globalStatus = document.getElementById('globalStatus');

    if (result.postingActive) {
      if (btnStartPosting) btnStartPosting.disabled = true;
      if (btnStopPosting) btnStopPosting.disabled = false;
      if (globalStatus) {
        globalStatus.innerText = 'Đang đăng bài...';
        globalStatus.style.color = 'var(--color-success)';
      }
    } else if (result.joiningActive) {
      if (btnStartJoining) btnStartJoining.disabled = true;
      if (btnStopJoining) btnStopJoining.disabled = false;
      if (globalStatus) {
        globalStatus.innerText = 'Đang tham gia nhóm...';
        globalStatus.style.color = 'var(--color-warning)';
      }
    } else {
      if (btnStartPosting) btnStartPosting.disabled = false;
      if (btnStopPosting) btnStopPosting.disabled = true;
      if (btnStartJoining) btnStartJoining.disabled = false;
      if (btnStopJoining) btnStopJoining.disabled = true;
      if (globalStatus) {
        globalStatus.innerText = 'Đang dừng';
        globalStatus.style.color = 'var(--text-secondary)';
      }
    }
  });
}

// Listen to storage changes to sync countdown and active states in real-time
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local') {
    if (changes.nextPostTime || changes.postingActive) {
      updateCountdownUI();
    }
    if (changes.postingActive || changes.joiningActive) {
      updateActiveButtonsUI();
    }
  }
});




