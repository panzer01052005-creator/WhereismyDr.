(function () {
  if (typeof window === 'undefined' || window.WMDHoldLogout) return;

  const HOLD_MS = 1100;
  const LOGOUT_TEXT_RE = /^(?:[^\w]*\s*)?(?:log\s*out|sign\s*out)$/i;
  const STYLE_ID = 'wmd-hold-logout-style';

  const CSS = `
.wmd-hold-btn {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1), background-color 0.16s, color 0.16s, border-color 0.16s, box-shadow 0.2s;
}
.wmd-hold-btn::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: linear-gradient(90deg, #DC2626 0%, #EF4444 100%);
  transform-origin: left center;
  transform: scaleX(0);
  opacity: 0;
  pointer-events: none;
}
.wmd-hold-btn.wmd-hold-active {
  background: #7F1D1D !important;
  border-color: #DC2626 !important;
  color: #FFFFFF !important;
  box-shadow: 0 6px 18px rgba(220, 38, 38, 0.34);
  transform: scaleX(0.99) scaleY(0.96);
}
.wmd-hold-btn.wmd-hold-active::before {
  opacity: 1;
  transform: scaleX(1);
  transition: transform var(--wmd-hold-ms, 1100ms) linear, opacity 0.08s ease;
}
.wmd-hold-btn.wmd-hold-confirmed {
  background: #991B1B !important;
  border-color: #EF4444 !important;
  color: #FFFFFF !important;
}
.wmd-hold-btn.wmd-hold-confirmed::before {
  opacity: 1;
  transform: scaleX(1);
}
@keyframes wmdHoldNudge {
  0%, 100% { transform: translateX(0); }
  25% { transform: translateX(-3px); }
  55% { transform: translateX(3px); }
  80% { transform: translateX(-2px); }
}
.wmd-hold-btn.wmd-hold-nudge {
  animation: wmdHoldNudge 0.24s ease;
}
.wmd-hold-toast {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 9999;
  padding: 10px 16px;
  border-radius: 999px;
  background: #0B1D3A;
  color: #FFFFFF;
  font-family: inherit;
  font-size: 0.84rem;
  font-weight: 700;
  box-shadow: 0 12px 28px rgba(11, 29, 58, 0.32);
  pointer-events: none;
}
@media (prefers-reduced-motion: reduce) {
  .wmd-hold-btn,
  .wmd-hold-btn.wmd-hold-nudge {
    animation: none !important;
    transition: none !important;
  }
}
`;

  function ensureStyle() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  function showHint(msg) {
    if (window.WMD && typeof window.WMD.toast === 'function') {
      window.WMD.toast(msg);
      return;
    }
    if (window.WMDAdmin && typeof window.WMDAdmin.toast === 'function') {
      window.WMDAdmin.toast(msg, 'err');
      return;
    }
    if (typeof document === 'undefined' || !document.body) return;
    document.querySelectorAll('#wmd-hold-toast').forEach((n) => n.remove());
    const toast = document.createElement('div');
    toast.id = 'wmd-hold-toast';
    toast.className = 'wmd-hold-toast';
    toast.setAttribute('role', 'status');
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2400);
  }

  function looksLikeLogout(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.id === 'logoutAll') return false;
    if (el.hasAttribute('data-wmd-logout') || el.hasAttribute('data-wmd-hold-logout')) return true;
    if (el.classList.contains('btn-logout') || el.classList.contains('logout-link')) return true;
    if (['wmd-header-logout', 'ca-logout-btn', 'cd-logout-btn', 's-logout-btn', 'logout-top', 'logout', 'signout-btn'].includes(el.id)) return true;
    const href = (el.getAttribute && el.getAttribute('href')) || '';
    if (href.includes('/auth/logout')) return true;
    const onclickAttr = (el.getAttribute && el.getAttribute('onclick')) || '';
    if (/logout\s*\(|\/auth\/logout/i.test(onclickAttr)) return true;
    const txt = (el.textContent || '').trim();
    if ((el.tagName === 'BUTTON' || el.tagName === 'A') && LOGOUT_TEXT_RE.test(txt)) return true;
    return false;
  }

  function attach(el, onConfirm, opts = {}) {
    if (!el || el.dataset.wmdHoldBound === '1') return el;
    ensureStyle();

    const duration = Number(opts.durationMs) > 0 ? Number(opts.durationMs) : HOLD_MS;
    el.dataset.wmdHoldBound = '1';
    el.dataset.wmdHoldLogout = '1';
    el.classList.add('wmd-hold-btn');
    el.style.setProperty('--wmd-hold-ms', duration + 'ms');

    if (!el.getAttribute('title')) {
      el.setAttribute('title', 'Press and hold for 1s to confirm log out');
    }

    const origHtml = el.innerHTML;
    const origAriaLabel = el.getAttribute('aria-label');
    let timer = null;
    let nudgeTimer = null;
    let holding = false;
    let completed = false;
    let blockNextClickHint = false;
    let trailingTimer = null;

    function restoreVisual() {
      el.classList.remove('wmd-hold-active', 'wmd-hold-confirmed');
      el.innerHTML = origHtml;
      if (origAriaLabel) el.setAttribute('aria-label', origAriaLabel);
      else el.removeAttribute('aria-label');
    }

    function nudge() {
      clearTimeout(nudgeTimer);
      el.classList.remove('wmd-hold-nudge');
      void el.offsetWidth;
      el.classList.add('wmd-hold-nudge');
      nudgeTimer = setTimeout(() => el.classList.remove('wmd-hold-nudge'), 260);
    }

    function cancelHold(showPrompt) {
      if (!holding && !timer) return;
      clearTimeout(timer);
      timer = null;
      holding = false;
      if (!completed) {
        restoreVisual();
        if (showPrompt) {
          blockNextClickHint = true;
          nudge();
          showHint('Press and hold Log Out for 1s to confirm');
          setTimeout(() => { blockNextClickHint = false; }, 160);
        }
      }
    }

    function finishHold() {
      if (!holding) return;
      clearTimeout(timer);
      clearTimeout(trailingTimer);
      timer = null;
      holding = false;
      completed = true;
      el.dataset.wmdHoldDone = '1';
      trailingTimer = setTimeout(() => { delete el.dataset.wmdHoldDone; }, 1800);
      el.classList.remove('wmd-hold-active');
      el.classList.add('wmd-hold-confirmed');
      el.textContent = 'Logging out…';

      if (typeof onConfirm === 'function') {
        try {
          onConfirm(el);
        } finally {
          setTimeout(() => {
            completed = false;
            restoreVisual();
          }, 1500);
        }
        return;
      }

      el.dataset.wmdHoldReady = '1';
      try {
        el.click();
      } finally {
        delete el.dataset.wmdHoldReady;
        setTimeout(() => {
          completed = false;
          restoreVisual();
        }, 1500);
      }
    }

    function startHold() {
      if (holding || completed || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
      clearTimeout(trailingTimer);
      delete el.dataset.wmdHoldDone;
      holding = true;
      completed = false;
      el.classList.remove('wmd-hold-nudge', 'wmd-hold-confirmed');
      el.textContent = 'Hold…';
      el.setAttribute('aria-label', 'Keep holding to confirm log out');
      void el.offsetWidth;
      el.classList.add('wmd-hold-active');
      timer = setTimeout(finishHold, duration);
    }

    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      startHold();
    });
    el.addEventListener('pointerup', () => cancelHold(!completed));
    el.addEventListener('pointercancel', () => cancelHold(false));
    el.addEventListener('pointerleave', () => cancelHold(false));

    el.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!e.repeat) startHold();
      }
    });
    el.addEventListener('keyup', (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && !completed) {
        cancelHold(true);
      }
    });
    el.addEventListener('blur', () => cancelHold(false));

    el._wmdOnCancelHint = () => {
      if (!blockNextClickHint) {
        nudge();
        showHint('Press and hold Log Out for 1s to confirm');
      }
    };

    return el;
  }

  function attachAll(root) {
    if (typeof document === 'undefined') return;
    ensureStyle();
    const scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll('button, a').forEach((el) => {
      if (looksLikeLogout(el)) attach(el);
    });
  }

  function bindDocumentGuard() {
    if (typeof window === 'undefined' || typeof document === 'undefined' || window.__wmdHoldLogoutGuard) return;
    window.__wmdHoldLogoutGuard = true;
    ensureStyle();

    document.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-wmd-hold-logout]') : null;
      if (!btn) return;
      if (btn.dataset.wmdHoldReady === '1') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (btn.dataset.wmdHoldDone === '1') {
        delete btn.dataset.wmdHoldDone;
        return;
      }
      if (typeof btn._wmdOnCancelHint === 'function') btn._wmdOnCancelHint();
    }, true);

    const startScan = () => {
      attachAll(document);
      if (typeof MutationObserver === 'function' && document.body) {
        const mo = new MutationObserver((mutations) => {
          for (const m of mutations) {
            for (const node of m.addedNodes) {
              if (node && node.nodeType === 1) {
                if (looksLikeLogout(node)) attach(node);
                if (node.querySelectorAll) attachAll(node);
              }
            }
          }
        });
        mo.observe(document.body, { childList: true, subtree: true });
      }
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startScan);
    } else {
      startScan();
    }
  }

  bindDocumentGuard();

  window.WMDHoldLogout = {
    HOLD_MS,
    attach,
    attachAll,
    looksLikeLogout,
    bindDocumentGuard
  };
})();
