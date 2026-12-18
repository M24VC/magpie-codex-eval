(async () => {
  const message = document.getElementById('boot-message');
  const detail = document.getElementById('boot-detail');
  const retry = document.getElementById('boot-retry');
  retry.addEventListener('click', () => location.reload());
  function failure(text, extra = '') {
    message.textContent = text;
    detail.textContent = extra;
    retry.hidden = false;
  }
  let theme = '';
  let service = '';
  let port = 3492;
  try {
    const ready = await window.magpie?.ready;
    if (typeof ready?.dark === 'boolean') theme = ready.dark ? 'dark' : 'light';
  } catch { /* Keep the system theme. */ }
  try {
    const value = window.magpie?.service;
    if (typeof value === 'string' && /^https?:\/\//i.test(value)) service = value;
  } catch { /* Older Magpie builds may not expose a forwarded service URL. */ }
  try {
    const options = await window.magpie?.options?.get?.();
    const candidate = Number(options?.port);
    if (Number.isInteger(candidate) && candidate >= 1 && candidate <= 65535) port = candidate;
  } catch { /* Keep the default port. */ }
  let target;
  if (service) {
    target = new URL(service);
    if (!target.pathname.endsWith('/')) target.pathname += '/';
  } else {
    const host = String(location.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
    const local = host === '' || host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127\./.test(host);
    if (!local) {
      failure('目前的遠端 Magpie 沒有提供外掛服務轉發。', '請使用支援 page.service 的 Magpie 版本或本機桌面版。');
      return;
    }
    target = new URL(`http://127.0.0.1:${port}/`);
  }
  if (theme) target.searchParams.set('theme', theme);
  const timer = setTimeout(() => failure('外掛服務未能開啟，請確認 Magpie 外掛宿主正在執行。', '重新開啟頁面只會連接介面，不會自動呼叫模型。'), 6000);
  window.addEventListener('pagehide', () => clearTimeout(timer), { once: true });
  location.replace(target.href);
})().catch(() => {
  message.textContent = '無法讀取 Magpie 外掛環境，請重新開啟頁面。';
  retry.hidden = false;
});
