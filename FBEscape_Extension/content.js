let scrapedData = new Map();
let previouslyScrapedUrls = new Set();
let targetCount = 100;
let scrollInterval;
let retryCount = 0;
let lastDomLinksCount = 0;

function normalizeFacebookUrl(rawUrl) {
  if (!rawUrl) return '';
  let url = rawUrl.split('?')[0].split('#')[0].trim();
  url = url.replace(/^https?:\/\/(?:m\.|www\.)/i, 'https://www.');
  url = url.replace(/^https?:\/\/facebook\.com/i, 'https://www.facebook.com');
  url = url.toLowerCase();
  if (url.endsWith('/')) {
    url = url.slice(0, -1);
  }
  return url;
}

function isGovernmentOrLaw(url, name) {
  const urlLower = url.toLowerCase();
  const nameLower = name.toLowerCase();

  // Government & law domain/URL patterns
  const govtUrlKeywords = [
    '.gov', 'chinhphu.vn', 'quochoi.vn', 'toaan.gov', 'vienkiemsat.gov', 
    'bocongan.gov', 'botuphap.gov', 'bongoaigiao.gov', 'boyte.gov', 'bogiaoduc.gov', 
    'ubnd', 'hdnd', 'congan', 'canhsat'
  ];
  if (govtUrlKeywords.some(kw => urlLower.includes(kw))) {
    return true;
  }

  // Government & law text patterns
  const govtTextKeywords = [
    'chính phủ', 'quốc hội', 'pháp luật', 'toà án', 'tòa án', 'viện kiểm sát',
    'công an', 'cảnh sát', 'bộ công an', 'bộ tư pháp', 'bộ ngoại giao', 'bộ y tế',
    'ủy ban nhân dân', 'ubnd', 'sở tư pháp', 'cơ quan nhà nước', 'chính quyền',
    'đảng cộng sản', 'hội đồng nhân dân', 'hdnd', 'luật sư', 'luật pháp', 'pháp lý',
    'cổng thông tin điện tử', 'tỉnh ủy', 'thành ủy', 'ủy ban', 'thanh tra',
    'bộ luật', 'hiến pháp', 'tố tụng', 'nghị định', 'thông tư'
  ];
  if (govtTextKeywords.some(kw => nameLower.includes(kw))) {
    return true;
  }

  return false;
}

function scrapePages() {
  const links = document.querySelectorAll('a[href*="facebook.com/"]');
  
  for (let i = 0; i < links.length; i++) {
    if (targetCount > 0 && scrapedData.size >= targetCount) {
      break;
    }
    
    const link = links[i];
    let url = normalizeFacebookUrl(link.href);
    if (!url) continue;

    if (url.includes('/search/') || url.includes('/groups/') || url.includes('/events/') ||
        url.includes('/help/') || url.includes('/marketplace/') || url.includes('profile.php') ||
        url.includes('/watch/') || url.includes('/gaming/') || url.includes('/story.php') ||
        url === 'https://www.facebook.com') {
      continue;
    }

    if (previouslyScrapedUrls.has(url)) continue;

    let name = link.textContent.trim();
    if (isGovernmentOrLaw(url, name)) continue;

    if (name && name.length > 2 && !name.includes('Thích') && !name.includes('Like') &&
        !name.includes('Theo dõi') && !name.includes('Follow') && !name.includes('Nhắn tin')) {
      scrapedData.set(url, name);
    }
  }

  chrome.runtime.sendMessage({ action: 'updateCount', count: scrapedData.size });

  if (targetCount > 0 && scrapedData.size >= targetCount) {
    clearInterval(scrollInterval);
    const finalData = Array.from(scrapedData.entries()).map(([url, name]) => ({ url, name }));
    chrome.storage.local.get(['activeTopic'], (res) => {
      chrome.runtime.sendMessage({ action: 'contentScrapingComplete', data: finalData, topic: res.activeTopic || 'default' });
    });
  } else {
    window.scrollTo(0, document.body.scrollHeight);
    if (links.length === lastDomLinksCount) {
      retryCount++;
      if (retryCount > 15) {
        clearInterval(scrollInterval);
        const finalData = Array.from(scrapedData.entries()).map(([url, name]) => ({ url, name }));
        chrome.storage.local.get(['activeTopic'], (res) => {
          chrome.runtime.sendMessage({ action: 'contentScrapingComplete', data: finalData, topic: res.activeTopic || 'default' });
        });
      }
    } else {
      retryCount = 0;
      lastDomLinksCount = links.length;
    }
  }
}

chrome.storage.local.get(['scrapedData', 'activeTopic', 'targetCount'], (result) => {
  let allData = result.scrapedData || {};
  if (Array.isArray(allData)) allData = {};
  
  const topic = result.activeTopic || 'default';
  if (result.targetCount !== undefined) {
    targetCount = result.targetCount;
  }
  const topicData = allData[topic] || [];

  topicData.forEach(item => {
    if (item && item.url) {
      previouslyScrapedUrls.add(normalizeFacebookUrl(item.url));
    }
  });
  
  scrollInterval = setInterval(scrapePages, 1500);
});
