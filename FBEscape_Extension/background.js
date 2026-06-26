function normalizeFacebookUrl(rawUrl) {
  if (!rawUrl) return '';
  let url = String(rawUrl).split('?')[0].split('#')[0].trim();
  url = url.replace(/^https?:\/\/(?:m\.|www\.)/i, 'https://www.');
  if (url.endsWith('/')) {
    url = url.slice(0, -1);
  }
  return url;
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'startScraping') {
    const topic = request.topic;
    chrome.storage.local.set({ activeTopic: topic }, () => {
      const url = `https://www.facebook.com/search/pages/?q=${encodeURIComponent(topic)}`;
      chrome.tabs.create({ url: url, active: false }, (tab) => {
        chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
          if (tabId === tab.id && info.status === 'complete') {
            chrome.tabs.onUpdated.removeListener(listener);
            chrome.scripting.executeScript({
              target: { tabId: tab.id },
              files: ['content.js']
            });
          }
        });
      });
      sendResponse({ status: 'started' });
    });
    return true;
  }

  if (request.action === 'clearData') {
    chrome.storage.local.remove(['scrapedData', 'scrapedTopic'], () => {
      chrome.runtime.sendMessage({ action: 'dataCleared' }).catch(() => {});
    });
    return true;
  }

  if (request.action === 'updateCount') {
    chrome.runtime.sendMessage({ action: 'updateCount', count: request.count }).catch(() => {});
  }

  if (request.action === 'contentScrapingComplete') {
    chrome.storage.local.get(['scrapedData'], (result) => {
      let allData = result.scrapedData || {};
      if (Array.isArray(allData)) allData = {}; // migrate old array data

      const topic = request.topic || 'default';
      const oldData = allData[topic] || [];
      const merged = new Map();

      oldData.concat(Array.isArray(request.data) ? request.data : []).forEach(item => {
        if (!item || !item.url) return;
        const url = normalizeFacebookUrl(item.url);
        if (!url) return;
        if (!merged.has(url)) {
          merged.set(url, { url, name: item.name || '' });
        }
      });

      const finalData = Array.from(merged.values());
      allData[topic] = finalData;

      chrome.storage.local.set({ scrapedData: allData }, () => {
        chrome.runtime.sendMessage({ action: 'scrapingComplete', data: finalData, topic: topic }).catch(() => {});
      });
    });
  }

  return true;
});
