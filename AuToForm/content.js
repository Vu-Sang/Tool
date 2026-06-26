console.log("🚀🚀🚀 EXTENSION AUTO-FILLER ĐÃ KHỞI ĐỘNG (PHIÊN BẢN MỚI V8) 🚀🚀🚀");

// Hàm lưu Log vào Storage để hiển thị lên UI Popup
let currentLogs = [];
function addLog(msg) {
  console.log(msg); // Vẫn in ra F12

  const d = new Date();
  const timeStr = `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;

  currentLogs.push({ time: timeStr, msg: msg });
}

async function flushLogs() {
  if (currentLogs.length === 0) return;
  const logsToSave = [...currentLogs];
  currentLogs = []; // Reset bộ đệm ngay lập tức

  const res = await chrome.storage.local.get(['logs']);
  let logs = res.logs || [];
  logs = logs.concat(logsToSave);
  // Chỉ giữ lại 100 log mới nhất để không bị tràn RAM
  if (logs.length > 100) logs = logs.slice(logs.length - 100);

  await chrome.storage.local.set({ logs: logs });
}

// Hàm trigger event trên input của Google Form để lưu giá trị
function setInputValue(input, value) {
  input.focus();
  const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value');
  if (descriptor && descriptor.set) {
    descriptor.set.call(input, value);
  } else {
    input.value = value;
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  input.blur();
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Kiểm tra xem input có thuộc về lựa chọn "Khác" (Mục khác) hay không
function isOtherOptionInput(input, questionItem) {
  let parent = input.parentElement;
  while (parent && parent !== questionItem) {
    const role = parent.getAttribute('role');
    if (role === 'radio' || role === 'checkbox') {
      return true;
    }
    if (parent.querySelector('div[role="radio"], div[role="checkbox"]')) {
      return true;
    }
    parent = parent.parentElement;
  }
  
  const name = input.name || '';
  if (name.includes('other_option')) return true;

  return false;
}

// Kiểm tra xem câu hỏi đã có đáp án được chọn/điền hay chưa
function checkIsAlreadyFilled(item) {
  // 1. Kiểm tra text inputs (loại trừ các ô Mục khác)
  const textInputs = Array.from(item.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), textarea'))
    .filter(input => !isOtherOptionInput(input, item));
  if (textInputs.length > 0) {
    return textInputs.every(input => input.value.trim() !== "");
  }

  // 2. Kiểm tra Dropdown (listbox)
  const listbox = item.querySelector('div[role="listbox"]');
  if (listbox) {
    const selectedText = listbox.innerText.trim();
    return selectedText !== "" && selectedText !== "Chọn" && selectedText !== "Choose";
  }

  // 3. Kiểm tra Radio (hỗ trợ cả Câu hỏi dạng lưới nhiều hàng)
  const radiogroups = Array.from(item.querySelectorAll('div[role="radiogroup"]'));
  if (radiogroups.length > 0) {
    return radiogroups.every(group => {
      const groupRadios = Array.from(group.querySelectorAll('div[role="radio"]'));
      return groupRadios.some(r => r.getAttribute('aria-checked') === 'true');
    });
  }

  const radios = Array.from(item.querySelectorAll('div[role="radio"]'));
  if (radios.length > 0) {
    // Gom nhóm loose radios theo cha để xem có phải dạng lưới không
    const groupsMap = new Map();
    for (const radio of radios) {
      let rowContainer = radio.parentElement;
      while (rowContainer && rowContainer !== item && rowContainer.tagName !== 'TR' && !rowContainer.className.includes('row')) {
        rowContainer = rowContainer.parentElement;
      }
      if (!rowContainer || rowContainer === item) {
        rowContainer = radio.parentElement;
      }
      if (!groupsMap.has(rowContainer)) {
        groupsMap.set(rowContainer, []);
      }
      groupsMap.get(rowContainer).push(radio);
    }

    return Array.from(groupsMap.values()).every(groupRadios => {
      return groupRadios.some(r => r.getAttribute('aria-checked') === 'true');
    });
  }

  // 4. Kiểm tra Checkbox
  const checkboxes = Array.from(item.querySelectorAll('div[role="checkbox"]'));
  if (checkboxes.length > 0) {
    return checkboxes.some(c => c.getAttribute('aria-checked') === 'true');
  }

  return false;
}

async function handleCurrentPage(data) {
  const { students, currentIndex, formUrl } = data;
  const student = students[currentIndex];
  const url = window.location.href;

  if (!url.includes('/viewform') && !url.includes('/formResponse')) {
    return;
  }

  if (!url.includes('/formResponse')) {
    let title = document.title ? document.title.replace(/ - Google (Forms|Biểu mẫu)/gi, '').trim() : "";
    const domTitleEl = document.querySelector('.F9NWFb, .qa708e, div[role="heading"][aria-level="1"]');
    if (domTitleEl && domTitleEl.innerText.trim()) {
      title = domTitleEl.innerText.trim();
    }
    if (title && title !== "Google Forms" && title !== "Google Biểu mẫu" && data.formTitle !== title) {
      chrome.storage.local.set({ formTitle: title });
      data.formTitle = title;
    }
  }

  let visibleItems = Array.from(document.querySelectorAll('div[role="listitem"], .geS5n, div[jsmodel="CP1oW"]')).filter(item => item.offsetParent !== null);

  // LỌC BỎ CÁC PHẦN TỬ LỒNG NHAU (Chỉ giữ lại container cha ngoài cùng)
  visibleItems = visibleItems.filter(item => {
    let parent = item.parentElement;
    while (parent) {
      if (visibleItems.includes(parent)) return false;
      parent = parent.parentElement;
    }
    return true;
  });

  // LỌC BỎ CÁC PHẦN TỬ KHÔNG PHẢI CÂU HỎI CẦN ĐIỀN (tiêu đề, ảnh, mô tả, hoặc không có input/radio/checkbox/listbox)
  visibleItems = visibleItems.filter(item => {
    const hasInput = Array.from(item.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), textarea'))
      .some(input => !isOtherOptionInput(input, item));
    const hasRadio = item.querySelector('div[role="radio"]') !== null;
    const hasCheckbox = item.querySelector('div[role="checkbox"]') !== null;
    const hasListbox = item.querySelector('div[role="listbox"]') !== null;
    return hasInput || hasRadio || hasCheckbox || hasListbox;
  });

  // KIỂM TRA ĐIỀU KIỆN TRANG HOÀN THÀNH (SUCCESS PAGE)
  const bodyText = document.body.innerText.toLowerCase().normalize('NFC');
  const hasSubmitAnotherLink = Array.from(document.querySelectorAll('a')).some(a => {
    const txt = a.innerText.toLowerCase().normalize('NFC');
    return txt.includes('gửi câu trả lời khác') ||
      txt.includes('submit another response') ||
      txt.includes('gửi phản hồi khác') ||
      txt.includes('gởi câu trả lời khác');
  });

  const hasNavButtons = Array.from(document.querySelectorAll('[role="button"]')).filter(b => b.offsetParent !== null).some(btn => {
    const txt = btn.innerText.toLowerCase().normalize('NFC');
    return txt.includes('tiếp') || txt.includes('next') ||
      txt.includes('gửi') || txt.includes('submit') ||
      txt.includes('quay lại') || txt.includes('back');
  });

  // Trang thành công phải thuộc về URL /formResponse, và có các dấu hiệu hoàn tất rõ ràng (hoặc không còn câu hỏi & không có nút chuyển hướng)
  const isSuccessPage = url.includes('/formResponse') && (
    bodyText.includes('câu trả lời của bạn đã được ghi lại') ||
    bodyText.includes('your response has been recorded') ||
    bodyText.includes('đã được ghi nhận') ||
    bodyText.includes('đã ghi nhận') ||
    hasSubmitAnotherLink ||
    (visibleItems.length === 0 && !hasNavButtons)
  );

  if (isSuccessPage) {
    if (window.hasRedirected) return;
    window.hasRedirected = true;

    const currentCompleted = (data.completedCount || 0) + 1;
    const target = data.targetCount || students.length;
    let nextIndex = currentIndex + 1;

    addLog(`✅ Form hoàn tất! (Lần chạy này: ${currentCompleted}/${target}). Tổng tiến độ: ${nextIndex}/${students.length} SV.`);

    await chrome.storage.local.set({
      currentIndex: nextIndex,
      completedCount: currentCompleted
    });
    await flushLogs();

    if (currentCompleted >= target || nextIndex >= students.length) {
      chrome.storage.local.set({ isRunning: false });
      alert(`🎉 Đã hoàn thành mục tiêu điền ${currentCompleted} Forms! Tool đã tự động dừng.`);
    } else {
      let delaySeconds = data.delayTime !== undefined ? data.delayTime : 2;
      addLog(`⏳ Bắt đầu thời gian nghỉ ${delaySeconds} giây...`);
      
      // Tạo giao diện đếm ngược trực quan cho người dùng thấy
      document.body.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;background:#f4f7f6;font-family:sans-serif;">
         <h1 style="color:#4F46E5;font-size:32px;">Đã gửi thành công form thứ ${currentCompleted}</h1>
         <h2 style="color:#333;font-size:24px;">Tool sẽ tiếp tục sau <span id="countdown_timer" style="color:#EF4444;font-size:40px;font-weight:bold;">${delaySeconds}</span> giây...</h2>
         <p style="color:#666;margin-top:20px;">(Vui lòng không đóng tab này)</p>
      </div>`;

      for (let i = delaySeconds; i > 0; i--) {
         const timerEl = document.getElementById('countdown_timer');
         if (timerEl) timerEl.innerText = i;
         await delay(1000);
      }
      
      window.location.href = formUrl || "https://docs.google.com/forms/";
    }
    return;
  }

  // KIỂM TRA THAY ĐỔI TRANG ĐỘNG (SPA) ĐỂ TỰ ĐỘNG RESET CỜ CHUYỂN TRANG VÀ ĐỢI RENDER
  const pageFingerprint = visibleItems.map(item => item.innerText).join('|');
  if (window.lastPageFingerprint !== pageFingerprint) {
    window.lastPageFingerprint = pageFingerprint;
    window.fingerprintStableCount = 0;
    window.isTransitioning = false;
    
    // Bỏ đánh dấu autofilled để tool quét lại toàn bộ, phòng trường hợp Grid vừa load thêm DOM
    visibleItems.forEach(item => {
      delete item.dataset.autofilled;
    });
  } else {
    window.fingerprintStableCount = (window.fingerprintStableCount || 0) + 1;
  }

  if (window.isTransitioning) {
    return;
  }

  // Bắt buộc đợi DOM ổn định ít nhất 1 chu kỳ (3 giây) để xử lý tình trạng form load chậm
  if (window.fingerprintStableCount < 1) {
    addLog(`⏳ Đang chờ form tải đầy đủ câu hỏi...`);
    return;
  }

  if (visibleItems.length === 0) {
    const buttons = Array.from(document.querySelectorAll('[role="button"]')).filter(b => b.offsetParent !== null);
    for (const btn of buttons) {
      const btnText = btn.innerText.toLowerCase().normalize('NFC');
      if (btnText.includes('tiếp') || btnText.includes('next') || btnText.includes('gửi') || btnText.includes('submit')) {
        if (btnText.includes('gửi') || btnText.includes('submit')) {
          addLog(`⏩ Tự động gửi Form...`);
        } else {
          addLog(`⏩ Đang qua trang giới thiệu...`);
        }
        window.isTransitioning = true;
        setTimeout(() => { window.isTransitioning = false; }, 8000); // Tự động reset trạng thái sau 8 giây
        btn.click();
        await flushLogs();
        break;
      }
    }
    return;
  }

  let pageFilledItems = 0;

  for (const item of visibleItems) {
    // 1. Kiểm tra xem đã hoàn thành điền câu này chưa (để tránh điền lại và tính toán đúng số lượng hoàn tất)
    if (item.dataset.autofilled || checkIsAlreadyFilled(item)) {
      item.dataset.autofilled = "true";
      pageFilledItems++;
      continue;
    }

    const text = item.innerText.toLowerCase().normalize('NFC');
    const questionTitle = text.split('\n')[0];
    let filledSomething = false;

    // Xác định xem khối này có phải là Câu hỏi trắc nghiệm/Dropdown hay không
    const radiogroups = Array.from(item.querySelectorAll('div[role="radiogroup"]'));
    const looseRadios = Array.from(item.querySelectorAll('div[role="radio"]'));
    const checkboxes = Array.from(item.querySelectorAll('div[role="checkbox"]'));
    const listbox = item.querySelector('div[role="listbox"]');

    const isChoiceQuestion = radiogroups.length > 0 || looseRadios.length > 0 || checkboxes.length > 0 || listbox !== null;

    // 2. Xử lý Input dạng Text (BỎ QUA nếu nằm trong Câu hỏi trắc nghiệm vì đó là ô "Mục khác")
    let textInputs = Array.from(item.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), textarea'));
    textInputs = textInputs.filter(input => !isOtherOptionInput(input, item));

    if (!isChoiceQuestion && textInputs.length > 0) {
      const input = textInputs[0];
      if (input.value === "" || input.value === "Không có ý kiến") {
        if (questionTitle.includes("email")) {
          setInputValue(input, student.email);
          addLog(`📝 Email: ${student.email}`);
        } else if (questionTitle.includes("họ") || questionTitle.includes("tên")) {
          setInputValue(input, student.fullName);
          addLog(`📝 Họ tên: ${student.fullName}`);
        } else if (questionTitle.includes("mã sinh viên") || questionTitle.includes("msv") || questionTitle.includes("mssv")) {
          setInputValue(input, student.msv);
          addLog(`📝 Mã SV: ${student.msv}`);
        } else if (questionTitle.includes("điện thoại") || questionTitle.includes("sđt")) {
          // Bỏ qua không điền SĐT
          addLog(`📝 Bỏ qua SĐT: ${questionTitle}`);
        } else if (questionTitle.includes("tỉnh") || questionTitle.includes("thành phố")) {
          setInputValue(input, student.province);
          addLog(`📝 Tỉnh thành: ${student.province}`);
        } else if (questionTitle.includes("tuổi") || questionTitle.includes("độ tuổi")) {
          setInputValue(input, String(student.age));
          addLog(`📝 Tuổi: ${student.age}`);
        } else {
          setInputValue(input, "Không có ý kiến");
          addLog(`📝 Khác: ${questionTitle}`);
        }
        filledSomething = true;
        await delay(100);
      }
    }

    // 3. Xử lý Dropdown (listbox)
    if (listbox) {
      const selectedText = listbox.innerText.trim();
      if (selectedText === "Chọn" || selectedText === "Choose" || selectedText === "") {
        listbox.click();
        await delay(600);

        const options = Array.from(document.querySelectorAll('div[role="option"]')).filter(opt => opt.offsetParent !== null);
        let textMatch = [];
        let randomMatch = false;
        if (questionTitle.includes("độ tuổi") || questionTitle.includes("tuổi")) textMatch = ["dưới 20", "under 20", "<20", "< 20", "18", "19", "17"];
        else if (questionTitle.includes("tỉnh") || questionTitle.includes("thành phố")) textMatch = [student.province];
        else if (questionTitle.includes("nghề nghiệp")) textMatch = ["học sinh", "sinh viên"];
        else if (questionTitle.includes("nhbl") || questionTitle.includes("ngân hàng")) {
          textMatch = ["MSB", "NCB", "OCB", "VietBank", "VPBank", "ABBank", "ACB", "Agribank", "HDBank", "SHB", "VietBank", "BIDV", "VIB", "SacomBank"];
          randomMatch = true;
        } else if (questionTitle.includes("fintech")) {
          textMatch = ["Momo", "VNPay", "Timo", "ZaloPay", "ShopeePay"];
          randomMatch = true;
        }

        if (textMatch.length > 0) {
          clickMatchingOption(options, textMatch, randomMatch, questionTitle);
        } else {
          const validOptions = options.filter(o => o.getAttribute('data-value') !== "");
          if (validOptions.length > 0) {
            validOptions[Math.floor(Math.random() * validOptions.length)].click();
            addLog(`🔘 Chọn random cho: ${questionTitle}`);
          }
        }
        filledSomething = true;
        await delay(500);
      }
    }

    // 4. Xử lý Radio
    let radiosToProcess = [];
    if (radiogroups.length > 0) {
      for (const group of radiogroups) {
        radiosToProcess.push({
          groupRadios: Array.from(group.querySelectorAll('div[role="radio"]')),
          label: group.getAttribute('aria-label') || questionTitle
        });
      }
    } else if (looseRadios.length > 0) {
      // Gom nhóm loose radios theo cha để xử lý dạng lưới
      const groupsMap = new Map();
      for (const radio of looseRadios) {
        let rowContainer = radio.parentElement;
        while (rowContainer && rowContainer !== item && rowContainer.tagName !== 'TR' && !rowContainer.className.includes('row')) {
          rowContainer = rowContainer.parentElement;
        }
        if (!rowContainer || rowContainer === item) {
          rowContainer = radio.parentElement;
        }
        if (!groupsMap.has(rowContainer)) {
          groupsMap.set(rowContainer, []);
        }
        groupsMap.get(rowContainer).push(radio);
      }

      for (const [container, list] of groupsMap.entries()) {
        radiosToProcess.push({
          groupRadios: list,
          label: container.getAttribute('aria-label') || questionTitle
        });
      }
    }

    for (const processItem of radiosToProcess) {
      const { groupRadios, label } = processItem;
      if (groupRadios.length === 0) continue;

      const hasSelected = groupRadios.some(r => r.getAttribute('aria-checked') === 'true');
      if (hasSelected) continue;

      const checkLabel = label.toLowerCase().normalize('NFC');
      const checkMain = questionTitle.toLowerCase().normalize('NFC');
      if (checkLabel.includes("độ tuổi") || checkLabel.includes("tuổi") || checkMain.includes("độ tuổi") || checkMain.includes("tuổi")) {
        clickMatchingOption(groupRadios, ["dưới 20", "under 20", "<20", "< 20", "18", "19", "17"], false, label);
      } else if (checkLabel.includes("nghề nghiệp") || checkMain.includes("nghề nghiệp")) {
        clickMatchingOption(groupRadios, ["học sinh", "sinh viên"], false, label);
      } else if (checkLabel.includes("giới tính") || checkMain.includes("giới tính")) {
        clickMatchingOption(groupRadios, ["nam", "nữ"], true, label);
      } else if (checkLabel.includes("tỉnh") || checkLabel.includes("thành phố") || checkMain.includes("tỉnh") || checkMain.includes("thành phố")) {
        clickMatchingOption(groupRadios, [student.province], false, label);
      } else if (checkLabel.includes("nhbl") || checkMain.includes("nhbl") || checkLabel.includes("ngân hàng") || checkMain.includes("ngân hàng")) {
        clickMatchingOption(groupRadios, ["MSB", "NCB", "OCB", "VietBank", "VPBank"], true, label);
      } else if (checkLabel.includes("fintech") || checkMain.includes("fintech")) {
        clickMatchingOption(groupRadios, ["Momo", "VNPay", "Timo", "ZaloPay", "ShopeePay"], true, label);
      } else if (
        checkLabel.includes("hài lòng") || checkLabel.includes("ý kiến") || checkLabel.includes("đánh giá") || checkLabel.includes("thái độ") || checkLabel.includes("chất lượng") ||
        checkMain.includes("hài lòng") || checkMain.includes("ý kiến") || checkMain.includes("đánh giá") || checkMain.includes("thái độ") || checkMain.includes("chất lượng") ||
        isSatisfactionScale(groupRadios)
      ) {
        clickSatisfactionOption(groupRadios, label);
      } else {
        clickRandomOption(groupRadios, false, label);
      }
      filledSomething = true;
      await delay(400); // Tăng độ trễ điền để an toàn hơn
    }

    // 5. Xử lý Checkbox
    if (checkboxes.length > 0 && radiogroups.length === 0) {
      const hasSelected = checkboxes.some(r => r.getAttribute('aria-checked') === 'true');
      if (!hasSelected) {
        const checkMain = questionTitle.toLowerCase().normalize('NFC');
        const isSatisfaction = checkMain.includes("hài lòng") || checkMain.includes("ý kiến") || checkMain.includes("đánh giá") || checkMain.includes("thái độ") || checkMain.includes("chất lượng") || isSatisfactionScale(checkboxes);

        if (checkMain.includes("nhbl") || checkMain.includes("ngân hàng")) {
          clickMatchingOption(checkboxes, ["MSB", "NCB", "OCB", "VietBank", "VPBank"], true, questionTitle);
        } else if (checkMain.includes("fintech")) {
          clickMatchingOption(checkboxes, ["Momo", "VNPay", "Timo", "ZaloPay", "ShopeePay"], true, questionTitle);
        } else if (isSatisfaction) {
          clickSatisfactionOption(checkboxes, questionTitle);
        } else {
          clickRandomOption(checkboxes, true, questionTitle);
        }
        filledSomething = true;
        await delay(400); // Tăng độ trễ điền
      }
    }

    if (filledSomething || checkIsAlreadyFilled(item)) {
      item.dataset.autofilled = "true";
      pageFilledItems++;
    }
  }

  // Tự động ấn Tiếp / Gửi nếu tất cả các câu hỏi trên trang đã được điền
  if (pageFilledItems === visibleItems.length && visibleItems.length > 0) {
    const buttons = Array.from(document.querySelectorAll('[role="button"]')).filter(b => b.offsetParent !== null);
    for (const btn of buttons) {
      const btnText = btn.innerText.toLowerCase().normalize('NFC');
      if (btnText.includes('tiếp') || btnText.includes('next') || btnText.includes('gửi') || btnText.includes('submit')) {
        if (btnText.includes('gửi') || btnText.includes('submit')) {
          addLog(`⏩ Tự động gửi Form...`);
        } else {
          addLog(`⏩ Tự động chuyển trang...`);
        }
        window.isTransitioning = true;
        setTimeout(() => { window.isTransitioning = false; }, 8000); // Tự động reset trạng thái sau 8 giây
        await delay(1500); // Đợi 1.5s cho an toàn trước khi chuyển trang
        btn.click();
        break;
      }
    }
  }

  await flushLogs();
}

function clickMatchingOption(options, matchTexts, randomMatch = false, logLabel = "") {
  // Loại bỏ phương án "Khác" ngay từ đầu
  options = options.filter(opt => !isOtherOption(opt));
  if (options.length === 0) return;

  const matchedOptions = options.filter(opt => {
    const optRawText = (opt.getAttribute('aria-label') || opt.getAttribute('data-value') || opt.innerText || "").toLowerCase().normalize('NFC');
    return matchTexts.some(match => optRawText.includes(match.toLowerCase().normalize('NFC')));
  });

  if (matchedOptions.length > 0) {
    let target = matchedOptions[0];
    if (randomMatch) {
      target = matchedOptions[Math.floor(Math.random() * matchedOptions.length)];
    }
    target.click();
    const finalName = target.getAttribute('aria-label') || target.getAttribute('data-value') || target.innerText;
    addLog(`🔘 ${finalName.trim()}`);
  } else {
    clickRandomOption(options, false, logLabel);
  }
}

function isSatisfactionScale(options) {
  if (!options || options.length === 0) return false;
  return options.some(opt => {
    const rawText = (opt.getAttribute('aria-label') || opt.getAttribute('data-value') || opt.innerText || "").toLowerCase().normalize('NFC');
    const cleanText = rawText.replace(/\s+/g, '');
    const optionPart = rawText.split(',')[0].trim();
    return optionPart.includes("hài lòng") ||
      optionPart.includes("không hài lòng") ||
      optionPart.includes("bình thường") ||
      optionPart.includes("đồng ý") ||
      optionPart.includes("không đồng ý") ||
      optionPart.includes("rất tốt") ||
      optionPart.includes("rất tệ") ||
      optionPart.includes("tốt") ||
      optionPart.includes("tệ") ||
      cleanText.includes("(1)") ||
      cleanText.includes("(2)") ||
      cleanText.includes("(3)") ||
      cleanText.includes("(4)") ||
      cleanText.includes("(5)");
  });
}

function isNegativeOption(opt) {
  const rawText = (opt.getAttribute('aria-label') || opt.getAttribute('data-value') || opt.innerText || "").toLowerCase().normalize('NFC');
  const cleanText = rawText.replace(/\s+/g, '');
  const optionPart = rawText.split(',')[0].trim();

  return optionPart.includes("không hài lòng") ||
    optionPart.includes("không đồng ý") ||
    optionPart.includes("không tốt") ||
    optionPart.includes("rất tệ") ||
    optionPart.includes("kém") ||
    optionPart.includes("yếu") ||
    optionPart.includes("tệ") ||
    cleanText.includes("(1)") ||
    cleanText.includes("(2)") ||
    /\b1\b/.test(optionPart) ||
    /\b2\b/.test(optionPart);
}

function filterGoodSatisfactionOptions(options) {
  return options.filter(opt => {
    if (isNegativeOption(opt)) return false;

    const rawText = (opt.getAttribute('aria-label') || opt.getAttribute('data-value') || opt.innerText || "").toLowerCase().normalize('NFC');
    const optionPart = rawText.split(',')[0].trim();

    // 2. Nhận diện các lựa chọn tích cực hoặc trung tính (Mức 3, 4, 5)
    if (optionPart.includes("3") || optionPart.includes("4") || optionPart.includes("5") ||
      optionPart.includes("bình thường") ||
      optionPart.includes("hài lòng") ||
      optionPart.includes("đồng ý") ||
      optionPart.includes("tốt") ||
      optionPart.includes("khá") ||
      optionPart.includes("hoàn toàn") ||
      optionPart.includes("rất")) {
      // Loại trừ phủ định khác (ví dụ "không ..." chung chung, ngoại trừ các cụm từ khẳng định mạnh như "hoàn toàn hài lòng" đã xử lý ở trên)
      if (optionPart.includes("không") && !optionPart.includes("hoàn toàn hài lòng") && !optionPart.includes("hoàn toàn đồng ý")) {
        return false;
      }
      return true;
    }

    // Nếu chỉ gồm số từ 3 đến 5
    if (/^[345]$/.test(optionPart) || /\b[345]\b/.test(optionPart)) {
      return true;
    }

    return false;
  });
}

function clickSatisfactionOption(options, logLabel = "") {
  // Loại bỏ phương án "Khác" ngay từ đầu
  options = options.filter(opt => !isOtherOption(opt));
  if (options.length === 0) return;

  let targetOptions = filterGoodSatisfactionOptions(options);

  // Lọc lấy danh sách an toàn tuyệt đối (không chứa 1, 2)
  let safeOptions = options.filter(opt => !isNegativeOption(opt));
  if (safeOptions.length === 0) safeOptions = options;

  // Nếu không tìm thấy tùy chọn thỏa mãn, lấy 3 tùy chọn cuối cùng (giả định thang đo từ 1-5)
  if (targetOptions.length === 0 && safeOptions.length >= 3) {
    targetOptions = safeOptions.slice(safeOptions.length - 3); // Lấy 3 lựa chọn cuối của safeOptions
  }

  if (targetOptions.length === 0) {
    targetOptions = safeOptions; // Không bao giờ dùng lại "options" nguyên gốc có chứa mức 1, 2
  }

  // Chọn ngẫu nhiên 1 trong các tùy chọn hài lòng đã lọc
  const target = targetOptions[Math.floor(Math.random() * targetOptions.length)];
  target.click();
  const finalName = target.getAttribute('aria-label') || target.getAttribute('data-value') || target.innerText;
  addLog(`🔘 ${finalName.trim()}`);
}

function isOtherOption(opt) {
  if (!opt) return false;

  const dataValue = opt.getAttribute('data-value') || "";
  if (dataValue === '__other_option__') return true;

  if (opt.parentElement) {
    const textInput = opt.parentElement.querySelector('input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"])');
    if (textInput) {
      return true;
    }
  }

  const innerText = (opt.innerText || "").trim().toLowerCase().normalize('NFC');
  if (innerText === 'khác' || innerText === 'khac' || innerText === 'other' || innerText === 'another' || innerText === 'mục khác' || innerText === 'khác:') {
    return true;
  }
  
  const dvLower = dataValue.trim().toLowerCase().normalize('NFC');
  if (dvLower === 'khác' || dvLower === 'khac' || dvLower === 'other' || dvLower === 'another' || dvLower === 'mục khác' || dvLower === 'khác:') {
    return true;
  }

  return false;
}

function clickRandomOption(options, multiple = false, logLabel = "") {
  if (options.length === 0) return;

  let safeOptions = options.filter(opt => !isOtherOption(opt));
  if (safeOptions.length === 0) safeOptions = options;

  // Nếu phát hiện danh sách tùy chọn là thang đo hài lòng → chuyển sang clickSatisfactionOption
  // để đảm bảo KHÔNG BAO GIỜ chọn mức 1 hoặc 2
  if (isSatisfactionScale(safeOptions)) {
    clickSatisfactionOption(safeOptions, logLabel);
    return;
  }

  // Bổ sung lọc negative ở clickRandomOption luôn cho chắc cốp!
  let nonNegativeOptions = safeOptions.filter(opt => !isNegativeOption(opt));
  if (nonNegativeOptions.length === 0) nonNegativeOptions = safeOptions;

  const numToSelect = multiple ? Math.floor(Math.random() * 2) + 1 : 1;
  for (let i = 0; i < numToSelect; i++) {
    const index = Math.floor(Math.random() * nonNegativeOptions.length);
    nonNegativeOptions[index].click();
    const finalName = nonNegativeOptions[index].getAttribute('aria-label') || nonNegativeOptions[index].getAttribute('data-value') || nonNegativeOptions[index].innerText;
    addLog(`🔘 Tick: ${finalName.trim()}`);
  }
}

let isProcessing = false;

setInterval(async () => {
  if (isProcessing) return;

  try {
    const data = await chrome.storage.local.get(['students', 'currentIndex', 'formUrl', 'isRunning', 'targetCount', 'completedCount', 'delayTime', 'formTitle']);

    if (!data.isRunning || !data.students || data.currentIndex >= data.students.length) {
      return;
    }

    isProcessing = true;
    await handleCurrentPage(data);
  } catch (err) {
    console.error("Lỗi: ", err);
  } finally {
    isProcessing = false;
  }
}, 3000);
