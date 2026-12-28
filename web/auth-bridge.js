(() => {
  const AUTH_URL = '/auth.html';
  const ACCOUNT_URL = '/account.html';

  async function getMe() {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (!res.ok) return null;
      const data = await res.json();
      return data.user || null;
    } catch {
      return null;
    }
  }

  function isLoginText(text) {
    const t = (text || '').replace(/\s+/g, ' ').trim().toLowerCase();
    return t === 'войти' || t === 'авторизациявойти' || t === 'login' || t.includes('авторизация');
  }

  function findLoginTargets() {
    const candidates = Array.from(document.querySelectorAll('a, button, div, span'));
    return candidates.filter((el) => {
      if (el.dataset.authBridgeBound === '1') return false;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) return false;
      if (text.length > 40) return false;
      return isLoginText(text);
    });
  }

  function wireLoggedOut() {
    for (const el of findLoginTargets()) {
      el.dataset.authBridgeBound = '1';
      el.style.cursor = 'pointer';
      el.addEventListener('click', (e) => {
        // Let our real auth page handle it.
        e.preventDefault();
        e.stopPropagation();
        window.location.href = AUTH_URL;
      }, true);
      if (el.tagName === 'A') el.setAttribute('href', AUTH_URL);
    }
  }

  function wireLoggedIn(user) {
    for (const el of findLoginTargets()) {
      el.dataset.authBridgeBound = '1';
      el.style.cursor = 'pointer';
      const label = user.email.length > 22 ? user.email.slice(0, 20) + '…' : user.email;
      // Replace only simple text nodes to avoid breaking icons/SVGs.
      if (el.children.length === 0) {
        el.textContent = label;
      } else {
        // For compound elements, append/adjust a small label if possible.
        const textNodes = Array.from(el.childNodes).filter(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
        if (textNodes.length) {
          textNodes.forEach(n => { n.textContent = ' ' + label + ' '; });
        }
      }
      el.title = user.email;
      el.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.location.href = ACCOUNT_URL;
      }, true);
      if (el.tagName === 'A') el.setAttribute('href', ACCOUNT_URL);
    }
  }

  async function run() {
    const user = await getMe();
    const apply = () => (user ? wireLoggedIn(user) : wireLoggedOut());
    apply();
    // SPA may re-render; observe briefly.
    const obs = new MutationObserver(() => apply());
    obs.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => obs.disconnect(), 15000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
})();
