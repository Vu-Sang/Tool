// content_script.js

let currentPlatform = null;
let settings = {
  enabled: true,
  apiKeys: [],
  mood: 'Vui vẻ, nhiệt tình, thân thiện'
};

// SVG Icon for AI button
const aiIconSvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M20 2H4C2.9 2 2 2.9 2 4V22L6 18H20C21.1 18 22 17.1 22 16V4C22 2.9 21.1 2 20 2ZM20 16H5.17L4 17.17V4H20V16ZM18 9H6V11H18V9ZM14 12H6V14H14V12ZM18 6H6V8H18V6Z" fill="currentColor"/></svg>`;

let overlayContainer = null;
function getOverlayContainer() {
  if (!overlayContainer) {
    overlayContainer = document.createElement('div');
    overlayContainer.id = 'autocmt-global-overlay';
    overlayContainer.style.position = 'fixed';
    overlayContainer.style.top = '0';
    overlayContainer.style.left = '0';
    overlayContainer.style.width = '100vw';
    overlayContainer.style.height = '100vh';
    overlayContainer.style.pointerEvents = 'none';
    overlayContainer.style.zIndex = '2147483647';
    // Append to html tag to escape body constraints
    document.documentElement.appendChild(overlayContainer);
  }
  return overlayContainer;
}

function init() {
  // Load settings
  chrome.storage.local.get(['geminiApiKeys', 'geminiApiKey', 'autoCmtMood', 'autoCmtEnabled'], (result) => {
    if (result.geminiApiKeys && result.geminiApiKeys.length > 0) {
      settings.apiKeys = result.geminiApiKeys;
    } else if (result.geminiApiKey) {
      settings.apiKeys = [result.geminiApiKey];
    }
    settings.mood = result.autoCmtMood || settings.mood;
    if (result.autoCmtEnabled !== undefined) {
      settings.enabled = result.autoCmtEnabled;
    }

    if (!settings.enabled) return;

    // Always start observer to handle SPA (Single Page Application) navigation
    startObserver();
  });

  // Listen for setting changes
  chrome.storage.onChanged.addListener((changes, namespace) => {
    if (changes.autoCmtEnabled) settings.enabled = changes.autoCmtEnabled.newValue;
    if (changes.geminiApiKeys) settings.apiKeys = changes.geminiApiKeys.newValue;
    if (changes.geminiApiKey && (!settings.apiKeys || settings.apiKeys.length === 0)) settings.apiKeys = [changes.geminiApiKey.newValue];
    if (changes.autoCmtMood) settings.mood = changes.autoCmtMood.newValue;
  });
}

function detectPlatform() {
  const platforms = window.AutoCmtPlatforms;
  if (!platforms) return;

  for (const key in platforms) {
    if (platforms[key].isMatch()) {
      currentPlatform = platforms[key];
      return;
    }
  }
  currentPlatform = null; // Reset if we navigated away from a valid page
}

// Observe DOM for new comments appearing
function startObserver() {
  const observer = new MutationObserver((mutations) => {
    if (!settings.enabled) return;
    
    // Throttle to avoid excessive processing
    if (window.autoCmtTimeout) clearTimeout(window.autoCmtTimeout);
    window.autoCmtTimeout = setTimeout(() => {
      detectPlatform(); // Re-detect platform on every DOM mutation to handle SPA
      if (currentPlatform) {
        processComments();
      }
    }, 1000);
  });

  observer.observe(document.body, { childList: true, subtree: true });
  
  // Initial run
  detectPlatform();
  if (currentPlatform) {
    processComments(); 
  }
}

function processComments() {
  if (!currentPlatform) return;
  const containers = currentPlatform.getCommentContainers();
  
  containers.forEach(container => {
    // Check if already injected
    if (container.querySelector('.autocmt-btn-container')) return;

    const btnContainer = document.createElement('div');
    btnContainer.className = 'autocmt-btn-container';

    const btn = document.createElement('button');
    btn.className = 'autocmt-ai-btn';
    btn.innerHTML = `${aiIconSvg} AI Reply`;
    
    // Preview Box
    const previewBox = document.createElement('div');
    previewBox.className = 'autocmt-preview-box';
    previewBox.innerHTML = `
      <div class="autocmt-preview-header">
        <span>Gemini AI Suggestion</span>
        <span class="autocmt-preview-close">✕</span>
      </div>
      <textarea class="autocmt-preview-content" rows="2">Đang suy nghĩ...</textarea>
      <div class="autocmt-preview-actions">
        <button class="autocmt-action-btn autocmt-btn-copy">Copy</button>
        <button class="autocmt-action-btn autocmt-btn-insert">Gửi (Tự động copy)</button>
      </div>
    `;

    btnContainer.appendChild(btn);
    // Appending to body instead of btnContainer to escape overflow:hidden
    // We will append it dynamically on click to avoid cluttering the DOM before it's used

    // Event Listeners
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      
      if (!settings.apiKeys || settings.apiKeys.length === 0) {
        alert("Vui lòng thiết lập Gemini API Key trong cài đặt của AutoCmt extension!");
        return;
      }

      // Toggle preview box
      const isShowing = previewBox.classList.contains('show');
      
      if (!isShowing) {
        const overlay = getOverlayContainer();
        if (previewBox.parentElement !== overlay) {
          overlay.appendChild(previewBox);
        }
        
        previewBox._associatedBtn = btn; // Store reference for scroll repositioning
        previewBox.classList.add('show');
        
        // Calculate fixed position
        const rect = btn.getBoundingClientRect();
        const boxHeight = previewBox.offsetHeight || 150;
        const boxWidth = previewBox.offsetWidth || 300;
        
        let top = rect.top - boxHeight - 8;
        let left = rect.left;
        
        if (top < 0) {
          top = rect.bottom + 8; // display below if not enough space above
        }
        
        if (left + boxWidth > window.innerWidth) {
          left = window.innerWidth - boxWidth - 16;
        }
        if (left < 16) {
          left = 16;
        }
        
        previewBox.style.setProperty('top', `${top}px`, 'important');
        previewBox.style.setProperty('left', `${left}px`, 'important');
        
        generateReplyForComment(container, previewBox, btn);
      }
    });

    previewBox.querySelector('.autocmt-preview-close').addEventListener('click', (e) => {
      e.stopPropagation();
      previewBox.classList.remove('show');
    });

    // Prevent host websites (like YouTube/Facebook) from stealing keyboard shortcuts or focus
    ['keydown', 'keypress', 'keyup', 'mousedown', 'mouseup'].forEach(evt => {
      previewBox.addEventListener(evt, (e) => e.stopPropagation());
    });

    currentPlatform.injectReplyUI(container, btnContainer);
  });
}

async function generateReplyForComment(container, previewBox, btn) {
  const contentEl = previewBox.querySelector('.autocmt-preview-content');
  const copyBtn = previewBox.querySelector('.autocmt-btn-copy');
  const insertBtn = previewBox.querySelector('.autocmt-btn-insert');

  contentEl.value = "Đang phân tích video và tạo câu trả lời...";
  btn.classList.add('loading');

  try {
    const videoContext = currentPlatform.getVideoContext();
    const commentData = currentPlatform.getCommentData(container);
    
    const contextString = `Title: ${videoContext.title}\nDescription: ${videoContext.description}`;
    
    // Request background script to generate reply
    chrome.runtime.sendMessage({
      action: 'generate_reply',
      payload: {
        apiKeys: settings.apiKeys,
        context: contextString,
        comment: commentData.text,
        mood: settings.mood
      }
    }, (response) => {
      btn.classList.remove('loading');
      
      if (chrome.runtime.lastError) {
        contentEl.value = "Error: " + chrome.runtime.lastError.message;
        return;
      }

      if (response && response.success) {
        contentEl.value = response.reply;
        
        // Setup Copy action
        copyBtn.onclick = (e) => {
          e.stopPropagation();
          navigator.clipboard.writeText(contentEl.value);
          copyBtn.innerText = "Copied!";
          setTimeout(() => copyBtn.innerText = "Copy", 2000);
        };

        // Setup Insert action (Auto fill and send)
        insertBtn.onclick = (e) => {
          e.stopPropagation();
          previewBox.classList.remove('show');
          
          if (currentPlatform.fillAndSendReply) {
            currentPlatform.fillAndSendReply(container, contentEl.value);
          } else {
            navigator.clipboard.writeText(contentEl.value);
            alert("Đã copy câu trả lời! Vui lòng dán (Ctrl+V/Cmd+V) vào ô nhập bình luận.");
          }
        };
      } else {
        contentEl.value = "Lỗi: " + (response ? response.error : 'Unknown error');
      }
    });
  } catch (e) {
    btn.classList.remove('loading');
    contentEl.value = "Lỗi khi xử lý: " + e.message;
  }
}

// Global event listeners to update popup positions on scroll instead of closing them
window.addEventListener('scroll', () => {
  document.querySelectorAll('.autocmt-preview-box.show').forEach(previewBox => {
    if (previewBox._associatedBtn) {
      const rect = previewBox._associatedBtn.getBoundingClientRect();
      const boxHeight = previewBox.offsetHeight || 150;
      const boxWidth = previewBox.offsetWidth || 300;
      
      let top = rect.top - boxHeight - 8;
      let left = rect.left;
      
      if (top < 0) top = rect.bottom + 8;
      if (left + boxWidth > window.innerWidth) left = window.innerWidth - boxWidth - 16;
      if (left < 16) left = 16;
      
      previewBox.style.setProperty('top', `${top}px`, 'important');
      previewBox.style.setProperty('left', `${left}px`, 'important');
    }
  });
}, true); // capture phase to catch all scrolls

// Start
init();
