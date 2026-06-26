// State Variables
let postingQueue = [];
let postingActive = false;
let currentPostTemplate = '';
let currentPostDelay = 30;
let currentPostImages = []; // Stores Base64 of images to post


let joiningQueue = [];
let joiningActive = false;
let currentJoinLimit = 10;
let currentJoinDelay = 20;

let currentPostTitle = '';
let automationTabId = null;
let postingTimerId = null;

// Send logs back to popup and save to storage
function sendLog(text, logType = 'system') {
  console.log(`[${logType}] ${text}`);
  
  const now = new Date();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  const logItem = { time: timeStr, text, type: logType };

  chrome.storage.local.get(['appLogs'], (result) => {
    let logs = result.appLogs || [];
    logs.push(logItem);
    if (logs.length > 200) logs.shift();
    chrome.storage.local.set({ appLogs: logs }, () => {
      chrome.runtime.sendMessage({ action: 'logMessage', log: logItem }).catch(() => {
        // Popup might be closed, which is fine
      });
    });
  });
}

// Update groups in local storage and popup
function updateGroupsList(newGroups) {
  chrome.storage.local.get(['facebookGroups'], (result) => {
    let existingGroups = result.facebookGroups || [];
    
    // Merge new groups into existing groups by URL
    newGroups.forEach(newG => {
      const existsIndex = existingGroups.findIndex(g => g.url.toLowerCase() === newG.url.toLowerCase());
      if (existsIndex > -1) {
        // Update name or status if changed
        existingGroups[existsIndex].name = newG.name || existingGroups[existsIndex].name;
        if (newG.status) {
          existingGroups[existsIndex].status = newG.status;
        }
      } else {
        if (newG.checked === undefined) {
          newG.checked = true;
        }
        existingGroups.push(newG);
      }
    });

    chrome.storage.local.set({ facebookGroups: existingGroups }, () => {
      chrome.runtime.sendMessage({ action: 'updateGroupsList', groups: existingGroups }).catch(() => {});
    });
  });
}

// Listener for runtime messages
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'startPostingQueue') {
    if (postingActive) {
      sendLog('Tiến trình đăng bài đã đang chạy!', 'warning');
      return;
    }
    postingQueue = request.targetGroups;
    currentPostTitle = request.postTitle || '';
    currentPostTemplate = request.postText || request.postTemplate || '';
    currentPostDelay = request.postDelay;
    currentPostImages = request.postImages || [];
    postingActive = true;
    chrome.storage.local.set({ postingActive: true, nextPostTime: null }).catch(() => {});
    
    sendLog(`Khởi tạo hàng đợi đăng bài: ${postingQueue.length} nhóm. Đính kèm: ${currentPostImages.length} ảnh.`, 'system');
    processNextPost();
  }


  if (request.action === 'stopPostingQueue') {
    postingActive = false;
    if (postingTimerId) {
      clearInterval(postingTimerId);
      postingTimerId = null;
    }
    chrome.storage.local.set({ postingActive: false, nextPostTime: null }).catch(() => {});
    sendLog('Đã dừng tiến trình đăng bài theo yêu cầu.', 'warning');
    closeAutomationTab();
    chrome.runtime.sendMessage({ action: 'postingQueueFinished' }).catch(() => {});
  }

  if (request.action === 'startJoiningQueue') {
    if (joiningActive) {
      sendLog('Tiến trình tham gia nhóm đã đang chạy!', 'warning');
      return;
    }
    joiningQueue = request.searchKeywords.split(',').map(k => k.trim()).filter(k => k.length > 0);
    currentJoinLimit = request.joinLimit;
    currentJoinDelay = request.joinDelay;
    joiningActive = true;
    chrome.storage.local.set({ joiningActive: true }).catch(() => {});

    sendLog(`Bắt đầu tham gia nhóm với danh sách từ khóa: ${joiningQueue.join(', ')}`, 'system');
    processNextJoin();
  }

  if (request.action === 'stopJoiningQueue') {
    joiningActive = false;
    chrome.storage.local.set({ joiningActive: false }).catch(() => {});
    sendLog('Đã dừng tiến trình tham gia nhóm.', 'warning');
    closeAutomationTab();
    chrome.runtime.sendMessage({ action: 'joiningQueueFinished' }).catch(() => {});
  }

  // Handle message from content scripts
  if (request.action === 'contentLog') {
    sendLog(`[Tiến trình] ${request.text}`, request.logType || 'system');
  }

  if (request.action === 'executeMainWorld') {
    const mainWorldFunctions = {
      disableBeforeUnload: function() {
        return new Promise((resolve) => {
          window.onbeforeunload = null;
          window.addEventListener('beforeunload', (e) => { e.stopImmediatePropagation(); }, true);
          resolve(true);
        });
      },
      pasteLexical: function(editorIndex, content, htmlContent) {
        return new Promise((resolve) => {
          const isVisible = (el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0 && !el.closest('[aria-hidden="true"]');
          const dialog = document.querySelector('div[role="dialog"]');
          if (!dialog) { resolve(false); return; }
          
          const allEd = dialog.querySelectorAll('[contenteditable], [role="textbox"], textarea');
          const editors = Array.from(allEd).filter(isVisible).filter((el, idx, arr) => !arr.some(other => other !== el && el.contains(other)));
          let editor = editors[editorIndex];
          if (!editor) editor = editors[1] || editors[0];
          if (!editor) { resolve(false); return; }

          editor.focus();
          let pTag = editor.querySelector('p') || editor;
          
          const selection = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(pTag);
          range.collapse(false);
          selection.removeAllRanges();
          selection.addRange(range);

          const dt = new DataTransfer();
          dt.setData('text/plain', content);
          dt.setData('text/html', htmlContent);

          const pasteEvent = new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true
          });
          editor.dispatchEvent(pasteEvent);
          
          setTimeout(() => {
            if (editor.textContent.trim() === '') {
               document.execCommand('insertHTML', false, htmlContent);
            }
            editor.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true }));
            editor.dispatchEvent(new Event('change', { bubbles: true }));
            editor.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
            document.execCommand('insertText', false, ' ');
            editor.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));
            setTimeout(() => {
              document.execCommand('delete', false, null);
              resolve(true);
            }, 100);
          }, 500);
        });
      },
      clickPostButton: function() {
        return new Promise((resolve) => {
          const searchArea = document;
          const keywords = ['đăng', 'post', 'publish'];
          const isVisible = (el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0 && !el.closest('[aria-hidden="true"]');
          
          let postBtn = null;
          const buttons = searchArea.querySelectorAll('div[role="button"], button');
          for (let btn of buttons) {
            if (!isVisible(btn)) continue;
            const label = (btn.getAttribute('aria-label') || '').toLowerCase().trim();
            const text = btn.textContent.trim().toLowerCase();
            if (keywords.includes(label) || keywords.includes(text)) { postBtn = btn; break; }
          }
          if (!postBtn) {
            const spans = searchArea.querySelectorAll('span');
            for (let span of spans) {
              if (!isVisible(span)) continue;
              const text = span.textContent.trim().toLowerCase();
              if (keywords.includes(text)) {
                const parentBtn = span.closest('div[role="button"]') || span.closest('button');
                if (parentBtn && isVisible(parentBtn)) { postBtn = parentBtn; break; }
              }
            }
          }
          
          if (postBtn) {
            postBtn.removeAttribute('aria-disabled');
            postBtn.disabled = false;
            ['mouseover', 'mousedown', 'mouseup', 'click'].forEach(ev => {
               postBtn.dispatchEvent(new MouseEvent(ev, { bubbles: true, cancelable: true, view: window, buttons: ev === 'click' || ev === 'mouseup' ? 0 : 1 }));
            });
            resolve(true);
          } else {
            resolve(false);
          }
        });
      },
      uploadImagesMainWorld: function(images, editorIndex) {
        return new Promise(async (resolve) => {
          try {
            const isVisible = (el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0 && !el.closest('[aria-hidden="true"]');
            
            const base64ToFile = (dataurl, filename) => {
              const arr = dataurl.split(',');
              const match = arr[0].match(/:(.*?);/);
              let mime = match ? match[1] : 'image/jpeg';
              if (!mime || !mime.startsWith('image/')) mime = 'image/jpeg';
              const bstr = atob(arr[1]);
              let n = bstr.length;
              const u8arr = new Uint8Array(n);
              while (n--) u8arr[n] = bstr.charCodeAt(n);
              return new File([u8arr], filename, { type: mime });
            };

            const dt = new DataTransfer();
            images.forEach((imgBase64, idx) => {
              try {
                const file = base64ToFile(imgBase64, `nha_cho_thue_${idx}.jpg`);
                dt.items.add(file);
              } catch (e) {
                console.error("[FBAutoGroup] MainWorld error converting image " + idx, e);
              }
            });

            if (dt.files.length === 0) { resolve(false); return; }

            const dialog = document.querySelector('div[role="dialog"]');
            
            // Cách 1: Tìm input[type=file] ẩn
            let fileInput = dialog
              ? dialog.querySelector('input[type="file"][accept*="image"]')
              : document.querySelector('input[type="file"][accept*="image"]');

            if (!fileInput && dialog) {
              fileInput = dialog.querySelector('input[type="file"]');
            }

            if (fileInput) {
              console.log("[FBAutoGroup] MainWorld: Tải ảnh qua input file ẩn...");
              fileInput.files = dt.files;
              fileInput.dispatchEvent(new Event('change', { bubbles: true }));
              resolve(true);
              return;
            }

            // Cách 2: Tìm nút thêm ảnh trong toolbar
            const findImageButton = (dlg) => {
              if (!dlg) return null;
              const imgLabels = ['ảnh/video', 'photo/video', 'thêm ảnh', 'add photo', 'photo'];
              const btns = dlg.querySelectorAll('div[role="button"], button');
              for (let btn of btns) {
                if (!isVisible(btn)) continue;
                const label = (btn.getAttribute('aria-label') || '').toLowerCase();
                if (imgLabels.some(l => label.includes(l))) return btn;
              }
              return null;
            };

            const imgBtn = findImageButton(dialog);
            if (imgBtn) {
              console.log("[FBAutoGroup] MainWorld: Bấm nút thêm ảnh trong toolbar...");
              imgBtn.click();
              // Chờ input file xuất hiện sau click
              for (let i = 0; i < 15; i++) {
                await new Promise(r => setTimeout(r, 200));
                const newFileInput = dialog.querySelector('input[type="file"]');
                if (newFileInput) {
                  newFileInput.files = dt.files;
                  newFileInput.dispatchEvent(new Event('change', { bubbles: true }));
                  resolve(true);
                  return;
                }
              }
            }

            // Cách 3: Drag & Drop vào editor
            const allEd = document.querySelectorAll('[contenteditable], [role="textbox"], textarea');
            const editors = Array.from(allEd).filter(isVisible).filter((el, idx, arr) => !arr.some(other => other !== el && el.contains(other)));
            const editor = editors[editorIndex] || editors[1] || editors[0];
            const dropTarget = dialog || editor || document.body;
            console.log("[FBAutoGroup] MainWorld: Thử kéo thả ảnh...");
            dropTarget.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
            await new Promise(r => setTimeout(r, 200));
            dropTarget.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
            resolve(true);
          } catch (err) {
            console.error("[FBAutoGroup] MainWorld upload error:", err);
            resolve(false);
          }
        });
      },
      fillStandardInput: function(content) {
        return new Promise((resolve) => {
          try {
            const dialog = document.querySelector('div[role="dialog"]');
            if (!dialog) { resolve(false); return; }
            
            const isVisible = (el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0 && !el.closest('[aria-hidden="true"]');
            const possibleInputs = dialog.querySelectorAll('input[type="text"], input:not([type])');
            let titleInput = null;
            for (let inp of possibleInputs) {
              if (!isVisible(inp)) continue;
              const placeholder = (inp.getAttribute('placeholder') || '').toLowerCase();
              const ariaLabel = (inp.getAttribute('aria-label') || '').toLowerCase();
              if (placeholder.includes('tiêu đề') || placeholder.includes('title') || 
                  ariaLabel.includes('tiêu đề') || ariaLabel.includes('title')) {
                titleInput = inp;
                break;
              }
            }
            
            if (!titleInput) { resolve(false); return; }
            
            titleInput.focus();
            
            const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
            nativeInputValueSetter.call(titleInput, content);
            titleInput.dispatchEvent(new Event('input', { bubbles: true }));
            titleInput.dispatchEvent(new Event('change', { bubbles: true }));
            resolve(true);
          } catch (e) {
            console.error("[FBAutoGroup] fillStandardInput error:", e);
            // Fallback
            try {
              const dialog = document.querySelector('div[role="dialog"]');
              const possibleInputs = dialog ? dialog.querySelectorAll('input[type="text"], input:not([type])') : [];
              for (let inp of possibleInputs) {
                const placeholder = (inp.getAttribute('placeholder') || '').toLowerCase();
                if (placeholder.includes('tiêu đề') || placeholder.includes('title')) {
                  inp.value = content;
                  inp.dispatchEvent(new Event('input', { bubbles: true }));
                  inp.dispatchEvent(new Event('change', { bubbles: true }));
                  resolve(true);
                  return;
                }
              }
            } catch (innerErr) {}
            resolve(false);
          }
        });
      }
    };

    chrome.scripting.executeScript({
      target: { tabId: sender.tab.id },
      world: 'MAIN',
      func: mainWorldFunctions[request.funcName],
      args: request.args
    }).then((results) => {
      sendResponse(results && results[0] ? results[0].result : null);
    }).catch(err => {
      console.error(err);
      sendResponse(null);
    });
    return true; // Keep message channel open for async response
  }

  if (request.action === 'groupsScraped') {
    sendLog(`Tìm thấy ${request.groups.length} nhóm từ khóa "${request.keyword}". Đang lưu trữ...`, 'success');
    updateGroupsList(request.groups);
  }

  if (request.action === 'groupJoinedSuccess') {
    sendLog(`Đã gửi yêu cầu tham gia thành công nhóm: "${request.groupName}"`, 'success');
    // Update individual group status
    updateGroupsList([{
      id: Date.now() + Math.random(),
      name: request.groupName,
      url: request.groupUrl,
      area: request.keyword || 'Chưa rõ',
      status: 'pending'
    }]);
  }

  if (request.action === 'postCompleted') {
    sendLog(`Đăng bài THÀNH CÔNG lên nhóm: "${request.groupName}"`, 'success');
    updateGroupPostStatus(request.groupUrl, 'posted');
    
    // Không đóng trình duyệt page đã đăng bài theo yêu cầu của người dùng
    // closeAutomationTab();
    
    if (postingActive && postingQueue.length > 0) {
      const randomDelay = Math.floor(currentPostDelay * 1000 + (Math.random() - 0.5) * 6000); // randomize a bit
      const actualDelay = Math.max(5000, randomDelay);
      sendLog(`Đang chờ ${Math.round(actualDelay / 1000)} giây trước bài đăng tiếp theo để bảo vệ tài khoản...`, 'system');
      startPostDelayTimer(actualDelay);
    } else {
      finishPosting();
    }
  }

  if (request.action === 'postFailed') {
    sendLog(`Đăng bài THẤT BẠI lên nhóm: "${request.groupName}". Lý do: ${request.reason}`, 'error');
    updateGroupPostStatus(request.groupUrl, 'failed');
    
    // Không đóng trình duyệt page đã đăng bài theo yêu cầu của người dùng
    // closeAutomationTab();
    
    if (postingActive && postingQueue.length > 0) {
      sendLog(`Đang chuyển sang nhóm tiếp theo sau 10 giây...`, 'system');
      startPostDelayTimer(10000);
    } else {
      finishPosting();
    }
  }

  return false;
});

// Update group post status in storage
function updateGroupPostStatus(groupUrl, status) {
  chrome.storage.local.get(['facebookGroups'], (result) => {
    let list = result.facebookGroups || [];
    const index = list.findIndex(g => g.url.toLowerCase() === groupUrl.toLowerCase());
    if (index > -1) {
      list[index].status = status;
      chrome.storage.local.set({ facebookGroups: list }, () => {
        chrome.runtime.sendMessage({ action: 'updateGroupsList', groups: list }).catch(() => {});
      });
    }
  });
}

function closeAutomationTab() {
  if (automationTabId !== null) {
    chrome.tabs.remove(automationTabId, () => {
      if (chrome.runtime.lastError) {
        // tab already closed
      }
    });
    automationTabId = null;
  }
}

// Process Posting Loop
function processNextPost() {
  if (!postingActive) return;

  if (postingQueue.length === 0) {
    finishPosting();
    return;
  }

  const currentGroup = postingQueue.shift();
  sendLog(`Đang mở nhóm: "${currentGroup.name}"...`, 'system');

  // Open group URL in background so side panel stays open
  chrome.tabs.create({ url: currentGroup.url, active: true }, (tab) => {
    automationTabId = tab.id;
    chrome.tabs.update(tab.id, { active: true }).catch(() => {});
    chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});

    // Wait until completed load
    chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
      if (tabId === automationTabId && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        
        sendLog('Trang đã tải xong. Đang đợi 5 giây để Facebook kết xuất hoàn toàn...', 'system');
        
        // Let Facebook JS compile and render
        setTimeout(() => {
          if (!postingActive) return;
          
          sendLog('Bắt đầu chèn mã đăng bài tự động...', 'system');

          // Capture values for closure
          const postTitle = currentPostTitle;
          const postText = currentPostTemplate;
          const postImages = currentPostImages;
          const groupName = currentGroup.name;
          const groupUrl = currentGroup.url;

          // Execute the post function directly with parameters (avoids sendMessage race condition)
          chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['content_post.js']
          }, () => {
            if (chrome.runtime.lastError) {
              sendLog(`Lỗi chèn script: ${chrome.runtime.lastError.message}`, 'error');
              closeAutomationTab();
              setTimeout(processNextPost, 5000);
              return;
            }
            
            // Use executeScript with func to pass args directly
            chrome.scripting.executeScript({
              target: { tabId: tab.id },
              func: (title, text, images, gName, gUrl) => {
                // Call the function defined in content_post.js
                if (typeof autoPostToGroup === 'function') {
                  autoPostToGroup(title, text, images || [], gName, gUrl);
                } else {
                  chrome.runtime.sendMessage({
                    action: 'postFailed',
                    groupName: gName,
                    groupUrl: gUrl,
                    reason: 'autoPostToGroup function không tìm thấy trong content_post.js'
                  });
                }
              },
              args: [postTitle, postText, postImages, groupName, groupUrl]
            }, () => {
              if (chrome.runtime.lastError) {
                sendLog(`Lỗi khi gọi hàm đăng bài: ${chrome.runtime.lastError.message}`, 'error');
              } else {
                sendLog('Đã kích hoạt hàm đăng bài tự động thành công.', 'system');
              }
            });
          });
        }, 5000);
      }
    });
  });
}


function finishPosting() {
  postingActive = false;
  if (postingTimerId) {
    clearInterval(postingTimerId);
    postingTimerId = null;
  }
  chrome.storage.local.set({ postingActive: false, nextPostTime: null }).catch(() => {});
  sendLog('Tất cả các bài đăng đã được thực hiện xong!', 'success');
  closeAutomationTab();
  chrome.runtime.sendMessage({ action: 'postingQueueFinished' }).catch(() => {});
}

function startPostDelayTimer(ms) {
  if (postingTimerId) clearInterval(postingTimerId);
  
  let remainingSeconds = Math.round(ms / 1000);
  const nextPostTime = Date.now() + ms;
  
  chrome.storage.local.set({ nextPostTime: nextPostTime }).catch(() => {});
  chrome.runtime.sendMessage({ action: 'postingCountdown', seconds: remainingSeconds }).catch(() => {});
  
  postingTimerId = setInterval(() => {
    remainingSeconds--;
    if (remainingSeconds <= 0) {
      clearInterval(postingTimerId);
      postingTimerId = null;
      chrome.storage.local.set({ nextPostTime: null }).catch(() => {});
      chrome.runtime.sendMessage({ action: 'postingCountdown', seconds: 0 }).catch(() => {});
      processNextPost();
    } else {
      chrome.runtime.sendMessage({ action: 'postingCountdown', seconds: remainingSeconds }).catch(() => {});
    }
  }, 1000);
}

// Process Joining Loop
function processNextJoin() {
  if (!joiningActive) return;

  if (joiningQueue.length === 0) {
    finishJoining();
    return;
  }

  const currentKeyword = joiningQueue.shift();
  const searchUrl = `https://www.facebook.com/search/groups/?q=${encodeURIComponent(currentKeyword)}`;
  
  sendLog(`Đang mở kết quả tìm kiếm cho từ khóa: "${currentKeyword}"...`, 'system');

  chrome.tabs.create({ url: searchUrl, active: true }, (tab) => {
    automationTabId = tab.id;
    chrome.tabs.update(tab.id, { active: true }).catch(() => {});
    chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});

    chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
      if (tabId === automationTabId && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);

        sendLog('Đã tải trang tìm kiếm nhóm. Chờ 5 giây...', 'system');

        const kw = currentKeyword;
        const jLimit = currentJoinLimit;
        const jDelay = currentJoinDelay;

        setTimeout(() => {
          if (!joiningActive) return;

          sendLog('Chèn mã tự động tham gia...', 'system');
          chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['content_join.js']
          }, () => {
            if (chrome.runtime.lastError) {
              sendLog(`Lỗi: ${chrome.runtime.lastError.message}`, 'error');
              closeAutomationTab();
              setTimeout(processNextJoin, 5000);
              return;
            }

            // Execute directly with args to avoid sendMessage race condition
            chrome.scripting.executeScript({
              target: { tabId: tab.id },
              func: (keyword, joinLimit, joinDelay) => {
                if (typeof autoJoinGroups === 'function') {
                  autoJoinGroups(keyword, joinLimit, joinDelay);
                }
              },
              args: [kw, jLimit, jDelay]
            });
          });
        }, 5000);
      }
    });
  });
}

function finishJoining() {
  joiningActive = false;
  chrome.storage.local.set({ joiningActive: false }).catch(() => {});
  sendLog('Quá trình quét & tham gia nhóm kết thúc.', 'success');
  closeAutomationTab();
  chrome.runtime.sendMessage({ action: 'joiningQueueFinished' }).catch(() => {});
}

// Enable Chrome Side Panel on Extension Icon Click
if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => console.error("Error setting side panel behavior:", error));
}

