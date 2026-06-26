// content_join.js

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'startAutoJoin') {
    const { keyword, joinLimit, joinDelay } = message;
    autoJoinGroups(keyword, joinLimit, joinDelay);
  }
});

async function autoJoinGroups(keyword, limit, delay) {
  console.log(`[FBAutoGroup] Khởi động tự động tham gia nhóm (Tối đa: ${limit}, trễ: ${delay}s)`);
  
  // Scroll down to load groups
  for (let i = 0; i < 3; i++) {
    window.scrollTo(0, document.body.scrollHeight);
    await sleep(2000);
  }

  // Find all group links
  const allLinks = Array.from(document.querySelectorAll('a[href*="/groups/"]'));
  const processedUrls = new Set();
  const groupsToProcess = [];

  allLinks.forEach(link => {
    let url = link.href.split('?')[0];
    if (url.endsWith('/')) url = url.slice(0, -1);
    
    // Filter out irrelevant URLs
    if (url.includes('/user/') || url.includes('/posts/') || url.includes('/permalink/') || url.includes('/events/') || url.includes('/search/')) {
      return;
    }
    
    if (processedUrls.has(url)) return;
    processedUrls.add(url);

    // Find the container card of this group search result
    // Usually a card container contains the link and the button
    let container = null;
    let temp = link;
    for (let i = 0; i < 8; i++) {
      if (!temp) break;
      // Search for any button inside this element
      const btn = temp.querySelector('div[role="button"], button');
      if (btn && temp !== link) {
        container = temp;
        break;
      }
      temp = temp.parentElement;
    }

    if (!container) {
      container = link.parentElement; // fallback
    }

    // Extract Name
    let name = '';
    // 1. Thử tìm thẻ h3, h2 trong container (tiêu đề nhóm của FB)
    const titleEl = container.querySelector('h3, h2');
    if (titleEl && titleEl.textContent.trim().length > 2) {
      name = titleEl.textContent.trim();
    } 
    
    // 2. Nếu không được, tìm thẻ <a> có chứa text trong container
    if (!name || name.length < 2) {
      const linksInContainer = Array.from(container.querySelectorAll('a'));
      for (let l of linksInContainer) {
        const txt = l.textContent.trim();
        // Lọc bỏ các text metadata phổ biến
        if (txt.length > 2 && !txt.includes('thành viên') && !txt.includes('bài viết') && 
            !txt.includes('công khai') && !txt.includes('riêng tư') && !txt.includes('tham gia')) {
          name = txt;
          break;
        }
      }
    }

    // 3. Nếu vẫn không được, lấy text của thẻ link hiện tại
    if (!name || name.length < 2) {
      name = link.textContent.trim();
    }

    // 4. Fallback cuối cùng: lấy từ slug URL
    if (!name || name.length < 2) {
      try {
        const urlObj = new URL(url);
        const paths = urlObj.pathname.split('/').filter(p => p && p !== 'groups');
        if (paths[0]) {
          name = decodeURIComponent(paths[0]).replace(/[-_.]/g, ' ');
        }
      } catch (e) {}
    }

    if (!name || name.length < 2) {
      name = 'Nhóm Facebook';
    }

    // Find the Join button inside this container
    const buttons = Array.from(container.querySelectorAll('div[role="button"], button'));
    let joinBtn = null;
    let currentStatus = 'not_joined'; // default status

    for (let btn of buttons) {
      const text = btn.textContent.trim().toLowerCase();
      const aria = (btn.getAttribute('aria-label') || '').toLowerCase();

      // Check if already joined (Visit / Truy cập / Rời nhóm / Leave)
      if (text.includes('truy cập') || text.includes('visit') || text.includes('rời') || text.includes('leave') || text.includes('đã tham gia')) {
        currentStatus = 'joined';
        joinBtn = btn;
        break;
      }
      // Check if pending (Requested / Đang chờ / Hủy yêu cầu)
      if (text.includes('đang chờ') || text.includes('requested') || text.includes('hủy yêu cầu') || text.includes('cancel request')) {
        currentStatus = 'pending';
        joinBtn = btn;
        break;
      }
      // Check if can join
      if (text === 'tham gia' || text === 'tham gia nhóm' || text === 'join' || text === 'join group' || 
          aria.includes('tham gia') || aria.includes('join')) {
        currentStatus = 'can_join';
        joinBtn = btn;
        break;
      }
    }

    groupsToProcess.push({
      name: name,
      url: url,
      status: currentStatus,
      button: joinBtn
    });
  });

  console.log(`[FBAutoGroup] Tìm thấy tổng cộng ${groupsToProcess.length} nhóm trên trang kết quả.`);

  let joinedCount = 0;
  const scrapedGroups = [];

  for (let item of groupsToProcess) {
    if (item.status === 'joined' || item.status === 'pending') {
      // Group is already joined or pending, report to extension database
      scrapedGroups.push({
        id: Date.now() + Math.random(),
        name: item.name,
        url: item.url,
        area: keyword,
        status: item.status,
        checked: item.status === 'joined'
      });
    } else if (item.status === 'can_join' && item.button) {
      if (joinedCount < limit) {
        console.log(`[FBAutoGroup] Đang bấm tham gia nhóm: ${item.name}`);
        
        // Click the actual button
        item.button.click();
        joinedCount++;
        
        // Report as pending/joined
        scrapedGroups.push({
          id: Date.now() + Math.random(),
          name: item.name,
          url: item.url,
          area: keyword,
          status: 'pending',
          checked: true
        });

        chrome.runtime.sendMessage({
          action: 'groupJoinedSuccess',
          groupName: item.name,
          groupUrl: item.url,
          keyword: keyword
        });

        // Delay to prevent checkpoint
        const actualDelay = delay * 1000 + (Math.random() - 0.5) * 4000;
        await sleep(Math.max(3000, actualDelay));
      } else {
        console.log(`[FBAutoGroup] Đã đạt giới hạn tham gia (${limit} nhóm). Bỏ qua nhóm: ${item.name}`);
      }
    }
  }

  // Report all discovered and processed groups back to background
  if (scrapedGroups.length > 0) {
    chrome.runtime.sendMessage({
      action: 'groupsScraped',
      keyword: keyword,
      groups: scrapedGroups
    });
  }

  console.log(`[FBAutoGroup] Hoàn thành. Đã gửi yêu cầu tham gia ${joinedCount} nhóm.`);
  chrome.runtime.sendMessage({ action: 'joiningQueueFinished' });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
