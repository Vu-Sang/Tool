// platforms.js

const Platforms = {
  YouTube: {
    name: 'YouTube',
    isMatch: () => window.location.hostname.includes('youtube.com') && (window.location.pathname.startsWith('/watch') || window.location.pathname.startsWith('/shorts/')),
    getVideoContext: () => {
      // Shorts might have different title selectors
      const titleEl = document.querySelector('h1.ytd-watch-metadata yt-formatted-string') || document.querySelector('h2.title yt-formatted-string');
      const descEl = document.querySelector('#description-inline-expander') || document.querySelector('#content-text'); // Fallback for shorts
      return {
        title: titleEl ? titleEl.innerText : document.title,
        description: descEl ? descEl.innerText.substring(0, 500) : ''
      };
    },
    getCommentContainers: () => {
      return document.querySelectorAll('ytd-comment-thread-renderer, ytd-comment-view-model');
    },
    getCommentData: (container) => {
      const textEl = container.querySelector('#content-text') || container.querySelector('.yt-core-attributed-string');
      const authorEl = container.querySelector('#author-text') || container.querySelector('.ytd-comment-formatter');
      return {
        text: textEl ? textEl.innerText : '',
        author: authorEl ? authorEl.innerText.trim() : 'Unknown'
      };
    },
    injectReplyUI: (container, uiElement) => {
      // Find the actual text element to append inline
      const textContent = container.querySelector('#content-text') || container.querySelector('.yt-core-attributed-string');
      if (textContent && !container.querySelector('.autocmt-btn-container')) {
        uiElement.style.marginLeft = '8px';
        uiElement.style.display = 'inline-flex';
        uiElement.style.verticalAlign = 'middle';
        textContent.appendChild(uiElement);
      } else if (!container.querySelector('.autocmt-btn-container')) {
        // Fallback
        const actionButtons = container.querySelector('#action-buttons') || container.querySelector('#toolbar') || container.querySelector('.ytd-comment-action-buttons-renderer');
        if (actionButtons) {
            actionButtons.appendChild(uiElement);
        } else {
            const contentSection = container.querySelector('#main') || container;
            contentSection.appendChild(uiElement); 
        }
      }
    },
    fillAndSendReply: async (container, text) => {
      // 1. Click Reply button
      const replyBtn = container.querySelector('#reply-button-end button') || container.querySelector('ytd-button-renderer#reply-button-end a') || container.querySelector('#reply-button-end') || container.querySelector('ytd-button-renderer#reply-button button');
      if (replyBtn) {
        replyBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        replyBtn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        replyBtn.click();
      }
      
      // Wait for UI transition
      setTimeout(() => {
        let attempts = 0;
        const checkInterval = setInterval(() => {
          let inputBox = container.querySelector('#contenteditable-root') || container.querySelector('div[contenteditable="true"]');
          if (!inputBox && document.activeElement && document.activeElement.getAttribute('contenteditable') === 'true') {
             inputBox = document.activeElement;
          }

          if (inputBox) {
            clearInterval(checkInterval);
            inputBox.focus();
            
            const dataTransfer = new DataTransfer();
            dataTransfer.setData('text/plain', text);
            const pasteEvent = new ClipboardEvent('paste', {
              clipboardData: dataTransfer,
              bubbles: true,
              cancelable: true
            });
            inputBox.dispatchEvent(pasteEvent);
            if (!pasteEvent.defaultPrevented) {
                document.execCommand('insertText', false, text);
                inputBox.dispatchEvent(new Event('input', { bubbles: true }));
            }
            
            // 3. Click Submit
            setTimeout(() => {
              const submitBtn = container.querySelector('#submit-button button') || container.querySelector('#submit-button');
              if (submitBtn && !submitBtn.disabled) {
                submitBtn.click();
              } else if (submitBtn) {
                 submitBtn.removeAttribute('disabled');
                 submitBtn.click();
              }
            }, 600);
          } else if (attempts > 30) {
            clearInterval(checkInterval);
            alert("Không tìm thấy ô nhập bình luận trên YouTube.");
          }
          attempts++;
        }, 100);
      }, 500);
    }
  },
  
  TikTok: {
    name: 'TikTok',
    isMatch: () => window.location.hostname.includes('tiktok.com') && window.location.pathname.includes('/video/'),
    getVideoContext: () => {
      const titleEl = document.querySelector('[data-e2e="browse-video-desc"]');
      return {
        title: titleEl ? titleEl.innerText : document.title,
        description: ''
      };
    },
    getCommentContainers: () => {
      // Find all reply buttons, then go up a few levels to get the container
      const replyButtons = document.querySelectorAll('[data-e2e="comment-reply-1"], [data-e2e="comment-reply-2"]');
      const containers = [];
      replyButtons.forEach(btn => {
        let parent = btn.parentElement;
        // The reply button is inside an action container, we need to go up to the main comment wrapper
        for (let i = 0; i < 3; i++) {
          if (parent) parent = parent.parentElement;
        }
        if (parent && !containers.includes(parent)) {
          containers.push(parent);
        }
      });
      // Fallback if no reply buttons are found, try the text tags
      if (containers.length === 0) {
        const pTags = document.querySelectorAll('[data-e2e="comment-level-1"], [data-e2e="comment-level-2"]');
        pTags.forEach(p => {
          if (p.parentElement && !containers.includes(p.parentElement)) {
            containers.push(p.parentElement);
          }
        });
      }
      return containers;
    },
    getCommentData: (container) => {
      const textEl = container.querySelector('[data-e2e="comment-level-1"], [data-e2e="comment-level-2"]');
      const authorEl = container.querySelector('a[data-e2e="comment-avatar"]') || container.querySelector('a');
      return {
        text: textEl ? textEl.innerText : container.innerText,
        author: authorEl ? (authorEl.getAttribute('href') || '').replace('/', '') : 'Unknown'
      };
    },
    injectReplyUI: (container, uiElement) => {
      const textContent = container.querySelector('[data-e2e="comment-level-1"], [data-e2e="comment-level-2"]');
      if (textContent && !container.querySelector('.autocmt-btn-container')) {
        // Place it inline with the comment text
        uiElement.style.marginLeft = '8px';
        uiElement.style.display = 'inline-block';
        uiElement.style.verticalAlign = 'middle';
        textContent.appendChild(uiElement);
      } else if (!container.querySelector('.autocmt-btn-container')) {
        container.appendChild(uiElement); // Fallback
      }
    },
    fillAndSendReply: async (container, text) => {
      const replyAction = container.querySelector('[data-e2e="comment-reply-1"], [data-e2e="comment-reply-2"]');
      if (replyAction) {
        replyAction.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        replyAction.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        replyAction.click();
      }

      // Wait for React to switch to "Replying to" state
      setTimeout(() => {
        let attempts = 0;
        const checkInterval = setInterval(() => {
          const draftEditor = document.querySelector('.public-DraftEditor-content') || document.querySelector('[contenteditable="true"]');
          if (draftEditor) {
            clearInterval(checkInterval);
            draftEditor.focus();
            
            // Use paste event to safely insert text into React Draft.js editors without crashing them
            const dataTransfer = new DataTransfer();
            dataTransfer.setData('text/plain', text);
            const pasteEvent = new ClipboardEvent('paste', {
              clipboardData: dataTransfer,
              bubbles: true,
              cancelable: true
            });
            draftEditor.dispatchEvent(pasteEvent);
            
            if (!pasteEvent.defaultPrevented) {
              document.execCommand('insertText', false, text);
              // Trigger React's input event to recognize the new text and enable the Post button
              draftEditor.dispatchEvent(new Event('input', { bubbles: true }));
            }
            
            setTimeout(() => {
              const postBtn = document.querySelector('[data-e2e="comment-post"]');
              if (postBtn && !postBtn.disabled) {
                postBtn.click();
              } else if (postBtn) {
                // If it's still disabled, React might be stubborn. Let's try forcing a click.
                postBtn.removeAttribute('disabled');
                postBtn.click();
              }
            }, 600);
          } else if (attempts > 30) {
            clearInterval(checkInterval);
            alert("Không tìm thấy ô nhập bình luận trên TikTok.");
          }
          attempts++;
        }, 100);
      }, 500);
    }
  },

  Facebook: {
    name: 'Facebook',
    isMatch: () => window.location.hostname.includes('facebook.com'),
    getVideoContext: () => {
      // Try to get specific post/reel text first
      let contentText = '';
      const visibleTexts = Array.from(document.querySelectorAll('div[data-ad-comet-preview="message"]')).filter(el => el.offsetParent !== null);
      if (visibleTexts.length > 0) {
         contentText = visibleTexts[0].innerText;
      }
      
      const metaTitle = document.querySelector('meta[property="og:title"]');
      const metaDesc = document.querySelector('meta[property="og:description"]');
      return {
        title: metaTitle ? metaTitle.content : document.title,
        description: contentText || (metaDesc ? metaDesc.content : '')
      };
    },
    getCommentContainers: () => {
      const articles = Array.from(document.querySelectorAll('div[role="article"]'));
      const commentContainers = articles.filter(article => {
         const label = article.getAttribute('aria-label') || '';
         return label.toLowerCase().includes('comment') || label.toLowerCase().includes('bình luận') || label.toLowerCase().includes('phản hồi');
      });
      
      if (commentContainers.length === 0) {
          const allDivs = document.querySelectorAll('div[dir="auto"]');
          for (const div of allDivs) {
            const txt = (div.innerText || '').trim().toLowerCase();
            if (txt === 'phản hồi' || txt === 'reply' || txt === 'bình luận' || txt === 'trả lời') {
              let parent = div.closest('div[role="article"]') || div.parentElement.parentElement.parentElement;
              if (parent && !commentContainers.includes(parent)) {
                commentContainers.push(parent);
              }
            }
          }
      }
      return commentContainers;
    },
    getCommentData: (container) => {
      const texts = Array.from(container.querySelectorAll('div[dir="auto"]')).map(el => el.innerText);
      const longestText = texts.reduce((a, b) => a.length > b.length ? a : b, "");
      
      const links = Array.from(container.querySelectorAll('a[role="link"]'));
      let author = "Facebook User";
      if (links.length > 0) {
          author = links[0].innerText;
      }
      
      return {
        text: longestText,
        author: author
      };
    },
    injectReplyUI: (container, uiElement) => {
      if (!container.querySelector('.autocmt-btn-container')) {
        // Find the comment text element to append inline
        const textDivs = Array.from(container.querySelectorAll('div[dir="auto"]'));
        if (textDivs.length > 0) {
            // Find the div with the longest text (heuristic for the actual comment)
            const commentTextDiv = textDivs.reduce((a, b) => a.innerText.length > b.innerText.length ? a : b, textDivs[0]);
            if (commentTextDiv) {
                uiElement.style.marginLeft = '8px';
                uiElement.style.display = 'inline-flex';
                uiElement.style.verticalAlign = 'middle';
                commentTextDiv.appendChild(uiElement);
                return;
            }
        }
        
        // Fallback
        const allDivs = container.querySelectorAll('div[dir="auto"]');
        let replyBtnDiv = null;
        for (const div of allDivs) {
          const txt = (div.innerText || '').trim().toLowerCase();
          if (txt === 'phản hồi' || txt === 'reply' || txt === 'trả lời') {
            replyBtnDiv = div;
            break;
          }
        }
        
        if (replyBtnDiv && replyBtnDiv.parentElement) {
            replyBtnDiv.parentElement.appendChild(uiElement);
        } else {
            container.appendChild(uiElement);
        }
      }
    },
    fillAndSendReply: async (container, text) => {
      // 1. Click Reply button
      const allEls = container.querySelectorAll('div[dir="auto"], span[dir="auto"], div[role="button"]');
      let clicked = false;
      for (const el of allEls) {
        const txt = (el.innerText || '').trim().toLowerCase();
        if (txt === 'phản hồi' || txt === 'reply' || txt === 'trả lời') {
          el.click();
          clicked = true;
          break;
        }
      }

      setTimeout(() => {
        let attempts = 0;
        const checkInterval = setInterval(() => {
          const activeEl = document.activeElement;
          let targetBox = null;
          
          if (activeEl && (activeEl.getAttribute('role') === 'textbox' || activeEl.getAttribute('contenteditable') === 'true')) {
             targetBox = activeEl;
          }

          // If we reached many attempts, try a fallback but make sure it's the right one
          if (!targetBox && attempts > 15) {
             const textboxes = Array.from(document.querySelectorAll('div[role="textbox"][contenteditable="true"]'));
             // Try to find the one closest to our container, or the last one (usually the active reply box is appended last or is inside the comment thread)
             if (textboxes.length > 1) {
                 targetBox = textboxes[textboxes.length - 1]; // educated guess
             } else if (textboxes.length === 1) {
                 targetBox = textboxes[0];
             }
          }
          
          if (targetBox) {
            clearInterval(checkInterval);
            targetBox.focus();
            
            const dataTransfer = new DataTransfer();
            dataTransfer.setData('text/plain', text);
            const pasteEvent = new ClipboardEvent('paste', {
              clipboardData: dataTransfer,
              bubbles: true,
              cancelable: true
            });
            targetBox.dispatchEvent(pasteEvent);
            
            if (!pasteEvent.defaultPrevented) {
              document.execCommand('insertText', false, text);
            }
            
            setTimeout(() => {
              const event = new KeyboardEvent('keydown', {
                key: 'Enter',
                code: 'Enter',
                which: 13,
                keyCode: 13,
                bubbles: true
              });
              targetBox.dispatchEvent(event);
            }, 500);
          } else if (attempts > 30) {
            clearInterval(checkInterval);
            alert("Không tìm thấy ô nhập bình luận trả lời trên Facebook.");
          }
          attempts++;
        }, 100);
      }, 500);
    }
  }
};

window.AutoCmtPlatforms = Platforms;
