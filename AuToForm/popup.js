let students = [];

// Format Date for Logs
function getLogTime() {
  const d = new Date();
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;
}

// Render Logs to UI
function renderLogs(logsArray) {
  const logBox = document.getElementById('logMonitor');
  if (!logsArray || logsArray.length === 0) return;
  
  logBox.innerHTML = '';
  logsArray.forEach(log => {
    const div = document.createElement('div');
    div.className = 'log-item';
    
    let colorClass = '';
    if (log.msg.includes('✅')) colorClass = 'log-success';
    else if (log.msg.includes('⏩')) colorClass = 'log-highlight';

    div.innerHTML = `<span class="log-time">[${log.time}]</span> <span class="${colorClass}">${log.msg}</span>`;
    logBox.appendChild(div);
  });
  
  logBox.scrollTop = logBox.scrollHeight;
}

function updateProgress(completed, target, total, currentIndex = 0) {
  const badge = document.getElementById('statusCount');
  if (completed !== undefined && target !== undefined) {
    badge.innerText = `🔥 Đã điền: ${completed}/${target} | Tổng tiến độ: ${currentIndex}/${total} SV`;
  } else if (total) {
    badge.innerText = `Đã tải ${total} sinh viên (Đang ở dòng ${currentIndex + 3})`;
  } else {
    badge.innerText = `Đang đợi dữ liệu...`;
  }
}

function updateNextStudentUI(studentsArray, currentIndex) {
  const panel = document.getElementById('nextStudentPanel');
  const nameSpan = document.getElementById('nextStudentName');
  const msvSpan = document.getElementById('nextStudentMsv');
  const rowInput = document.getElementById('inputNextRow');
  
  if (studentsArray && studentsArray.length > 0 && currentIndex < studentsArray.length) {
    const student = studentsArray[currentIndex];
    nameSpan.innerText = student.fullName;
    msvSpan.innerText = student.msv;
    if (document.activeElement !== rowInput) {
      rowInput.value = currentIndex + 3; // Dòng Excel = index + 3
    }
    panel.style.display = 'block';
  } else {
    panel.style.display = 'none';
  }
}

// Xử lý sự kiện khi chọn file Excel
document.getElementById('excelFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;

  chrome.storage.local.get(['students', 'currentIndex', 'completedCount'], (result) => {
    let newIndex = 0;
    let newCompletedCount = 0;
    
    if (result.students && result.students.length > 0 && result.currentIndex > 0) {
      const confirmReset = confirm("Phát hiện tiến độ điền cũ. Bạn có muốn ĐẶT LẠI tiến độ về đầu (sinh viên thứ 1) không?\n\n- Chọn OK để đặt lại về đầu.\n- Chọn Cancel để giữ nguyên tiến độ cũ.");
      if (!confirmReset) {
        newIndex = result.currentIndex;
        newCompletedCount = result.completedCount || 0;
      }
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = new Uint8Array(event.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        
        let sheetName = workbook.SheetNames.includes('ds thi') ? 'ds thi' : workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        
        const json = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
        
        students = [];
        
        for (let i = 2; i < json.length; i++) {
          const row = json[i];
          if (!row || row.length < 4 || !row[1]) continue;
          
          const msv = String(row[1]).trim();
          const hoDem = String(row[2]).trim();
          const ten = String(row[3]).trim();
          
          const email = `${msv}@st.utc2.edu.vn`;
          const fullName = `${hoDem} ${ten}`;
          const age = Math.floor(Math.random() * (19 - 17 + 1)) + 17; 
          const province = "Hồ Chí Minh";
          
          students.push({ msv, email, fullName, hoDem, ten, age, province });
        }
        
        // Đảm bảo chỉ số không vượt quá danh sách mới
        if (newIndex >= students.length) {
          newIndex = 0;
          newCompletedCount = 0;
        }

        const initLog = [{ time: getLogTime(), msg: `📂 Đã tải danh sách từ file mới: ${students.length} dòng dữ liệu.` }];
        
        chrome.storage.local.set({ 
          students: students, 
          currentIndex: newIndex, 
          isRunning: false,
          logs: initLog,
          completedCount: newCompletedCount
        }, () => {
          updateProgress(newCompletedCount, undefined, students.length, newIndex);
          updateUI(false);
          renderLogs(initLog);
          updateNextStudentUI(students, newIndex);
        });
      } catch (error) {
        alert("Có lỗi xảy ra khi đọc file Excel: " + error.message);
      }
    };
    reader.readAsArrayBuffer(file);
  });
});

// Nút Bắt đầu
document.getElementById('btnStart').addEventListener('click', () => {
  let formUrl = document.getElementById('formUrl').value.trim();
  let targetCount = parseInt(document.getElementById('targetCount').value.trim(), 10);
  let delayTime = parseInt(document.getElementById('delayTime').value.trim(), 10);

  if (!formUrl) {
    alert("Vui lòng nhập Link Google Form vào ô phía trên!");
    return;
  }
  
  chrome.storage.local.get(['students', 'currentIndex', 'logs'], (result) => {
    if (!result.students || result.students.length === 0) {
      alert("Vui lòng tải file Excel trước khi bắt đầu!");
      return;
    }
    
    if (isNaN(targetCount) || targetCount <= 0) targetCount = result.students.length;
    // Đảm bảo không vượt quá số sinh viên còn lại
    if (targetCount > result.students.length - result.currentIndex) {
        targetCount = result.students.length - result.currentIndex; 
    }

    let logs = result.logs || [];
    logs.push({ time: getLogTime(), msg: `▶️ Bắt đầu điền ${targetCount} Forms...` });
    
    let dt = isNaN(delayTime) || delayTime < 0 ? 2 : delayTime;
    chrome.storage.local.set({ 
      isRunning: true, 
      formUrl: formUrl, 
      logs: logs,
      targetCount: targetCount,
      completedCount: 0,
      delayTime: dt
    }, () => {
      updateUI(true);
      renderLogs(logs);
      chrome.tabs.create({ url: formUrl });
    });
  });
});

// Nút Tạm dừng
document.getElementById('btnPause').addEventListener('click', () => {
  chrome.storage.local.get(['logs'], (res) => {
    let logs = res.logs || [];
    logs.push({ time: getLogTime(), msg: `⏸ Đã tạm dừng Tool.` });
    chrome.storage.local.set({ isRunning: false, logs: logs }, () => {
      updateUI(false);
      renderLogs(logs);
    });
  });
});

// Nút Tiếp tục
document.getElementById('btnResume').addEventListener('click', () => {
  let formUrl = document.getElementById('formUrl').value.trim();
  let newTargetCount = parseInt(document.getElementById('targetCount').value.trim(), 10);
  let newDelayTime = parseInt(document.getElementById('delayTime').value.trim(), 10);
  
  chrome.storage.local.get(['formUrl', 'logs', 'targetCount', 'completedCount', 'students', 'currentIndex', 'delayTime'], (res) => {
    let logs = res.logs || [];
    logs.push({ time: getLogTime(), msg: `▶️ Tiếp tục chạy Tool...` });
    
    let target = isNaN(newTargetCount) || newTargetCount <= 0 ? (res.targetCount || (res.students ? res.students.length : 0)) : newTargetCount;
    if (res.students && target > res.students.length - res.currentIndex) {
        target = res.students.length - res.currentIndex;
    }
    
    let dt = isNaN(newDelayTime) || newDelayTime < 0 ? (res.delayTime !== undefined ? res.delayTime : 2) : newDelayTime;

    chrome.storage.local.set({ isRunning: true, formUrl: formUrl, logs: logs, targetCount: target, delayTime: dt }, () => {
      updateUI(true);
      renderLogs(logs);
      if (res.formUrl || formUrl) chrome.tabs.create({ url: res.formUrl || formUrl });
    });
  });
});

function updateUI(isRunning) {
  document.getElementById('btnStart').disabled = isRunning;
  document.getElementById('btnPause').disabled = !isRunning;
  document.getElementById('btnResume').disabled = isRunning;
}

chrome.storage.local.get(['isRunning', 'students', 'currentIndex', 'formUrl', 'logs', 'completedCount', 'targetCount', 'delayTime'], (res) => {
  if (res.formUrl) document.getElementById('formUrl').value = res.formUrl;
  if (res.targetCount) document.getElementById('targetCount').value = res.targetCount;
  if (res.delayTime !== undefined) document.getElementById('delayTime').value = res.delayTime;
  
  let logs = res.logs || [];
  let displayedLogs = [...logs];
  if (res.students && res.students.length > 0) {
    const nextIdx = res.currentIndex || 0;
    displayedLogs.push({ time: getLogTime(), msg: `ℹ️ Đã tải ${res.students.length} sinh viên từ bộ nhớ tạm. Tiếp theo: dòng ${nextIdx + 3}` });
  }
  renderLogs(displayedLogs);
  
  updateProgress(res.completedCount, res.targetCount, res.students ? res.students.length : 0, res.currentIndex || 0);
  updateUI(res.isRunning);
  updateNextStudentUI(res.students, res.currentIndex || 0);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') {
    if (changes.logs) renderLogs(changes.logs.newValue);
    if (changes.isRunning) updateUI(changes.isRunning.newValue);
    
    chrome.storage.local.get(['completedCount', 'targetCount', 'students', 'currentIndex'], (res) => {
       updateProgress(res.completedCount, res.targetCount, res.students ? res.students.length : 0, res.currentIndex || 0);
       updateNextStudentUI(res.students, res.currentIndex || 0);
    });
  }
});

// Nút Xuất Excel kết quả
document.getElementById('btnExport').addEventListener('click', () => {
  chrome.storage.local.get(['students', 'currentIndex', 'formTitle'], (result) => {
    if (!result.students || result.students.length === 0) {
      alert("Chưa có dữ liệu sinh viên để xuất kết quả!");
      return;
    }

    const currentIndex = result.currentIndex || 0;
    const formTitle = result.formTitle || "Chưa xác định";
    
    // Tạo HTML bảng để MS Excel nhận diện được màu sắc và khoảng cách
    let html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta charset="utf-8">
      <style>
        table { border-collapse: collapse; font-family: 'Segoe UI', Arial, sans-serif; margin-top: 10px; }
        th, td { border: 1px solid #D1D5DB; padding: 6px; }
        th { background-color: #4F46E5; color: #FFFFFF; font-weight: bold; height: 35px; vertical-align: middle; }
        .summary { font-family: 'Segoe UI', Arial, sans-serif; font-size: 14px; font-weight: bold; margin-bottom: 6px; }
      </style>
    </head>
    <body>
      <div class="summary" style="font-size: 16px;">Tên form: <span style="color: #4F46E5;">${formTitle}</span></div>
      <div class="summary" style="margin-bottom: 12px;">Số lượng form đã gửi: <span style="color: #10B981;">${currentIndex}</span> / ${result.students.length}</div>
      <table>
        <tr>
          <th style="width: 120px;">MSSV</th>
          <th style="width: 220px;">Họ đệm</th>
          <th style="width: 120px;">Tên</th>
          <th style="width: 150px;">Trạng thái gửi</th>
        </tr>`;

    result.students.forEach((student, index) => {
      const hoDem = student.hoDem || "";
      const ten = student.ten || "";
      const hasSent = index < currentIndex ? "Đã gửi" : "Chưa gửi";
      const statusColor = hasSent === "Đã gửi" ? "#10B981" : "#EF4444";
      
      html += `
        <tr>
          <td style="text-align: center; height: 30px; vertical-align: middle;">${student.msv}</td>
          <td style="text-align: left; vertical-align: middle;">${hoDem}</td>
          <td style="text-align: center; vertical-align: middle;">${ten}</td>
          <td style="text-align: center; font-weight: bold; color: ${statusColor}; vertical-align: middle;">${hasSent}</td>
        </tr>`;
    });

    html += `</table></body></html>`;

    try {
      const blob = new Blob([html], { type: "application/vnd.ms-excel" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      
      let safeTitle = formTitle.replace(/[^a-zA-Z0-9_\-\u00C0-\u1EF9\s]/g, '').trim().replace(/\s+/g, '_');
      if (!safeTitle || safeTitle === "Chưa_xác_định" || safeTitle === "Chua_xac_dinh") safeTitle = "Ket_Qua_Dien_Form";
      a.download = `${safeTitle}.xls`;
      
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert("Lỗi xuất Excel: " + err.message);
    }
  });
});

// Khi người dùng tự nhập dòng Excel
document.getElementById('inputNextRow').addEventListener('change', (e) => {
  const row = parseInt(e.target.value, 10);
  chrome.storage.local.get(['students'], (res) => {
    if (!res.students || res.students.length === 0) return;
    const maxLine = res.students.length + 2;
    
    if (!isNaN(row) && row >= 3 && row <= maxLine) {
      const newIndex = row - 3;
      chrome.storage.local.set({ currentIndex: newIndex, completedCount: 0 }, () => {
         updateNextStudentUI(res.students, newIndex);
         updateProgress(0, undefined, res.students.length, newIndex);
      });
    } else {
      alert(`Dòng không hợp lệ! Vui lòng nhập từ 3 đến ${maxLine}`);
      chrome.storage.local.get(['currentIndex'], (innerRes) => {
         e.target.value = (innerRes.currentIndex || 0) + 3;
      });
    }
  });
});

// Lưu Số lượng form muốn điền khi thay đổi
document.getElementById('targetCount').addEventListener('change', (e) => {
  let val = parseInt(e.target.value, 10);
  if (!isNaN(val) && val > 0) {
    chrome.storage.local.set({ targetCount: val });
  }
});

// Lưu Thời gian nghỉ khi thay đổi
document.getElementById('delayTime').addEventListener('change', (e) => {
  let val = parseInt(e.target.value, 10);
  if (!isNaN(val) && val >= 0) {
    chrome.storage.local.set({ delayTime: val });
  }
});

// Nút Đặt lại tiến độ
document.getElementById('btnReset').addEventListener('click', () => {
  chrome.storage.local.get(['students', 'currentIndex', 'logs'], (res) => {
    if (!res.students || res.students.length === 0) {
      alert("Chưa có danh sách sinh viên nào được tải!");
      return;
    }
    
    const confirmReset = confirm("Bạn có chắc chắn muốn ĐẶT LẠI tiến trình về sinh viên đầu tiên (dòng 3) không?\n(Mọi tiến trình điền form trước đó của danh sách này sẽ bắt đầu lại từ đầu)");
    if (confirmReset) {
      let logs = res.logs || [];
      logs.push({ time: getLogTime(), msg: `🔄 Đã đặt lại tiến độ về đầu (dòng 3).` });
      
      chrome.storage.local.set({
        currentIndex: 0,
        completedCount: 0,
        logs: logs
      }, () => {
        updateProgress(0, undefined, res.students.length, 0);
        updateNextStudentUI(res.students, 0);
        renderLogs(logs);
        alert("Đã đặt lại tiến trình thành công!");
      });
    }
  });
});
