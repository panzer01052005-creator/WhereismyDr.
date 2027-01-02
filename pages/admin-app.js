(function () {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  let toastTimer = null;
  function toast(msg, kind = 'info') {
    let el = document.getElementById('admin-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'admin-toast';
      el.className = 'admin-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.className = `admin-toast show ${kind === 'err' ? 'err' : kind === 'ok' ? 'ok' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'admin-toast'; }, 3200);
  }

  function showAuthBanner(message) {
    const content = document.querySelector('.content');
    if (!content) return;
    let banner = document.getElementById('admin-auth-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'admin-auth-banner';
      banner.className = 'auth-banner';
      content.prepend(banner);
    }
    banner.innerHTML = `
      <div><strong>Admin access required</strong><div style="font-size:13px">${esc(message || 'Sign in with the Super Admin account to manage platform records.')}</div></div>
      <a class="btn primary sm" href="/admin/login">Sign In as Super Admin →</a>`;
  }

  async function api(url, opts = {}) {
    const headers = Object.assign({}, opts.headers || {});
    const init = {
      method: opts.method || 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers
    };
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    const res = await fetch(url, init);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) {
      showAuthBanner(data.message || data.error || 'Please sign in with an admin account.');
      const err = new Error(data.message || data.error || 'Admin sign in required.');
      err.status = res.status;
      throw err;
    }
    if (!res.ok) {
      throw new Error(data.message || data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  async function logout() {
    let ok = false;
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      ok = true;
    } catch {}
    document.cookie = 'wmd_preview_user=; Path=/; Max-Age=0; SameSite=Lax';
    if (!ok) {
      window.location.href = '/api/auth/logout?next=/admin/login?loggedOut=1';
      return;
    }
    window.location.href = '/admin/login?loggedOut=1';
  }

  function closeModal() {
    const dlg = document.getElementById('admin-dialog');
    if (dlg) {
      if (typeof dlg.close === 'function' && dlg.open) dlg.close();
      dlg.remove();
    }
  }

  function openModal({ title, bodyHtml, actions = [], onOpen }) {
    closeModal();
    const dlg = document.createElement('dialog');
    dlg.id = 'admin-dialog';
    dlg.className = 'admin-dialog';
    const actHtml = actions.map((a, i) => `<button type="button" class="btn ${esc(a.cls || '')}" data-act-idx="${i}">${esc(a.label)}</button>`).join('');
    dlg.innerHTML = `
      <div class="dialog-head">
        <h2>${esc(title)}</h2>
        <button type="button" class="btn sm" id="admin-dlg-close" aria-label="Close">✕</button>
      </div>
      <div id="admin-dlg-body">${bodyHtml}</div>
      ${actions.length ? `<div class="dialog-actions">${actHtml}</div>` : ''}`;
    document.body.appendChild(dlg);
    dlg.querySelector('#admin-dlg-close').onclick = closeModal;
    dlg.addEventListener('click', (e) => { if (e.target === dlg) closeModal(); });
    actions.forEach((a, i) => {
      const btn = dlg.querySelector(`[data-act-idx="${i}"]`);
      if (btn) btn.onclick = async () => {
        btn.disabled = true;
        try {
          const keep = await a.onClick(dlg);
          if (keep !== false) closeModal();
        } catch (err) {
          toast(err.message || 'Action failed', 'err');
        } finally {
          btn.disabled = false;
        }
      };
    });
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
    if (typeof onOpen === 'function') onOpen(dlg);
    return dlg;
  }

  function statusBadge(status, verified) {
    const s = String(status || '').toLowerCase();
    if (s === 'suspended' || s === 'rejected') return `<span class="badge danger">${esc(s)}</span>`;
    if (s === 'hidden') return '<span class="badge muted">hidden</span>';
    if (s === 'flagged') return '<span class="badge pending">flagged</span>';
    if (s === 'reupload') return '<span class="badge info">re-uploaded</span>';
    if (s === 'pending' || (verified === false && s !== 'approved' && s !== 'active')) return `<span class="badge pending">${esc(s || 'pending')}</span>`;
    if (s === 'approved' || s === 'active' || s === 'visible' || verified === true) return `<span class="badge">${esc(s || 'active')}</span>`;
    return `<span class="badge muted">${esc(s || 'unknown')}</span>`;
  }

  function fmtDate(val) {
    if (!val) return '';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function renderPendingBadge(count) {
    const link = document.querySelector('.sidebar nav a[href*="verifications"]');
    if (!link) return;
    let b = link.querySelector('.badge');
    if (count > 0) {
      if (!b) {
        b = document.createElement('span');
        b.className = 'badge pending';
        link.appendChild(document.createTextNode(' '));
        link.appendChild(b);
      }
      b.textContent = String(count);
    } else if (b) {
      b.remove();
    }
  }

  async function initShell(opts = {}) {
    const { onSearch, activeNav } = opts;
    const brand = document.querySelector('.sidebar .brand');
    if (brand) brand.href = '/';

    document.querySelectorAll('.sidebar nav a').forEach((a) => {
      const href = a.getAttribute('href') || '';
      if (href.includes('/api/auth/logout')) {
        a.classList.add('logout-link');
        a.onclick = (e) => { e.preventDefault(); logout(); };
        if (window.WMDHoldLogout) window.WMDHoldLogout.attach(a, logout);
      } else if (activeNav && href.includes(activeNav)) {
        a.classList.add('active');
      }
    });

    const headerBtn = document.querySelector('.admin-bar button');
    if (headerBtn && /log\s*out/i.test(headerBtn.textContent || '')) {
      headerBtn.onclick = logout;
      if (window.WMDHoldLogout) window.WMDHoldLogout.attach(headerBtn, logout);
    }

    const searchInput = document.querySelector('.admin-bar input');
    if (searchInput && typeof onSearch === 'function') {
      searchInput.addEventListener('input', () => onSearch(searchInput.value.trim().toLowerCase()));
    }

    const roleSpan = document.querySelector('.admin-bar > div > span');
    try {
      const boot = await fetch('/api/wmd/bootstrap', { credentials: 'include', cache: 'no-store' }).then((r) => r.ok ? r.json() : null).catch(() => null);
      if (boot?.user && roleSpan) roleSpan.textContent = boot.user.name || 'Super Admin';
    } catch {}

    try {
      const dash = await api('/api/admin/dashboard');
      renderPendingBadge(dash.pendingVerifications || 0);
      if (dash.previewMode && roleSpan && !document.getElementById('admin-preview-pill')) {
        const pill = document.createElement('span');
        pill.id = 'admin-preview-pill';
        pill.className = 'preview-pill';
        pill.textContent = 'Preview Mode';
        pill.title = 'In-memory preview store (set MONGODB_URI in Vercel to persist in MongoDB)';
        roleSpan.parentElement.prepend(pill);
      }
      return dash;
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) {
        window.location.href = '/admin/login?required=1';
      }
      return null;
    }
  }

  window.WMDAdmin = { esc, api, toast, logout, openModal, closeModal, statusBadge, fmtDate, renderPendingBadge, initShell };
})();
