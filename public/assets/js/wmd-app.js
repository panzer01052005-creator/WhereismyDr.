(function () {
  if (
    typeof window !== 'undefined' &&
    window.location &&
    window.location.protocol === 'http:' &&
    !/^(localhost|127\.0\.0\.1|\[::1\]|::1)$/i.test(window.location.hostname || '')
  ) {
    window.location.replace('https://' + window.location.host + window.location.pathname + window.location.search + window.location.hash);
    return;
  }

  const WMD = {};

  function safeParse(str, fallback) {
    if (!str || str === 'null' || str === 'undefined') return fallback;
    try {
      const parsed = JSON.parse(str);
      return parsed == null ? fallback : parsed;
    } catch {
      return fallback;
    }
  }

  WMD.getTheme = function () {
    return localStorage.getItem('wmd_theme') || 'light';
  };

  WMD.applyTheme = function (theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem('wmd_theme', t);
    const btn = document.getElementById('wmd-theme-toggle');
    if (btn) {
      btn.innerHTML = t === 'dark' ? '☀️' : '🌙';
      btn.setAttribute('aria-label', t === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode');
    }
  };

  WMD.toggleTheme = function () {
    WMD.applyTheme(WMD.getTheme() === 'dark' ? 'light' : 'dark');
  };

  WMD.getButtonSquash = function () {
    try {
      return localStorage.getItem('wmd_btn_squash') !== 'off';
    } catch {
      return true;
    }
  };

  WMD.applyButtonSquash = function (enabled) {
    const on = enabled !== false;
    if (typeof document === 'undefined') return on;
    document.documentElement.setAttribute('data-btn-squash', on ? 'on' : 'off');
    document.querySelectorAll('[data-wmd-squash-switch]').forEach((sw) => {
      sw.classList.toggle('active', on);
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    const stateEl = document.getElementById('s-squash-state');
    if (stateEl) stateEl.textContent = on ? 'On' : 'Off';
    return on;
  };

  WMD.setButtonSquash = function (enabled) {
    const on = enabled !== false;
    try {
      localStorage.setItem('wmd_btn_squash', on ? 'on' : 'off');
    } catch {}
    return WMD.applyButtonSquash(on);
  };

  WMD.toggleButtonSquash = function () {
    return WMD.setButtonSquash(!WMD.getButtonSquash());
  };

  WMD.LOCATION_PRESETS = [
    { city: 'Meerut', area: 'Saket & Shastri Nagar', lat: 28.9845, lng: 77.7064 },
    { city: 'Meerut', area: 'Ganga Nagar & NH-58', lat: 28.9990, lng: 77.7420 },
    { city: 'Delhi NCR', area: 'Hauz Khas & Green Park', lat: 28.5494, lng: 77.2001 },
    { city: 'Bengaluru', area: 'Indiranagar & Koramangala', lat: 12.9716, lng: 77.5946 },
    { city: 'Mumbai', area: 'Bandra West & Khar', lat: 19.0596, lng: 72.8295 }
  ];

  function inferCoords(loc) {
    if (Number.isFinite(Number(loc?.lat)) && Number.isFinite(Number(loc?.lng))) {
      return { lat: Number(loc.lat), lng: Number(loc.lng) };
    }
    const cityKey = String(loc?.city || '').toLowerCase();
    const match = WMD.LOCATION_PRESETS.find((p) => p.city.toLowerCase() === cityKey);
    return match ? { lat: match.lat, lng: match.lng } : { lat: 28.9845, lng: 77.7064 };
  }

  WMD.getLocation = function () {
    const def = { city: 'Meerut', area: 'Saket & Shastri Nagar', lat: 28.9845, lng: 77.7064, mode: 'preset' };
    const loc = safeParse(localStorage.getItem('wmd_location'), def);
    if (!loc || typeof loc !== 'object' || !loc.city) return def;
    const coords = inferCoords(loc);
    return { ...loc, lat: coords.lat, lng: coords.lng };
  };

  WMD.setLocation = function (loc) {
    const coords = inferCoords(loc);
    const normalized = { ...loc, lat: coords.lat, lng: coords.lng };
    localStorage.setItem('wmd_location', JSON.stringify(normalized));
    const el = document.getElementById('wmd-loc-label');
    if (el) el.textContent = `${normalized.city} • ${normalized.area}`;
    window.dispatchEvent(new CustomEvent('wmd:location-changed', { detail: normalized }));
    return normalized;
  };

  WMD.appendGeoParams = function (qs) {
    const loc = WMD.getLocation();
    if (Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
      qs.set('lat', String(loc.lat));
      qs.set('lng', String(loc.lng));
    }
    return qs;
  };

  WMD.detectGpsLocation = function (opts = {}) {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        const msg = opts.unsupportedMessage || 'GPS is not supported in this browser — choose a city manually.';
        if (!opts.silentToast) WMD.toast(msg);
        if (typeof opts.onError === 'function') opts.onError(new Error(msg));
        return reject(new Error(msg));
      }
      const onPosition = async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const accuracy = Math.round(pos.coords.accuracy || 0);
        let loc = WMD.setLocation({
          city: 'GPS Live',
          area: `${lat.toFixed(3)}, ${lng.toFixed(3)}`,
          lat,
          lng,
          accuracy,
          mode: 'gps'
        });
        if (!opts.silentToast) WMD.toast(accuracy ? `GPS locked (±${accuracy}m)` : 'Live GPS location locked');
        try {
          const geo = await WMD.api(`/api/wmd/geocode?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
          if (geo && geo.city) {
            loc = WMD.setLocation({
              city: geo.city,
              area: geo.area || 'Current Area',
              postcode: geo.postcode || '',
              lat,
              lng,
              accuracy,
              mode: 'gps'
            });
          }
        } catch {}
        if (typeof opts.onDone === 'function') opts.onDone(loc);
        resolve(loc);
      };
      const onFailure = (err) => {
        const fallbackHint = opts.fallbackHint || 'pick a city manually';
        const msg = err && err.code === 1
          ? `Location permission denied — allow GPS or ${fallbackHint}.`
          : (err && err.code === 3
            ? `GPS timed out — ${fallbackHint} or retry.`
            : `Could not detect GPS location — ${fallbackHint}.`);
        if (!opts.silentToast) WMD.toast(msg);
        if (typeof opts.onError === 'function') opts.onError(new Error(msg));
        reject(new Error(msg));
      };
      navigator.geolocation.getCurrentPosition(
        onPosition,
        (err) => {
          if (err && (err.code === 2 || err.code === 3)) {
            navigator.geolocation.getCurrentPosition(
              onPosition,
              onFailure,
              { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
            );
            return;
          }
          onFailure(err);
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
      );
    });
  };

  WMD.getCompareList = function () {
    const list = safeParse(localStorage.getItem('wmd_compare'), []);
    return Array.isArray(list) ? list : [];
  };

  WMD.toggleCompare = function (slugOrId, name) {
    const list = WMD.getCompareList();
    const idx = list.indexOf(slugOrId);
    if (idx >= 0) {
      list.splice(idx, 1);
      WMD.toast(`Removed ${name || 'doctor'} from Compare`);
    } else {
      if (list.length >= 3) {
        WMD.toast('Compare supports up to 3 doctors — replacing oldest');
        list.shift();
      }
      list.push(slugOrId);
      WMD.toast(`Added ${name || 'doctor'} to Compare (${list.length}/3)`);
    }
    localStorage.setItem('wmd_compare', JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('wmd:compare-changed', { detail: list }));
    return list;
  };

  WMD.toast = function (msg) {
    document.querySelectorAll('.wmd-toast').forEach((n) => n.remove());
    const t = document.createElement('div');
    t.className = 'wmd-toast';
    t.setAttribute('role', 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  };

  WMD.api = async function (url, opts = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...opts,
      headers: {
        ...(opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.headers || {})
      },
      body: opts.body && !(opts.body instanceof FormData) && typeof opts.body !== 'string'
        ? JSON.stringify(opts.body)
        : opts.body
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || `Request failed (${res.status})`);
    return data;
  };

  WMD.esc = function (str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };

  WMD.statusBadge = function (doc) {
    if (doc.statusMode === 'break') return `<span class="badge badge-amber">☕ On Short Break</span>`;
    if (doc.statusMode === 'full' || doc.statusMode === 'closed') return `<span class="badge badge-closed">Closed Today</span>`;
    if (doc.liveQueueHidden || doc.currentWaitMins == null) return `<span class="badge badge-live">🟢 Open Now</span>`;
    if ((doc.currentWaitMins ?? 12) <= 15) return `<span class="badge badge-live">🟢 ~${doc.currentWaitMins}m wait</span>`;
    return `<span class="badge badge-amber">🟡 ~${doc.currentWaitMins}m wait</span>`;
  };

  WMD.skeletonCards = function (count = 3) {
    return `<div class="grid-3">${Array.from({ length: count }).map(() => `<div class="skeleton skeleton-card"></div>`).join('')}</div>`;
  };

  WMD.emptyState = function (icon, title, desc, ctaText, ctaHref, onResetJs) {
    return `
      <div class="empty-state">
        <div class="empty-state-icon">${icon}</div>
        <h3 style="margin:0 0 6px;font-size:1.15rem">${WMD.esc(title)}</h3>
        <p style="margin:0 auto 18px;max-width:460px;color:var(--ink-muted)">${WMD.esc(desc)}</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
          ${ctaText ? `<a href="${WMD.esc(ctaHref || '/explore')}" class="btn btn-primary">${WMD.esc(ctaText)}</a>` : ''}
          ${onResetJs ? `<button type="button" class="btn btn-outline" onclick="${onResetJs}">Reset Filters</button>` : ''}
        </div>
      </div>`;
  };

  WMD.renderDoctorCard = function (d, options = {}) {
    const compareList = WMD.getCompareList();
    const isCompared = compareList.includes(d.slug) || compareList.includes(d.id);
    const vibes = (d.vibeTags || []).slice(0, 2);
    const bookModeQuery = options.telehealthMode ? '?mode=video' : '';
    return `
      <article class="wmd-card wmd-card-hover doc-card" data-doc-id="${WMD.esc(d.slug)}">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:12px">
            ${WMD.statusBadge(d)}
            <span style="font-size:0.82rem;font-weight:700;color:var(--ink-muted)">⭐ ${WMD.esc(d.ratingAverage)} (${d.ratingCount})</span>
          </div>
          <a href="/doctor/${WMD.esc(d.slug)}" class="doc-card-head">
            <img class="doc-avatar" src="${WMD.esc(d.photo)}" alt="${WMD.esc(d.name)}" loading="lazy">
            <div>
              <h3 style="margin:0;font-size:1.06rem;font-weight:800;line-height:1.2">${WMD.esc(d.name)}</h3>
              <div style="font-size:0.84rem;font-weight:700;color:var(--blue);margin-top:2px">${WMD.esc(d.specialty)} • ${d.experienceYears}y exp</div>
              <div class="doc-meta-row" style="margin-top:4px">
                <span>🏥 ${WMD.esc(d.facility?.name || 'Verified Clinic')}</span>
              </div>
            </div>
          </a>
          <div class="doc-meta-row" style="margin-top:12px">
            <span>📍 ${d.distanceKm} km (${d.etaMins} min ETA)</span>
            <span>•</span>
            <span>${options.telehealthMode ? `📹 Video ₹${d.telehealthFee}` : `💸 Clinic ₹${d.consultationFee}`}</span>
            ${!d.liveQueueHidden && d.queueCount !== undefined
              ? `<span>• Queue: #${d.servingToken} live (${d.queueCount} waiting)</span>`
              : `<a href="/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}" style="color:var(--blue);font-weight:700">• 🔒 Sign in for live queue</a>`}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:12px">
            ${vibes.map((v) => `<span class="vibe-chip">${WMD.esc(v.emoji)} ${WMD.esc(v.label)}</span>`).join('')}
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;padding-top:12px;border-top:1px solid var(--border)">
          <a href="/book/${WMD.esc(d.slug)}${bookModeQuery}" class="btn btn-primary btn-sm" style="flex:1">Quick Book</a>
          <a href="/doctor/${WMD.esc(d.slug)}" class="btn btn-outline btn-sm">Profile</a>
          <button type="button" class="btn btn-outline btn-sm" title="Compare Doctor" aria-label="Compare ${WMD.esc(d.name)}" onclick="WMD.toggleCompare('${WMD.esc(d.slug)}', '${WMD.esc(d.name)}'); this.textContent = WMD.getCompareList().includes('${WMD.esc(d.slug)}') ? '✓ Added' : '⚖️'">${isCompared ? '✓ Added' : '⚖️'}</button>
        </div>
      </article>`;
  };

  // Deterministic lightweight SVG QR Code matrix for Passes/Tickets
  WMD.renderQrSvg = function (payload, size = 160) {
    const n = 21;
    let hash = 2166136261;
    for (let i = 0; i < payload.length; i++) {
      hash ^= payload.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const cells = [];
    const finder = (r, c) =>
      (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
    const inFinderDot = (r, c, fr, fc) => {
      const dr = r - fr, dc = c - fc;
      return dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
    };
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        let on = false;
        if (r < 7 && c < 7) on = inFinderDot(r, c, 0, 0);
        else if (r < 7 && c >= n - 7) on = inFinderDot(r, c, 0, n - 7);
        else if (r >= n - 7 && c < 7) on = inFinderDot(r, c, n - 7, 0);
        else if (!finder(r, c)) {
          const bit = ((hash >>> ((r * n + c) % 24)) ^ (r * 7 + c * 13)) & 1;
          on = Boolean(bit);
        }
        if (on) cells.push(`<rect x="${c}" y="${r}" width="1" height="1" fill="#0B1D3A"/>`);
      }
    }
    return `<svg viewBox="0 0 ${n} ${n}" width="${size}" height="${size}" role="img" aria-label="Booking QR verification pass" style="background:#FFFFFF;padding:10px;border-radius:14px;border:2px solid #D9E4F0">${cells.join('')}</svg>`;
  };

  WMD.downloadIcs = function (title, location, startDateStr, timeSlotStr, desc) {
    const dt = (startDateStr || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//WhereismyDr.//Pass//EN',
      'BEGIN:VEVENT',
      `UID:wmd-${Date.now()}@whereismydr.in`,
      `DTSTAMP:${dt}T090000Z`,
      `DTSTART:${dt}T113000`,
      `DTEND:${dt}T120000`,
      `SUMMARY:${title}`,
      `LOCATION:${location}`,
      `DESCRIPTION:${desc} (${timeSlotStr})`,
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');
    const blob = new Blob([ics], { type: 'text/calendar' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'whereismydr-appointment.ics';
    a.click();
    WMD.toast('Added appointment .ics calendar file');
  };

  WMD.openLocationModal = function () {
    document.querySelectorAll('#wmd-loc-modal').forEach((m) => m.remove());
    const current = WMD.getLocation();
    const presets = WMD.LOCATION_PRESETS;
    const modal = document.createElement('div');
    modal.id = 'wmd-loc-modal';
    modal.className = 'wmd-modal-backdrop';
    modal.innerHTML = `
      <div class="wmd-modal" role="dialog" aria-modal="true" aria-labelledby="loc-modal-title">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
          <h2 id="loc-modal-title" style="margin:0;font-size:1.25rem;font-weight:800">📍 Choose Your Care Radius</h2>
          <button type="button" class="wmd-icon-btn" aria-label="Close" onclick="document.getElementById('wmd-loc-modal').remove()">✕</button>
        </div>
        <button type="button" class="btn btn-primary" style="width:100%;margin-bottom:10px" id="wmd-gps-btn">🎯 Auto-Detect Using Live GPS</button>
        <div style="font-size:0.78rem;color:var(--ink-muted);margin-bottom:12px;text-align:center">
          ${current.mode === 'gps' ? `Active GPS: ${current.lat.toFixed(4)}, ${current.lng.toFixed(4)}${current.accuracy ? ` (±${current.accuracy}m)` : ''}` : 'Uses your device GPS to sort nearby doctors & clinics by real distance.'}
        </div>
        <p style="margin:0 0 10px;font-size:0.84rem;color:var(--ink-muted)">Or pick a neighborhood hub:</p>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${presets.map((p) => `
            <button type="button" class="wmd-pill ${current.area === p.area && current.mode !== 'gps' ? 'active' : ''}" style="justify-content:space-between;padding:12px 14px;border-radius:12px" onclick="WMD.setLocation({city:'${p.city}',area:'${p.area}',lat:${p.lat},lng:${p.lng},mode:'manual'});document.getElementById('wmd-loc-modal').remove();WMD.toast('Location updated to ${p.city} • ${p.area}')">
              <span><strong>${p.city}</strong> — ${p.area}</span>
              <span>✓</span>
            </button>`).join('')}
        </div>
      </div>`;
    document.body.appendChild(modal);
    const gpsBtn = document.getElementById('wmd-gps-btn');
    gpsBtn.onclick = () => {
      gpsBtn.disabled = true;
      gpsBtn.textContent = '📡 Locking GPS signal…';
      WMD.detectGpsLocation({
        onDone: () => modal.remove(),
        onError: () => {
          gpsBtn.disabled = false;
          gpsBtn.textContent = '🎯 Auto-Detect Using Live GPS';
        }
      }).catch(() => {});
    };
  };

  WMD.renderShell = async function (activeNav = '') {
    WMD.applyTheme(WMD.getTheme());
    const loc = WMD.getLocation();
    const p = window.location.pathname;

    const topEl = document.getElementById('wmd-header');
    if (topEl) {
      topEl.innerHTML = `
        <header class="wmd-topbar">
          <div class="wmd-topbar-inner">
            <div class="wmd-topbar-left">
              <a href="/" class="wmd-brand">
                <img src="/assets/whereismydr-mark.png" alt="WhereismyDr. mark" class="wmd-brand-mark">
                <span class="wmd-brand-wordmark">
                  <span class="wmd-brand-title">whereismyDr.</span>
                  <span class="wmd-brand-tagline">TAP • TRACK • FIND YOUR DOC</span>
                </span>
              </a>
              <button type="button" class="wmd-loc-pill" onclick="WMD.openLocationModal()" title="Change City or GPS Radius">
                <span>📍</span>
                <span id="wmd-loc-label" class="wmd-loc-text">${WMD.esc(loc.city)} • ${WMD.esc(loc.area)}</span>
                <span class="hide-mob" style="color:var(--blue);font-weight:800">Change</span>
              </button>
            </div>
            <nav class="wmd-nav-links" aria-label="Primary Navigation">
              <a href="/explore" class="wmd-nav-link ${activeNav === 'explore' || p.startsWith('/explore') ? 'active' : ''}">Explore</a>
              <a href="/symptoms" class="wmd-nav-link ${activeNav === 'symptoms' || p.startsWith('/symptoms') ? 'active' : ''}">Symptoms</a>
              <a href="/telehealth" class="wmd-nav-link ${activeNav === 'telehealth' || p.startsWith('/telehealth') ? 'active' : ''}">Telehealth</a>
              <a href="/clinics" class="wmd-nav-link ${activeNav === 'clinics' || p.startsWith('/clinics') ? 'active' : ''}">Clinics &amp; Labs</a>
              <a href="/for-doctors" class="wmd-nav-link ${p.startsWith('/for-doctors') || p.startsWith('/clinic-dashboard') ? 'active' : ''}">For Clinics</a>
            </nav>
            <div class="wmd-nav-actions">
              <a href="/emergency" class="wmd-urgent-pill" aria-label="24/7 Urgent and Emergency Care">🚨 <span class="hide-mob">24/7 Urgent</span></a>
              <button type="button" id="wmd-theme-toggle" class="wmd-icon-btn" onclick="WMD.toggleTheme()" aria-label="Toggle Dark or Light mode">${WMD.getTheme() === 'dark' ? '☀️' : '🌙'}</button>
              <a href="/login" id="wmd-user-cta" class="wmd-avatar-btn">Sign In</a>
            </div>
          </div>
        </header>`;
    }

    const mobEl = document.getElementById('wmd-mobile-bar');
    if (mobEl) {
      mobEl.innerHTML = `
        <nav class="wmd-mobile-bar" aria-label="Mobile Bottom Navigation">
          <a href="/" class="wmd-mob-tab ${p === '/' ? 'active' : ''}">
            <span class="wmd-mob-icon">🏠</span>
            <span>Home</span>
          </a>
          <a href="/explore" class="wmd-mob-tab ${p.startsWith('/explore') ? 'active' : ''}">
            <span class="wmd-mob-icon">📡</span>
            <span>Radar Map</span>
          </a>
          <a href="/track/active" id="wmd-mob-queue-tab" class="wmd-mob-tab ${p.startsWith('/track') ? 'active' : ''}">
            <span class="wmd-mob-icon">⏱️</span>
            <span>Live Queue</span>
          </a>
          <a href="/dashboard" class="wmd-mob-tab ${p.startsWith('/dashboard') ? 'active' : ''}">
            <span class="wmd-mob-icon">💠</span>
            <span>Hub</span>
          </a>
        </nav>`;
    }

    if (typeof WMD.initNavbarGlide === 'function') {
      WMD.initNavbarGlide();
    }

    const footEl = document.getElementById('wmd-footer');
    if (footEl) {
      footEl.innerHTML = `
        <footer class="wmd-footer">
          <div class="wmd-footer-inner">
            <div>
              <a href="/" class="wmd-brand" style="margin-bottom:10px">
                <img src="/assets/whereismydr-mark.png" alt="WhereismyDr." class="wmd-brand-mark">
                <span class="wmd-brand-wordmark">
                  <span class="wmd-brand-title">whereismyDr.</span>
                  <span class="wmd-brand-tagline">TAP • TRACK • FIND YOUR DOC</span>
                </span>
              </a>
              <p style="color:var(--ink-muted);font-size:0.88rem;max-width:300px;margin:8px 0 0">Live waiting-room visibility, instant token booking &amp; verified vibe reviews across nearby clinics and hospitals.</p>
            </div>
            <div>
              <h3>Find Care</h3>
              <ul>
                <li><a href="/explore">Live Radar Map</a></li>
                <li><a href="/symptoms">Smart Symptom Matcher</a></li>
                <li><a href="/specialties">All Specialties</a></li>
                <li><a href="/clinics">Clinics &amp; Diagnostics</a></li>
                <li><a href="/pharmacies">24/7 Pharmacies</a></li>
                <li><a href="/compare">Compare Doctors</a></li>
              </ul>
            </div>
            <div>
              <h3>Your Hub</h3>
              <ul>
                <li><a href="/track/active">Live Queue Tracker</a></li>
                <li><a href="/dashboard">My Health Hub</a></li>
                <li><a href="/dashboard/appointments">Appointments &amp; History</a></li>
                <li><a href="/dashboard/records">Digital Health Vault</a></li>
                <li><a href="/dashboard/saved">Saved Doctors</a></li>
                <li><a href="/onboarding">Setup Onboarding</a></li>
              </ul>
            </div>
            <div>
              <h3>Partners &amp; Trust</h3>
              <ul>
                <li><a href="/for-doctors">Partner With Us</a></li>
                <li><a href="/partner/register">Clinic Verification Portal</a></li>
                <li><a href="/clinic-dashboard">Receptionist Queue Controller</a></li>
                <li><a href="/provider/dashboard">Provider RBAC Workspace</a></li>
                <li><a href="/admin/dashboard">Super Admin Panel</a></li>
                <li><a href="/help">Help &amp; Support</a></li>
                <li><a href="/about">About &amp; Guidelines</a></li>
                <li><a href="/legal">Privacy, Terms &amp; Disclaimer</a></li>
              </ul>
            </div>
          </div>
        </footer>`;
    }

    // Load live bootstrap status (active queue dot + user avatar + header Log Out control)
    try {
      const boot = await WMD.api('/api/wmd/bootstrap');
      window.WMD_BOOTSTRAP = boot;
      const cta = document.getElementById('wmd-user-cta');
      if (cta && boot.user) {
        const initials = (boot.user.name || 'U').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
        if (boot.user.role === 'admin') cta.href = '/admin/dashboard';
        else if (boot.user.role === 'solo_doctor') cta.href = '/provider/dashboard';
        else if (['doctor', 'facility_admin', 'receptionist'].includes(boot.user.role)) cta.href = '/clinic-dashboard';
        else cta.href = '/dashboard';
        cta.innerHTML = `<span class="wmd-avatar-dot">${WMD.esc(initials)}</span><span>${WMD.esc(boot.user.name.split(' ')[0])}</span>`;

        const actions = cta.parentElement;
        const onLoginPage = p.startsWith('/login') || p.startsWith('/sign-in') || p.startsWith('/signup') || p.startsWith('/patient/login') || p.startsWith('/partner/register') || p.startsWith('/register') || p.startsWith('/provider-registration');
        const hasPageLogout = Boolean(document.querySelector('[data-wmd-logout]'));
        if (!onLoginPage && !hasPageLogout && actions && !document.getElementById('wmd-header-logout')) {
          const outBtn = document.createElement('button');
          outBtn.type = 'button';
          outBtn.id = 'wmd-header-logout';
          outBtn.className = 'wmd-pill btn-logout';
          outBtn.dataset.wmdHoldLogout = '1';
          outBtn.style.cssText = 'padding:6px 10px;font-size:0.78rem';
          outBtn.textContent = 'Log Out';
          outBtn.onclick = () => WMD.logout({ redirectTo: '/login' });
          actions.appendChild(outBtn);
          if (window.WMDHoldLogout) window.WMDHoldLogout.attach(outBtn, () => WMD.logout({ redirectTo: '/login' }));
        }
        if (window.WMDHoldLogout) window.WMDHoldLogout.attachAll(document);
      }
      const qTab = document.getElementById('wmd-mob-queue-tab');
      if (qTab && boot.activeQueue) {
        qTab.href = `/track/${WMD.esc(boot.activeQueue.bookingId)}`;
        if (!qTab.querySelector('.wmd-pulse-dot')) {
          const dot = document.createElement('span');
          dot.className = 'wmd-pulse-dot';
          dot.title = `Live Token #${boot.activeQueue.tokenNo}`;
          qTab.appendChild(dot);
        }
      }
    } catch {
      // Ignore silent bootstrap errors if offline
    }
  };

  WMD.logout = async function (opts = {}) {
    let fetchOk = false;
    try {
      await WMD.api('/api/auth/logout', { method: 'POST' });
      fetchOk = true;
    } catch {}
    const secAttr = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = 'wmd_preview_user=; Path=/; Max-Age=0; SameSite=Lax' + secAttr;
    if (!fetchOk) {
      const dest = opts.redirectTo || '/login?loggedOut=1';
      window.location.href = `/api/auth/logout?next=${encodeURIComponent(dest)}`;
      return;
    }
    const cta = document.getElementById('wmd-user-cta');
    if (cta) {
      cta.href = '/login';
      cta.textContent = 'Sign In';
    }
    const outBtn = document.getElementById('wmd-header-logout');
    if (outBtn) outBtn.remove();
    WMD.toast('Signed out cleanly!');
    if (!opts.stay && opts.redirectTo) {
      window.location.href = opts.redirectTo;
    }
  };

  const prefetchedUrls = new Set();

  function getNavProgressEl() {
    if (typeof document === 'undefined' || !document.body) return null;
    let bar = document.getElementById('wmd-nav-progress');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'wmd-nav-progress';
      bar.className = 'wmd-nav-progress';
      bar.setAttribute('aria-hidden', 'true');
      document.body.prepend(bar);
    }
    return bar;
  }

  function startNavProgress() {
    const bar = getNavProgressEl();
    if (!bar) return;
    bar.classList.remove('done');
    void bar.offsetWidth;
    bar.classList.add('active');
  }

  function resetPageTransition() {
    if (typeof document === 'undefined' || !document.body) return;
    document.body.classList.remove('wmd-page-leaving');
    document.querySelectorAll('.wmd-btn-squash').forEach((el) => el.classList.remove('wmd-btn-squash'));
    const bar = document.getElementById('wmd-nav-progress');
    if (bar && bar.classList.contains('active')) {
      bar.classList.remove('active');
      bar.classList.add('done');
      setTimeout(() => bar.classList.remove('done'), 240);
    }
  }

  function parseSafeNavUrl(href) {
    if (!href) return null;
    try {
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return null;
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      if (url.pathname.startsWith('/api/')) return null;
      return url;
    } catch {
      return null;
    }
  }

  function prefetchUrl(href) {
    if (prefetchedUrls.size >= 24) return;
    const url = parseSafeNavUrl(href);
    if (!url || prefetchedUrls.has(url.href)) return;
    if (url.pathname === window.location.pathname && url.search === window.location.search) return;
    prefetchedUrls.add(url.href);
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = url.href;
    link.as = 'document';
    document.head.appendChild(link);
  }

  WMD.navigate = function (url) {
    const target = parseSafeNavUrl(url);
    if (!target) {
      window.location.href = url;
      return;
    }
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    startNavProgress();
    if (reduced || ('onpagereveal' in window)) {
      window.location.href = target.href;
      return;
    }
    document.body.classList.add('wmd-page-leaving');
    setTimeout(() => { window.location.href = target.href; }, 120);
  };

  function initSmoothTransitions() {
    if (typeof window === 'undefined' || window.__wmdTransitionsBound) return;
    window.__wmdTransitionsBound = true;

    window.addEventListener('pageshow', resetPageTransition);

    const onHint = (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || a.target || a.hasAttribute('download')) return;
      prefetchUrl(a.getAttribute('href'));
    };
    document.addEventListener('pointerenter', onHint, true);
    document.addEventListener('focusin', onHint, true);

    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || a.hasAttribute('download')) return;
      if (a.target && a.target !== '_self') return;
      const url = parseSafeNavUrl(a.getAttribute('href'));
      if (!url) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search && url.hash) return;

      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      startNavProgress();
      if (reduced || ('onpagereveal' in window)) return;

      e.preventDefault();
      document.body.classList.add('wmd-page-leaving');
      setTimeout(() => { window.location.href = url.href; }, 120);
    });
  }

  const SQUASH_SELECTOR = '.btn, .btn-giant-next, .wmd-pill, .wmd-icon-btn, .wmd-avatar-btn, .wmd-loc-pill, .wmd-urgent-pill, .wmd-nav-link, .wmd-mob-tab, .wmd-map-btn, .wmd-preview-tab, .wmd-followup-badge, .wmd-toggle-switch, [data-squash]';
  const squashTimers = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  function triggerButtonSquash(el) {
    if (!el || !WMD.getButtonSquash()) return;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    if (squashTimers && squashTimers.has(el)) {
      clearTimeout(squashTimers.get(el));
    }
    el.classList.remove('wmd-btn-squash');
    void el.offsetWidth;
    el.classList.add('wmd-btn-squash');

    const finish = () => {
      el.classList.remove('wmd-btn-squash');
      if (squashTimers) squashTimers.delete(el);
    };
    el.addEventListener('animationend', finish, { once: true });
    const tid = setTimeout(finish, 380);
    if (squashTimers) squashTimers.set(el, tid);
  }

  function initButtonSquash() {
    if (typeof window === 'undefined' || window.__wmdButtonSquashBound) return;
    window.__wmdButtonSquashBound = true;
    WMD.applyButtonSquash(WMD.getButtonSquash());

    document.addEventListener('click', (e) => {
      const target = e.target && e.target.closest ? e.target.closest(SQUASH_SELECTOR) : null;
      if (target && (!target.dataset || target.dataset.wmdHoldLogout !== '1')) triggerButtonSquash(target);
    });
  }

  const navSyncFns = [];

  function readNavGlideRect(key) {
    try {
      const raw = sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
      if (!raw) return null;
      const rect = JSON.parse(raw);
      if (!rect || !Number.isFinite(rect.width) || rect.width <= 0) return null;
      if (Date.now() - Number(rect.ts || 0) > 4000) return null;
      return rect;
    } catch {
      return null;
    }
  }

  function saveNavGlideRect(key, rect) {
    if (!rect || !Number.isFinite(rect.width) || rect.width <= 0) return;
    try {
      sessionStorage.setItem(key, JSON.stringify({
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        ts: Date.now()
      }));
    } catch {}
  }

  function getItemRect(item) {
    if (!item || !(item.offsetWidth > 0)) return null;
    return {
      left: Number(item.offsetLeft || 0),
      top: Number(item.offsetTop || 0),
      width: Number(item.offsetWidth || 0),
      height: Number(item.offsetHeight || 0)
    };
  }

  function attachNavGlide(cfg) {
    if (typeof document === 'undefined') return null;
    const container = document.querySelector(cfg.containerSel);
    if (!container) return null;

    let glider = container.querySelector('.' + cfg.gliderCls);
    if (!glider) {
      glider = document.createElement('span');
      glider.className = cfg.gliderCls;
      glider.setAttribute('aria-hidden', 'true');
      container.prepend(glider);
    }
    container.classList.add('has-glider');

    let currentRect = null;
    let hoveredItem = null;
    const getActive = () => container.querySelector(cfg.itemSel + '.active');

    function placeRect(rect, instant) {
      if (!rect || !(rect.width > 0)) {
        glider.style.opacity = '0';
        currentRect = null;
        return false;
      }
      const appearing = !currentRect && !instant;
      if (instant || appearing) glider.style.transition = 'none';
      glider.style.width = rect.width + 'px';
      glider.style.height = rect.height + 'px';
      glider.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
      if (appearing) {
        glider.style.opacity = '0';
        void glider.offsetWidth;
        glider.style.transition = '';
        glider.style.opacity = '1';
      } else {
        glider.style.opacity = '1';
        if (instant) {
          void glider.offsetWidth;
          glider.style.transition = '';
        }
      }
      currentRect = rect;
      return true;
    }

    const moveTo = (item, instant) => placeRect(getItemRect(item), instant);

    const prevRect = readNavGlideRect(cfg.storageKey);
    const activeItem = getActive();
    const reduced = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if ((reduced || !('onpagereveal' in window)) && prevRect && activeItem && activeItem.offsetWidth > 0) {
      placeRect(prevRect, true);
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => moveTo(getActive(), false));
      } else {
        moveTo(activeItem, false);
      }
    } else {
      moveTo(activeItem, true);
    }

    if (container.dataset.wmdGlideBound !== '1') {
      container.dataset.wmdGlideBound = '1';

      container.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'touch') return;
        const item = e.target && e.target.closest ? e.target.closest(cfg.itemSel) : null;
        if (item && item !== hoveredItem) {
          hoveredItem = item;
          moveTo(item, false);
        }
      });

      container.addEventListener('focusin', (e) => {
        const item = e.target && e.target.closest ? e.target.closest(cfg.itemSel) : null;
        if (item) {
          hoveredItem = item;
          moveTo(item, false);
        }
      });

      container.addEventListener('mouseleave', () => {
        hoveredItem = null;
        moveTo(getActive(), false);
      });
      container.addEventListener('focusout', (e) => {
        if (!e.relatedTarget || !container.contains(e.relatedTarget)) {
          hoveredItem = null;
          moveTo(getActive(), false);
        }
      });

      container.addEventListener('click', (e) => {
        const item = e.target && e.target.closest ? e.target.closest(cfg.itemSel) : null;
        if (!item) return;
        const fromRect = currentRect || getItemRect(getActive()) || getItemRect(item);
        saveNavGlideRect(cfg.storageKey, fromRect);
        moveTo(item, false);
      });
    }

    return () => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => moveTo(hoveredItem || getActive(), true));
      } else {
        moveTo(hoveredItem || getActive(), true);
      }
    };
  }

  WMD.initNavbarGlide = function () {
    navSyncFns.length = 0;
    const desktopSync = attachNavGlide({
      containerSel: '.wmd-nav-links',
      itemSel: '.wmd-nav-link',
      gliderCls: 'wmd-nav-glider',
      storageKey: 'wmd_nav_glide_prev'
    });
    const mobSync = attachNavGlide({
      containerSel: '.wmd-mobile-bar',
      itemSel: '.wmd-mob-tab',
      gliderCls: 'wmd-mob-glider',
      storageKey: 'wmd_mob_glide_prev'
    });
    if (desktopSync) navSyncFns.push(desktopSync);
    if (mobSync) navSyncFns.push(mobSync);

    if (typeof window !== 'undefined' && !window.__wmdNavGlideResizeBound) {
      window.__wmdNavGlideResizeBound = true;
      window.addEventListener('resize', () => navSyncFns.forEach((fn) => fn()));
      window.addEventListener('pageshow', () => navSyncFns.forEach((fn) => fn()));
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => navSyncFns.forEach((fn) => fn())).catch(() => {});
      }
    }
  };

  initSmoothTransitions();
  initButtonSquash();

  window.WMD = WMD;
  WMD.applyTheme(WMD.getTheme());
  WMD.applyButtonSquash(WMD.getButtonSquash());
})();
