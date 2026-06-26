// content_post.js

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'postToGroup') {
    const { title, text, images, groupName, groupUrl } = message;
    autoPostToGroup(title || '', text, images || [], groupName, groupUrl);
  }
});

async function autoPostToGroup(title, text, images, groupName, groupUrl) {
  uiLog(`Đang xử lý đăng bài lên nhóm: ${groupName}`, 'system');

  // Vô hiệu hoá cảnh báo rời trang của Facebook
  try {
    await executeInMainWorld('disableBeforeUnload', []);
  } catch (e) { }

  try {
    // ── BƯỚC 1: Mở hộp thoại "Tạo bài viết" ──────────────────────────────────
    let postTrigger = findPostTrigger();

    if (!postTrigger) {
      window.scrollTo(0, 300);
      await sleep(2000);
      postTrigger = findPostTrigger();
    }

    if (!postTrigger) {
      throw new Error("Không tìm thấy ô kích hoạt viết bài của nhóm này.");
    }

    uiLog("Tìm thấy ô viết bài, đang mở hộp thoại...", 'system');
    postTrigger.click();
    await sleep(3500); // Chờ dialog render xong

    // ── BƯỚC 2: Xác định ô Tiêu đề và ô Nội dung ─────────────────────────────
    // Facebook dialog "Tạo bài viết" có 2 contenteditable:
    //   [0] = ô Tiêu đề (font lớn, bold, placeholder "Tiêu đề")
    //   [1] = ô Nội dung (font nhỏ, placeholder "Nội dung có xuống dòng" / "Bạn viết gì đi...")
    const dialog = document.querySelector('div[role="dialog"]');
    if (!dialog) {
      throw new Error("Không tìm thấy hộp thoại 'Tạo bài viết'.");
    }

    const allEditors = getVisibleEditorsInDialog(dialog);
    uiLog(`Tìm thấy ${allEditors.length} ô nhập liệu trong hộp thoại.`, 'system');

    if (allEditors.length === 0) {
      throw new Error("Không tìm thấy ô nhập nội dung bài viết trong hộp thoại.");
    }

    let titleEditor = null;
    let bodyEditor = null;
    let isStandardTitleInput = false;

    if (allEditors.length >= 2) {
      titleEditor = allEditors[0]; // Ô Tiêu đề
      bodyEditor = allEditors[1]; // Ô Nội dung
      uiLog("Phát hiện cả ô Tiêu đề và ô Nội dung dạng contenteditable.", 'system');
    } else {
      bodyEditor = allEditors[0];
      
      // Thử tìm xem có ô Tiêu đề dạng <input> thông thường không
      const isVisible = (el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0 && !el.closest('[aria-hidden="true"]');
      const possibleInputs = dialog.querySelectorAll('input[type="text"], input:not([type])');
      for (let inp of possibleInputs) {
        if (!isVisible(inp)) continue;
        const placeholder = (inp.getAttribute('placeholder') || '').toLowerCase();
        const ariaLabel = (inp.getAttribute('aria-label') || '').toLowerCase();
        if (placeholder.includes('tiêu đề') || placeholder.includes('title') || 
            ariaLabel.includes('tiêu đề') || ariaLabel.includes('title')) {
          titleEditor = inp;
          isStandardTitleInput = true;
          uiLog("Tìm thấy ô nhập Tiêu đề dạng <input> thông thường.", 'system');
          break;
        }
      }

      if (!titleEditor) {
        uiLog("Chỉ có 1 ô nhập liệu — dùng làm ô Nội dung.", 'system');
      }
    }

    // ── BƯỚC 3: Điền Tiêu đề ─────────────────────────────────────────────────
    if (titleEditor && title) {
      uiLog("Đang điền Tiêu đề (in đậm)...", 'system');
      if (isStandardTitleInput) {
        await fillStandardInput(title);
      } else {
        const titleHtml = `<strong>${title}</strong>`;
        await fillLexicalEditor(titleEditor, title, titleHtml);
      }
      await sleep(800);
    }

    // ── BƯỚC 4: Điền Nội dung ────────────────────────────────────────────────
    if (title && !titleEditor) {
      // Gộp tiêu đề in đậm vào đầu nội dung
      uiLog("Đang điền Tiêu đề (in đậm) và Nội dung bài viết...", 'system');
      const combinedText = `${title}\n\n${text}`;
      const combinedHtml = `<strong>${title}</strong><br><br>${text.split('\n').join('<br>')}`;
      await fillLexicalEditor(bodyEditor, combinedText, combinedHtml);
    } else {
      uiLog("Đang điền Nội dung bài viết...", 'system');
      await fillLexicalEditor(bodyEditor, text);
    }
    await sleep(1500);

    // ── BƯỚC 5: Upload ảnh ───────────────────────────────────────────────────
    if (images && images.length > 0) {
      uiLog(`Phát hiện ${images.length} ảnh. Đang tải lên...`, 'system');
      await uploadImages(images, dialog, bodyEditor);
    }

    // Bỏ qua kiểm tra aria-disabled vì ta sẽ ép click qua Main World
    uiLog("Đang bấm nút Đăng bài...", 'system');
    await executeInMainWorld('clickPostButton', []);

    await sleep(6000);

    // Kiểm tra kết quả
    const remainingDialog = document.querySelector('div[role="dialog"]');
    if (remainingDialog && remainingDialog.textContent.includes('Bài viết của bạn')) {
      uiLog("Bài viết đã gửi và đang chờ Quản trị viên duyệt.", 'success');
    }

    uiLog("Hoàn tất tiến trình đăng bài.", 'success');
    chrome.runtime.sendMessage({ action: 'postCompleted', groupName, groupUrl });

  } catch (error) {
    uiLog(`Lỗi: ${error.message}`, 'error');
    try {
      const ed = document.querySelector('[contenteditable], [role="textbox"], textarea');
      if (ed) ed.innerHTML = '';
    } catch (e) { }
    chrome.runtime.sendMessage({ action: 'postFailed', groupName, groupUrl, reason: error.message });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Điền nội dung vào Lexical Editor của Facebook
// Chiến lược: dùng execCommand('insertText') — đây là cách duy nhất
// Lexical lắng nghe để cập nhật internal state và mở khoá nút Đăng.
// ─────────────────────────────────────────────────────────────────────────────
async function fillLexicalEditor(editor, content, htmlContent = null) {
  if (!editor || !content) return;

  // 1. Focus vào editor
  editor.click();
  editor.focus();
  await sleep(300);

  // 2. Đặt selection vào trong phần tử p (nếu có)
  let pTag = editor.querySelector('p') || editor;
  const selection = window.getSelection();
  if (selection) {
    try {
      const range = document.createRange();
      range.selectNodeContents(pTag);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    } catch (selErr) {
      console.warn("[FBAutoGroup] Selection range setting failed:", selErr);
    }
  }
  await sleep(200);

  // 3. Xoá nội dung cũ (nếu có)
  document.execCommand('selectAll', false, null);
  document.execCommand('delete', false, null);
  await sleep(150);

  // Tính index của editor để main world paste đúng chỗ
  const dialog = document.querySelector('div[role="dialog"]');
  const allEditors = dialog ? getVisibleEditorsInDialog(dialog) : [];
  let editorIndex = allEditors.indexOf(editor);
  if (editorIndex === -1) editorIndex = 0;

  // Thực thi Paste & chèn nội dung qua Main World để tránh bị Chrome chặn DataTransfer
  const finalHtmlContent = htmlContent || content.split('\n').join('<br>');

  await executeInMainWorld('pasteLexical', [editorIndex, content, finalHtmlContent]);
  await sleep(1000);
}

async function fillStandardInput(content) {
  if (!content) return;
  uiLog("Đang điền tiêu đề dạng input thông thường...", 'system');
  await executeInMainWorld('fillStandardInput', [content]);
  await sleep(500);
}

// Gọi background script để thực thi mã trong Main World
function executeInMainWorld(funcName, args = []) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({
      action: 'executeMainWorld',
      funcName: funcName,
      args: args
    }, (response) => {
      const err = chrome.runtime.lastError;
      if (err) {
        console.warn(`[FBAutoGroup] executeInMainWorld warning: ${err.message}`);
        resolve(null);
      } else {
        resolve(response);
      }
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Upload ảnh
// ─────────────────────────────────────────────────────────────────────────────
async function uploadImages(images, dialog, bodyEditor) {
  if (!images || images.length === 0) return;

  // Tính index của bodyEditor để dùng cho drag & drop nếu cần
  const allEditors = dialog ? getVisibleEditorsInDialog(dialog) : [];
  let editorIndex = allEditors.indexOf(bodyEditor);
  if (editorIndex === -1) editorIndex = 1; // default to 1 (body editor)

  uiLog("Đang tải ảnh qua Main World...", 'system');
  const success = await executeInMainWorld('uploadImagesMainWorld', [images, editorIndex]);
  if (success) {
    uiLog("Tải ảnh hoàn tất.", 'success');
  } else {
    uiLog("Tải ảnh có thể đã thất bại hoặc không tìm thấy ô nhập file.", 'warning');
  }
  await sleep(5000);
}

// Tìm nút thêm ảnh trong toolbar của dialog
function findImageButton(dialog) {
  if (!dialog) return null;
  const isVisible = (el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;

  // Tìm theo aria-label
  const imgLabels = ['ảnh/video', 'photo/video', 'thêm ảnh', 'add photo', 'photo'];
  const btns = dialog.querySelectorAll('div[role="button"], button');
  for (let btn of btns) {
    if (!isVisible(btn)) continue;
    const label = (btn.getAttribute('aria-label') || '').toLowerCase();
    if (imgLabels.some(l => label.includes(l))) return btn;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Tìm nút Đăng trong một vùng tìm kiếm (dialog hoặc document)
// ─────────────────────────────────────────────────────────────────────────────
function findPostButton(searchArea) {
  const keywords = ['đăng', 'post', 'publish'];
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !el.closest('[aria-hidden="true"]');
  };

  const buttons = searchArea.querySelectorAll('div[role="button"], button');

  // 1. Khớp chính xác aria-label
  for (let btn of buttons) {
    if (!isVisible(btn)) continue;
    const label = (btn.getAttribute('aria-label') || '').toLowerCase().trim();
    if (keywords.includes(label)) return btn;
  }

  // 2. Khớp chính xác text
  for (let btn of buttons) {
    if (!isVisible(btn)) continue;
    const text = btn.textContent.trim().toLowerCase();
    if (keywords.includes(text)) return btn;
  }

  // 3. Khớp text trong span con
  const spans = searchArea.querySelectorAll('span');
  for (let span of spans) {
    if (!isVisible(span)) continue;
    const text = span.textContent.trim().toLowerCase();
    if (keywords.includes(text)) {
      const parentBtn = span.closest('div[role="button"]') || span.closest('button');
      if (parentBtn && isVisible(parentBtn)) return parentBtn;
    }
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Lấy tất cả contenteditable hiển thị trong dialog
// ─────────────────────────────────────────────────────────────────────────────
function getVisibleEditorsInDialog(dialog) {
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !el.closest('[aria-hidden="true"]');
  };

  const all = dialog.querySelectorAll('[contenteditable], [role="textbox"], textarea');
  const editors = Array.from(all).filter(isVisible);
  return editors.filter(el => !editors.some(other => other !== el && el.contains(other)));
}

// ─────────────────────────────────────────────────────────────────────────────
// Tìm nút kích hoạt mở dialog "Tạo bài viết"
// ─────────────────────────────────────────────────────────────────────────────
function findPostTrigger() {
  const keywords = [
    'viết gì đi', 'write something', 'tạo bài viết', 'create a public post',
    'tạo một bài viết', 'bạn nghĩ gì', "what's on your mind", 'viết gì đó',
    'bạn viết gì đi', 'viết nội dung gì đó', 'đăng bài', 'post something'
  ];

  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !el.closest('[aria-hidden="true"]');
  };

  // Tìm trong các span và div[role=button]
  const candidates = document.querySelectorAll('div[role="button"], div[role="button"] span, span');
  for (let el of candidates) {
    if (!isVisible(el)) continue;
    const text = el.textContent.trim().toLowerCase();
    if (keywords.some(kw => text.includes(kw)) && text.length < 120) {
      return el.closest('div[role="button"]') || el;
    }
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function base64ToFile(dataurl, filename) {
  const arr = dataurl.split(',');
  let mime = arr[0].match(/:(.*?);/)[1];
  if (!mime || !mime.startsWith('image/')) mime = 'image/jpeg';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) u8arr[n] = bstr.charCodeAt(n);
  return new File([u8arr], filename, { type: mime });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function uiLog(text, type = 'system') {
  console.log(`[FBAutoGroup] ${text}`);
  try {
    chrome.runtime.sendMessage({ action: 'contentLog', text, logType: type });
  } catch (e) { }
}
