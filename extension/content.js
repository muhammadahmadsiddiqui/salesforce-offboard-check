// Shows an "Offboard check" button when you look at a user.
(async () => {
  const { userInUrl } = await import(chrome.runtime.getURL('address.js'));
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'offboard-check-button';
  button.textContent = 'Offboard check';
  button.style.cssText = 'position:fixed;right:0;top:62%;z-index:2147483000;padding:12px 8px;border:0;border-radius:8px 0 0 8px;background:#0a2342;color:#fff;font:600 13px/1 system-ui,sans-serif;writing-mode:vertical-rl;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25)';
  button.addEventListener('click', () => chrome.runtime.sendMessage({ open: true }));

  let shown;
  // Lightning changes pages without loading a new one
  const refresh = () => {
    if (location.href === shown) return;
    shown = location.href;
    if (userInUrl(shown)) document.body.append(button);
    else button.remove();
  };
  refresh();
  setInterval(refresh, 500);
})();
