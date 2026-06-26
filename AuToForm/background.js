chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => {
     console.warn("setPanelBehavior không được hỗ trợ, sử dụng onClicked thay thế:", error);
  });

chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.sidePanel.open({ tabId: tab.id });
  } catch (err) {
    console.error("Lỗi khi mở side panel: ", err);
  }
});

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    await chrome.sidePanel.open({
      windowId: tab.windowId
    });
  } catch (err) {
    console.error("Lỗi khi tự động mở side panel khi đổi tab: ", err);
  }
});

console.log("🚀 Google Forms Auto-Filler background worker đã khởi động.");
