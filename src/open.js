chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('index.html');
  const existing = (await chrome.tabs.query({})).find((tab) => tab.url === url);
  if (existing) {
    await chrome.windows.update(existing.windowId, { focused: true });
    await chrome.tabs.update(existing.id, { active: true });
  } else {
    await chrome.tabs.create({ url });
  }
});

/* dev-only */
// 仅在开发版主动请求重载后恢复清单页。
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'update') {
    return;
  }
  const { devReturn } = await chrome.storage.local.get('devReturn');
  if (!devReturn || Date.now() - devReturn.time > 90000) {
    return;
  }
  await chrome.storage.local.remove('devReturn');
  const url = chrome.runtime.getURL('index.html');
  const pages = (await chrome.tabs.query({})).filter((tab) => tab.url === url);
  if (pages.length) {
    await chrome.tabs.reload(pages[0].id);
  } else {
    await chrome.tabs.create({ url, active: devReturn.active });
  }
});
/* /dev-only */
