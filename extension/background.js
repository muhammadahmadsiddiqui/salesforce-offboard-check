// The only part that touches your Salesforce session. The page sends a read request and gets the data back.
import { read } from './session.js';
import { userInUrl } from './address.js';

const PAGE = chrome.runtime.getURL('page.html');

const openPage = (tab, url) => {
  let host = '';
  let user = '';
  try {
    host = new URL(url).hostname;
    user = userInUrl(url) ?? '';
  } catch {
    // The address is hidden when the tab isn't a Salesforce page. The page then explains what to do.
  }
  return chrome.tabs.create({ url: `${PAGE}#${new URLSearchParams({ host, user })}`, index: tab.index + 1, ...(tab.cookieStoreId ? { cookieStoreId: tab.cookieStoreId } : {}) });
};

chrome.action.onClicked.addListener((tab) => openPage(tab, tab.url));

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (message.open) {
    if (sender.tab) openPage(sender.tab, sender.tab.url ?? sender.url);
    return false;
  }
  if (!sender.url?.startsWith(PAGE)) return false;
  // In Firefox, each container has its own cookies
  const storeId = sender.tab?.cookieStoreId;
  read(message.host, message.request, {
    getCookie: (details) => chrome.cookies.get(storeId ? { ...details, storeId } : details),
    fetch: (...args) => fetch(...args),
  }).then(
    (data) => reply({ data }),
    (error) => reply({ error: error.message })
  );
  return true;
});
