// Loaded inside MainActivity WebView BEFORE app.js.
// Routes /api/* fetch calls straight to the persistent Android Foreground Service engine.
(() => {
  document.documentElement.classList.add('android-app');
  const nativeFetch = window.fetch.bind(window);
  const pending = new Map();
  let nextId = 1;

  window.__mgApiReply = (id, status, body) => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    entry.resolve(new Response(body ?? '{}', {
      status: Number(status) || 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }));
  };

  window.__mgApplyInsets = (top, bottom, left, right) => {
    const root = document.documentElement.style;
    root.setProperty('--safe-top', `${Math.max(0, Number(top) || 0)}px`);
    root.setProperty('--safe-bottom', `${Math.max(0, Number(bottom) || 0)}px`);
    root.setProperty('--safe-left', `${Math.max(0, Number(left) || 0)}px`);
    root.setProperty('--safe-right', `${Math.max(0, Number(right) || 0)}px`);
  };

  window.__mgBackPressed = () => {
    // 1. Close modal if open
    const modalBackdrop = document.querySelector('#modal-root .modal-backdrop');
    if (modalBackdrop) {
      modalBackdrop.click();
      return true;
    }
    // 2. If inside a More sub-page, click "< All Tools"
    const allToolsBtn = [...document.querySelectorAll('.subnav button')].find((b) => b.textContent?.includes('All Tools'));
    if (allToolsBtn) {
      allToolsBtn.click();
      return true;
    }
    // 3. Otherwise jump back to Home tab first before exiting app
    const homeTab = document.querySelector('#tabs button[aria-current="page"]');
    if (homeTab && !homeTab.textContent?.includes('Home')) {
      const firstTab = document.querySelector('#tabs button');
      if (firstTab) {
        firstTab.click();
        return true;
      }
    }
    return false;
  };

  window.fetch = (input, init = {}) => {
    const rawUrl = typeof input === 'string' ? input : input?.url ?? '';
    let pathAndQuery = '';
    if (rawUrl.startsWith('/api/')) {
      pathAndQuery = rawUrl;
    } else if (rawUrl.startsWith(location.origin + '/api/')) {
      pathAndQuery = rawUrl.slice(location.origin.length);
    }
    if (!pathAndQuery || !window.AndroidUI?.apiRequest) {
      return nativeFetch(input, init);
    }
    const method = (init.method || 'GET').toUpperCase();
    const body = typeof init.body === 'string' ? init.body : '';
    return new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        resolve(new Response(JSON.stringify({ error: 'Engine starting up…' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }));
      }, 20000);
      pending.set(id, {
        resolve: (res) => { clearTimeout(timer); resolve(res); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      try {
        window.AndroidUI.apiRequest(id, method, pathAndQuery, body);
      } catch (e) {
        clearTimeout(timer);
        pending.delete(id);
        reject(e);
      }
    });
  };
})();
