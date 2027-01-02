'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');

const ROOT = path.resolve(__dirname, '..');
const previewRouter = require('../server/wmd-preview');
const aiRouter = require('../server/ai-routes');

function createTestServer() {
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use(express.static(path.join(ROOT, 'public')));
  app.use('/assets', express.static(path.join(ROOT, 'assets')));
  app.use('/api/ai', aiRouter);
  app.use('/api', previewRouter);

  const sitePage = (file) => (_req, res) => res.sendFile(path.join(ROOT, 'site', file));
  const pages = {
    '/': 'home.html',
    '/explore': 'explore.html',
    '/symptoms': 'symptoms.html',
    '/specialties': 'specialties.html',
    '/specialties/:slug': 'specialties.html',
    '/clinics': 'clinics.html',
    '/telehealth': 'telehealth.html',
    '/doctor/:id': 'doctor.html',
    '/clinic/:id': 'clinic.html',
    '/book/:doctorId': 'book.html',
    '/booking/confirmed': 'booking-confirmed.html',
    '/booking/confirmed/:id': 'booking-confirmed.html',
    '/track': 'track.html',
    '/track/:bookingId': 'track.html',
    '/emergency': 'emergency.html',
    '/pharmacies': 'pharmacies.html',
    '/compare': 'compare.html',
    '/dashboard': 'dashboard.html',
    '/dashboard/appointments': 'appointments.html',
    '/dashboard/saved': 'saved.html',
    '/dashboard/records': 'records.html',
    '/dashboard/settings': 'settings.html',
    '/review': 'review.html',
    '/review/:bookingId': 'review.html',
    '/login': 'login.html',
    '/signup': 'login.html',
    '/onboarding': 'onboarding.html',
    '/for-doctors': 'for-doctors.html',
    '/partner/register': 'partner-register.html',
    '/clinic-dashboard': 'clinic-dashboard.html',
    '/clinic-dashboard/analytics': 'clinic-analytics.html',
    '/help': 'help.html',
    '/about': 'about.html',
    '/legal': 'legal.html'
  };
  for (const [routePath, fileName] of Object.entries(pages)) {
    app.get(routePath, sitePage(fileName));
  }
  return app;
}

class CookieClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
  }

  _updateCookies(res) {
    const setCookies = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [];
    for (const raw of setCookies) {
      const [pair] = String(raw).split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const k = pair.slice(0, eq).trim();
        const v = pair.slice(eq + 1).trim();
        if (!v || /max-age=0/i.test(raw)) this.cookies.delete(k);
        else this.cookies.set(k, v);
      }
    }
  }

  async req(urlPath, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (this.cookies.size) {
      headers.Cookie = Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
    }
    let body = opts.body;
    if (body && typeof body === 'object' && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method: opts.method || 'GET',
      headers,
      body
    });
    this._updateCookies(res);
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, headers: res.headers, data };
  }
}

test('client JS and CSS helpers stay synced and all site HTML inline scripts parse cleanly', () => {
  const pubJs = fs.readFileSync(path.join(ROOT, 'public/assets/js/wmd-app.js'));
  const rootJs = fs.readFileSync(path.join(ROOT, 'assets/js/wmd-app.js'));
  assert.equal(pubJs.equals(rootJs), true, 'public/assets/js/wmd-app.js and assets/js/wmd-app.js must stay synchronized');
  assert.match(pubJs.toString('utf8'), /initSmoothTransitions/);
  assert.match(pubJs.toString('utf8'), /initButtonSquash/);
  assert.match(pubJs.toString('utf8'), /toggleButtonSquash/);
  assert.match(pubJs.toString('utf8'), /initNavbarGlide/);
  new vm.Script(pubJs.toString('utf8'), { filename: 'wmd-app.js' });

  const pubCss = fs.readFileSync(path.join(ROOT, 'public/assets/css/wmd.css'));
  const rootCss = fs.readFileSync(path.join(ROOT, 'assets/css/wmd.css'));
  assert.equal(pubCss.equals(rootCss), true, 'public/assets/css/wmd.css and assets/css/wmd.css must stay synchronized');
  assert.match(pubCss.toString('utf8'), /@view-transition/);
  assert.match(pubCss.toString('utf8'), /\.wmd-nav-progress/);
  assert.match(pubCss.toString('utf8'), /@keyframes wmdBtnSquash/);
  assert.match(pubCss.toString('utf8'), /\.wmd-toggle-switch/);
  assert.match(pubCss.toString('utf8'), /\.wmd-nav-glider/);
  assert.match(pubCss.toString('utf8'), /\.wmd-mob-glider/);
  assert.match(pubCss.toString('utf8'), /view-transition-name: wmd-nav-glider/);
  const reducedBlock = pubCss.toString('utf8').split('@media (prefers-reduced-motion: reduce)')[1] || '';
  assert.doesNotMatch(reducedBlock, /wmd-nav-glider|wmd-mob-glider|transform:\s*none/, 'prefers-reduced-motion must not zero out positioning transform on navbar gliders or toggle thumb');

  const legacyCss = fs.readFileSync(path.join(ROOT, 'pages/wmd-pages.css'), 'utf8');
  assert.match(legacyCss, /scaleX\(1\.04\) scaleY\(\.89\)/);

  const settingsHtml = fs.readFileSync(path.join(ROOT, 'site/settings.html'), 'utf8');
  assert.match(settingsHtml, /id="s-squash-toggle"/);
  assert.match(settingsHtml, /WMD\.toggleButtonSquash/);

  // Verify button squash toggle state & click class trigger in a lightweight DOM sandbox
  const attrs = {};
  const store = new Map();
  const docListeners = {};
  const makeEl = () => {
    const cls = new Set();
    return {
      disabled: false,
      offsetWidth: 42,
      classList: {
        add: (c) => cls.add(c),
        remove: (c) => cls.delete(c),
        toggle: (c, force) => (force ? cls.add(c) : cls.delete(c)),
        contains: (c) => cls.has(c)
      },
      setAttribute: () => {},
      getAttribute: () => null,
      hasAttribute: () => false,
      addEventListener: () => {},
      closest: () => null
    };
  };
  const fakeBtn = makeEl();
  fakeBtn.closest = (sel) => (sel && sel.includes('.btn') ? fakeBtn : null);
  const fakeDoc = {
    documentElement: {
      setAttribute: (k, v) => { attrs[k] = v; }
    },
    addEventListener: (ev, fn) => {
      docListeners[ev] = docListeners[ev] || [];
      docListeners[ev].push(fn);
    },
    querySelectorAll: () => [],
    getElementById: () => null
  };
  const ctx = {
    window: {
      location: { protocol: 'https:', hostname: 'whereismydr.vercel.app', pathname: '/', search: '', hash: '', href: 'https://whereismydr.vercel.app/' },
      matchMedia: () => ({ matches: false }),
      addEventListener: () => {}
    },
    document: fakeDoc,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); }
    },
    URL,
    setTimeout,
    clearTimeout
  };
  ctx.window.document = fakeDoc;
  ctx.window.localStorage = ctx.localStorage;
  vm.runInNewContext(pubJs.toString('utf8'), ctx);
  assert.equal(ctx.window.WMD.getButtonSquash(), true);
  assert.equal(attrs['data-btn-squash'], 'on');
  for (const fn of (docListeners.click || [])) fn({ target: fakeBtn, defaultPrevented: false, button: 0 });
  assert.equal(fakeBtn.classList.contains('wmd-btn-squash'), true);
  assert.equal(ctx.window.WMD.toggleButtonSquash(), false);
  assert.equal(attrs['data-btn-squash'], 'off');
  assert.equal(ctx.window.WMD.toggleButtonSquash(), true);
  assert.equal(attrs['data-btn-squash'], 'on');

  const siteFiles = fs.readdirSync(path.join(ROOT, 'site')).filter((f) => f.endsWith('.html'));
  assert.ok(siteFiles.length >= 29);
  for (const file of siteFiles) {
    const html = fs.readFileSync(path.join(ROOT, 'site', file), 'utf8');
    assert.match(html, /hold-logout\.js/, `site/${file} should load hold-logout.js`);
    const re = /<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(html))) {
      new vm.Script(m[1], { filename: `site/${file}` });
    }
  }

  const pubHold = fs.readFileSync(path.join(ROOT, 'public/assets/js/hold-logout.js'));
  const rootHold = fs.readFileSync(path.join(ROOT, 'assets/js/hold-logout.js'));
  assert.equal(pubHold.equals(rootHold), true, 'public/assets/js/hold-logout.js and assets/js/hold-logout.js must stay synchronized');
  new vm.Script(pubHold.toString('utf8'), { filename: 'hold-logout.js' });
  assert.match(fs.readFileSync(path.join(ROOT, 'pages/admin-dashboard.html'), 'utf8'), /hold-logout\.js/);
  assert.match(fs.readFileSync(path.join(ROOT, 'pages/WhereismyDr. provider overview.html'), 'utf8'), /hold-logout\.js/);
});

test('hold-to-confirm logout blocks quick clicks and triggers only after full hold', async () => {
  const holdSrc = fs.readFileSync(path.join(ROOT, 'public/assets/js/hold-logout.js'), 'utf8');
  const captureClickHandlers = [];
  let logoutCalls = 0;

  const makeMockBtn = (id, label) => {
    const cls = new Set();
    const listeners = {};
    const attrMap = new Map();
    const btn = {
      id,
      tagName: 'BUTTON',
      nodeType: 1,
      disabled: false,
      offsetWidth: 80,
      dataset: {},
      style: { setProperty: () => {} },
      _html: label,
      get innerHTML() { return this._html; },
      set innerHTML(v) { this._html = String(v); },
      get textContent() { return this._html; },
      set textContent(v) { this._html = String(v); },
      classList: {
        add: (...names) => names.forEach((n) => cls.add(n)),
        remove: (...names) => names.forEach((n) => cls.delete(n)),
        contains: (n) => cls.has(n)
      },
      setAttribute: (k, v) => attrMap.set(k, String(v)),
      getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
      hasAttribute: (k) => attrMap.has(k),
      removeAttribute: (k) => attrMap.delete(k),
      addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
      closest: (sel) => (sel === '[data-wmd-hold-logout]' && btn.dataset.wmdHoldLogout === '1' ? btn : null),
      click: () => {
        let stopped = false;
        const ev = {
          target: btn,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopImmediatePropagation() { stopped = true; }
        };
        for (const fn of captureClickHandlers) fn(ev);
        if (!stopped && !ev.defaultPrevented) logoutCalls += 1;
      },
      emit: (evName, payload = {}) => {
        for (const fn of (listeners[evName] || [])) fn({ preventDefault: () => {}, ...payload });
      }
    };
    return btn;
  };

  const fakeDoc = {
    readyState: 'complete',
    head: null,
    body: null,
    addEventListener: (ev, fn, useCapture) => {
      if (ev === 'click' && useCapture) captureClickHandlers.push(fn);
    },
    querySelectorAll: () => [],
    getElementById: () => null
  };
  const toastMsgs = [];
  const ctx = {
    window: {
      WMD: { toast: (m) => toastMsgs.push(m) },
      document: fakeDoc
    },
    document: fakeDoc,
    setTimeout,
    clearTimeout
  };
  ctx.window.document = fakeDoc;
  vm.runInNewContext(holdSrc, ctx);

  const btn = makeMockBtn('cd-logout-btn', '🚪 Log Out');
  ctx.window.WMDHoldLogout.attach(btn, null, { durationMs: 45 });
  assert.equal(btn.dataset.wmdHoldLogout, '1');
  assert.equal(btn.classList.contains('wmd-hold-btn'), true);

  // Quick click or early release before 45ms must NOT log out
  btn.emit('pointerdown', { pointerType: 'mouse', button: 0 });
  assert.equal(btn.classList.contains('wmd-hold-active'), true);
  assert.equal(btn.textContent, 'Hold…');
  await new Promise((r) => setTimeout(r, 15));
  btn.emit('pointerup');
  btn.click();
  assert.equal(logoutCalls, 0);
  assert.equal(btn.classList.contains('wmd-hold-active'), false);
  assert.equal(btn.textContent, '🚪 Log Out');
  assert.ok(toastMsgs.some((m) => /hold/i.test(m)));

  // Holding past 45ms triggers logout once, and trailing pointerup+click must NOT double-fire
  btn.emit('pointerdown', { pointerType: 'mouse', button: 0 });
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(logoutCalls, 1);
  assert.equal(btn.classList.contains('wmd-hold-confirmed'), true);
  btn.emit('pointerup');
  btn.click();
  assert.equal(logoutCalls, 1);
});

test('navbar glider tracks active, hover, and cross-page tab coordinates', () => {
  const pubJs = fs.readFileSync(path.join(ROOT, 'public/assets/js/wmd-app.js'), 'utf8');
  const sess = new Map();
  const store = new Map();
  let glider = null;
  let rafCb = null;

  const makeNavItem = (cls, left, width, active) => {
    const itemCls = new Set(['wmd-nav-link']);
    if (active) itemCls.add('active');
    return {
      offsetLeft: left,
      offsetTop: 2,
      offsetWidth: width,
      offsetHeight: 34,
      classList: { contains: (c) => itemCls.has(c) },
      closest: (sel) => (sel === '.wmd-nav-link' ? undefined : null),
      label: cls
    };
  };
  const exploreLink = makeNavItem('explore', 4, 72, true);
  exploreLink.closest = (sel) => (sel === '.wmd-nav-link' ? exploreLink : null);
  const symptomsLink = makeNavItem('symptoms', 80, 92, false);
  symptomsLink.closest = (sel) => (sel === '.wmd-nav-link' ? symptomsLink : null);

  const navListeners = {};
  const navCls = new Set();
  const navContainer = {
    dataset: {},
    prepend: (el) => { glider = el; },
    classList: { add: (c) => navCls.add(c), contains: (c) => navCls.has(c) },
    querySelector: (sel) => {
      if (sel === '.wmd-nav-glider') return glider;
      if (sel === '.wmd-nav-link.active') return exploreLink;
      return null;
    },
    addEventListener: (ev, fn) => { (navListeners[ev] = navListeners[ev] || []).push(fn); },
    contains: (node) => node === exploreLink || node === symptomsLink
  };

  const doc = {
    documentElement: { setAttribute: () => {} },
    createElement: () => ({ style: {}, setAttribute: () => {}, offsetWidth: 10 }),
    addEventListener: () => {},
    querySelector: (sel) => (sel === '.wmd-nav-links' ? navContainer : null),
    querySelectorAll: () => [],
    getElementById: () => null,
    fonts: null
  };
  const ctx = {
    window: {
      location: { protocol: 'https:', hostname: 'whereismydr.vercel.app', pathname: '/explore', search: '', hash: '', href: 'https://whereismydr.vercel.app/explore' },
      matchMedia: () => ({ matches: false }),
      addEventListener: () => {},
      document: doc
    },
    document: doc,
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) },
    sessionStorage: {
      getItem: (k) => (sess.has(k) ? sess.get(k) : null),
      setItem: (k, v) => sess.set(k, v),
      removeItem: (k) => sess.delete(k)
    },
    requestAnimationFrame: (fn) => { rafCb = fn; },
    URL,
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(pubJs, ctx);
  ctx.window.WMD.initNavbarGlide();

  assert.equal(navCls.has('has-glider'), true);
  assert.ok(glider);
  assert.equal(glider.style.transform, 'translate3d(4px, 2px, 0)');
  assert.equal(glider.style.width, '72px');

  // Hover onto Symptoms glides pill there, then mouseleave glides back to active Explore
  navListeners.pointerover.forEach((fn) => fn({ target: symptomsLink, pointerType: 'mouse' }));
  assert.equal(glider.style.transform, 'translate3d(80px, 2px, 0)');
  assert.equal(glider.style.width, '92px');
  navListeners.mouseleave.forEach((fn) => fn());
  assert.equal(glider.style.transform, 'translate3d(4px, 2px, 0)');

  // Even under prefers-reduced-motion OS flag, cross-page nav glide handoff still works
  ctx.window.matchMedia = () => ({ matches: true });
  navListeners.click.forEach((fn) => fn({ target: symptomsLink }));
  assert.ok(sess.get('wmd_nav_glide_prev'));
  // Simulate next page load starting from saved rect and gliding to active item via RAF
  navContainer.querySelector = (sel) => (sel === '.wmd-nav-glider' ? glider : (sel === '.wmd-nav-link.active' ? symptomsLink : null));
  ctx.window.WMD.initNavbarGlide();
  assert.equal(typeof rafCb, 'function');
  rafCb();
  assert.equal(glider.style.transform, 'translate3d(80px, 2px, 0)');
  assert.equal(glider.style.width, '92px');
});

test('full website pages, filters, booking ownership, vault, partner, and clinic queue flows', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  global.__wmdPreviewStore = null;

  const app = createTestServer();
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const guest = new CookieClient(baseUrl);
    const stranger = new CookieClient(baseUrl);

    // 1. All primary HTML & SEO routes render HTTP 200
    for (const p of [
      '/', '/explore', '/symptoms', '/specialties', '/specialties/dermatology',
      '/clinics', '/telehealth', '/doctor/dr-aanya-mehta', '/clinic/city-care-hospital',
      '/book/dr-aanya-mehta', '/booking/confirmed', '/booking/confirmed/bk-live-14',
      '/track', '/track/active', '/emergency', '/pharmacies', '/compare',
      '/dashboard', '/dashboard/appointments', '/dashboard/saved', '/dashboard/records',
      '/dashboard/settings', '/review', '/login', '/signup', '/onboarding',
      '/for-doctors', '/partner/register', '/clinic-dashboard', '/clinic-dashboard/analytics',
      '/help', '/about', '/legal', '/robots.txt', '/sitemap.xml', '/assets/js/wmd-app.js'
    ]) {
      const r = await stranger.req(p);
      assert.equal(r.status, 200, `Expected 200 for ${p}, got ${r.status}`);
    }

    // 2. Discovery filters (city, mode=video, under300, facilities, pharmacies, specialties)
    const meerutDocs = await guest.req('/api/wmd/doctors?city=Meerut&mode=video&under300=true');
    assert.equal(meerutDocs.status, 200);
    assert.ok(meerutDocs.data.count >= 5);
    assert.ok(meerutDocs.data.doctors.every((d) => d.telehealthAvailable && d.telehealthFee <= 300));

    const mumbaiDocs = await guest.req('/api/wmd/doctors?city=Mumbai');
    assert.equal(mumbaiDocs.status, 200);
    assert.equal(mumbaiDocs.data.count, 0);

    const facsMumbai = await guest.req('/api/wmd/facilities?city=Mumbai');
    assert.equal(facsMumbai.status, 200);
    assert.equal(facsMumbai.data.facilities.length, 0);

    const labsHome = await guest.req('/api/wmd/facilities?category=diagnostic&homeCollection=true');
    assert.equal(labsHome.status, 200);
    assert.ok(labsHome.data.facilities.every((f) => f.category === 'diagnostic' && f.labHomeCollection));

    const pharms = await guest.req('/api/wmd/pharmacies?open24x7=true&deliveryOnly=true');
    assert.equal(pharms.status, 200);
    assert.ok(pharms.data.pharmacies.every((p) => p.open24x7 && p.homeDelivery));

    const specs = await guest.req('/api/wmd/specialties');
    assert.equal(specs.status, 200);
    assert.ok(specs.data.specialties.length >= 8);

    // 3. Symptom matcher & emergency redirect
    const triageOk = await guest.req('/api/wmd/symptoms/match', {
      method: 'POST',
      body: { query: 'sudden acne flare up on cheeks', severity: 'mild' }
    });
    assert.equal(triageOk.status, 200);
    assert.equal(triageOk.data.emergencyAlert, false);
    assert.equal(triageOk.data.recommendedSpecialtySlug, 'dermatology');

    const triageEr = await guest.req('/api/wmd/symptoms/match', {
      method: 'POST',
      body: { query: 'severe chest pain and difficulty breathing', severity: 'severe' }
    });
    assert.equal(triageEr.status, 200);
    assert.equal(triageEr.data.emergencyAlert, true);

    // 4. Unauthenticated PII & Live Queue protection
    const unauthBoot = await stranger.req('/api/wmd/bootstrap');
    assert.equal(unauthBoot.status, 200);
    assert.equal(unauthBoot.data.user, null);
    assert.equal(unauthBoot.data.activeQueue, null);

    // Live queue endpoints must reject unauthenticated callers with 401
    const unauthActive = await stranger.req('/api/wmd/bookings/active/track');
    assert.equal(unauthActive.status, 401);
    assert.equal(unauthActive.data.requiresAuth, true);

    const strangerSeedTrack = await stranger.req('/api/wmd/bookings/bk-live-14/track');
    assert.equal(strangerSeedTrack.status, 401);

    assert.equal((await stranger.req('/api/wmd/bookings/bk-live-14')).status, 401);
    assert.equal((await stranger.req('/api/appointments')).status, 401);
    assert.equal((await stranger.req('/api/facilities/fac-city-care/queue')).status, 401);
    assert.equal((await stranger.req('/api/doctors/me/queue')).status, 401);

    // Doctor/specialty/facility/symptom APIs must redact live queue token & wait numbers when logged out
    assert.equal(meerutDocs.data.liveQueueHidden, true);
    assert.ok(meerutDocs.data.doctors.every((d) =>
      d.liveQueueHidden === true &&
      d.servingToken === undefined &&
      d.queueCount === undefined &&
      d.currentWaitMins === undefined
    ));
    const singleDocGuest = await stranger.req('/api/wmd/doctors/dr-aanya-mehta');
    assert.equal(singleDocGuest.status, 200);
    assert.equal(singleDocGuest.data.doctor.liveQueueHidden, true);
    assert.equal(singleDocGuest.data.doctor.servingToken, undefined);
    const specGuest = await stranger.req('/api/wmd/specialties/dermatology');
    assert.equal(specGuest.status, 200);
    assert.equal(specGuest.data.specialty.liveQueueHidden, true);
    assert.equal(specGuest.data.specialty.fastestWait, null);
    assert.equal(triageOk.data.doctors[0].liveQueueHidden, true);
    assert.equal(triageOk.data.doctors[0].servingToken, undefined);

    const trackPage = await stranger.req('/track/active');
    assert.equal(trackPage.status, 200);
    assert.match(trackPage.data, /track-auth-gate/);
    assert.match(trackPage.data, /Sign in to view Live Queue/);

    const unauthDash = await stranger.req('/api/wmd/dashboard');
    assert.equal(unauthDash.status, 401);

    const unauthRecords = await stranger.req('/api/wmd/records');
    assert.equal(unauthRecords.status, 401);

    // 5. Unauthenticated visitors cannot book appointments (401 on booking & legacy hold/create endpoints)
    const unauthBook = await guest.req('/api/wmd/bookings', {
      method: 'POST',
      body: {
        doctorId: 'dr-aanya-mehta',
        visitMode: 'in_clinic',
        patientName: 'Guest Tester',
        patientPhone: '+91 98111 22334',
        reason: 'Rash check',
        paymentMethod: 'clinic'
      }
    });
    assert.equal(unauthBook.status, 401);
    assert.equal(unauthBook.data.requiresAuth, true);
    assert.equal((await guest.req('/api/appointments/hold', { method: 'POST', body: {} })).status, 401);
    assert.equal((await guest.req('/api/appointments', { method: 'POST', body: { doctorId: 'dr-aanya-mehta' } })).status, 401);

    const bookPage = await guest.req('/book/dr-aanya-mehta');
    assert.equal(bookPage.status, 200);
    assert.match(bookPage.data, /book-auth-gate/);
    assert.match(bookPage.data, /Please sign in to confirm your appointment/);

    // 6. Authenticated Patient: Register -> Book -> Track -> Push Back -> Cancel + Vault, Saved, Reviews & Preferences
    const patient = new CookieClient(baseUrl);
    const reg = await patient.req('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'E2E Patient',
        email: `e2e_${Date.now()}@example.com`,
        phone: '+91 98222 33445',
        pincode: '250001',
        password: 'Password123!',
        acceptedTerms: true
      }
    });
    assert.equal(reg.status, 201);

    const patDash = await patient.req('/api/wmd/dashboard');
    assert.equal(patDash.status, 200);
    assert.equal(patDash.data.isAuthenticated, true);
    assert.equal(patDash.data.appointments.length, 0);

    // Once signed in, live queue fields are visible
    const authedDocs = await patient.req('/api/wmd/doctors?specialty=dermatology');
    assert.equal(authedDocs.status, 200);
    assert.equal(authedDocs.data.liveQueueHidden, false);
    assert.ok(Number.isFinite(authedDocs.data.doctors[0].servingToken));
    assert.ok(Number.isFinite(authedDocs.data.doctors[0].queueCount));
    assert.ok(Number.isFinite(authedDocs.data.doctors[0].currentWaitMins));
    const authedSpec = await patient.req('/api/wmd/specialties/dermatology');
    assert.equal(authedSpec.status, 200);
    assert.equal(authedSpec.data.specialty.liveQueueHidden, false);
    assert.ok(Number.isFinite(authedSpec.data.specialty.fastestWait));

    const booked = await patient.req('/api/wmd/bookings', {
      method: 'POST',
      body: {
        doctorId: 'dr-aanya-mehta',
        visitMode: 'in_clinic',
        patientName: 'E2E Patient',
        patientPhone: '+91 98222 33445',
        reason: 'Rash check',
        paymentMethod: 'clinic'
      }
    });
    assert.equal(booked.status, 201);
    const bkId = booked.data.booking.id;

    const ownActiveTrack = await patient.req('/api/wmd/bookings/active/track');
    assert.equal(ownActiveTrack.status, 200);
    assert.equal(ownActiveTrack.data.tracking.id, bkId);

    // Unauthenticated stranger gets 401; a different signed-in patient gets 403
    assert.equal((await stranger.req(`/api/wmd/bookings/${bkId}`)).status, 401);
    assert.equal((await stranger.req(`/api/wmd/bookings/${bkId}/action`, {
      method: 'POST',
      body: { action: 'cancel' }
    })).status, 401);

    const otherPatient = new CookieClient(baseUrl);
    await otherPatient.req('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Other Patient',
        email: `other_${Date.now()}@example.com`,
        phone: '+91 98333 44556',
        pincode: '250001',
        password: 'Password123!',
        acceptedTerms: true
      }
    });
    assert.equal((await otherPatient.req(`/api/wmd/bookings/${bkId}`)).status, 403);
    assert.equal((await otherPatient.req(`/api/wmd/bookings/${bkId}/action`, {
      method: 'POST',
      body: { action: 'cancel' }
    })).status, 403);

    // Signed-in owner can push back and cancel own booking
    const pushRes = await patient.req(`/api/wmd/bookings/${bkId}/action`, {
      method: 'POST',
      body: { action: 'push_back_one_slot' }
    });
    assert.equal(pushRes.status, 200);
    assert.equal(pushRes.data.tracking.pushedBackCount, 1);

    const cancelRes = await patient.req(`/api/wmd/bookings/${bkId}/action`, {
      method: 'POST',
      body: { action: 'cancel' }
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.tracking.status, 'cancelled');

    const newRec = await patient.req('/api/wmd/records', {
      method: 'POST',
      body: { title: 'CBC Blood Report', category: 'lab_report', doctorName: 'MedVault', notes: 'Normal' }
    });
    assert.equal(newRec.status, 201);
    const recId = newRec.data.record._id;

    const share = await patient.req(`/api/wmd/records/${recId}/share`, { method: 'POST', body: {} });
    assert.equal(share.status, 200);
    const sharedView = await stranger.req(share.data.shareUrl);
    assert.equal(sharedView.status, 200);
    assert.equal(sharedView.data.sharedRecord.title, 'CBC Blood Report');

    const delRec = await patient.req(`/api/wmd/records/${recId}`, { method: 'DELETE' });
    assert.equal(delRec.status, 200);

    const saveDoc = await patient.req('/api/wmd/saved', {
      method: 'POST',
      body: { doctorId: 'dr-rohan-kapoor', listName: 'Family', action: 'add' }
    });
    assert.equal(saveDoc.status, 200);
    assert.equal(saveDoc.data.saved, true);

    const reviewRes = await patient.req('/api/wmd/reviews', {
      method: 'POST',
      body: { doctorId: 'dr-aanya-mehta', rating: 5, vibeTags: ['Explains Clearly'], comment: 'Very helpful and clear!' }
    });
    assert.equal(reviewRes.status, 201);

    const prefRes = await patient.req('/api/wmd/user/preferences', {
      method: 'POST',
      body: { city: 'Bengaluru', familyMember: { name: 'Anita', relation: 'Mother' } }
    });
    assert.equal(prefRes.status, 200);
    assert.equal(prefRes.data.user.city, 'Bengaluru');

    // 7. Partner Onboarding & Staff RBAC Clinic Queue Controller
    const partnerApply = await stranger.req('/api/wmd/partners/apply', {
      method: 'POST',
      body: { clinicName: 'Apex Skin Studio', clinicType: 'clinic', ownerName: 'Dr. Roy', registrationNumber: 'UPMC-9001', city: 'Meerut' }
    });
    assert.equal(partnerApply.status, 201);
    const trackingCode = partnerApply.data.application.trackingCode;
    const partnerCheck = await stranger.req(`/api/wmd/partners/status/${trackingCode}`);
    assert.equal(partnerCheck.status, 200);
    assert.equal(partnerCheck.data.application.clinicName, 'Apex Skin Studio');

    // Non-staff blocked from clinic endpoints
    assert.equal((await stranger.req('/api/wmd/clinic/queue')).status, 401);
    assert.equal((await patient.req('/api/wmd/clinic/queue')).status, 403);

    // Receptionist operates live queue, walk-in, checkin, status, holidays
    const staff = new CookieClient(baseUrl);
    staff.cookies.set('wmd_preview_user', encodeURIComponent('receptionist@whereismydoc.test'));
    const cq = await staff.req('/api/wmd/clinic/queue?doctorSlug=dr-aanya-mehta');
    assert.equal(cq.status, 200);
    const docId = cq.data.doctor.id;

    const walkin = await staff.req('/api/wmd/clinic/queue/walkin', {
      method: 'POST',
      body: { doctorId: docId, patientName: 'Walk-In Neha', patientPhone: '+91 98000 11223' }
    });
    assert.equal(walkin.status, 201);

    const nextCall = await staff.req('/api/wmd/clinic/queue/next', {
      method: 'POST',
      body: { doctorId: docId }
    });
    assert.equal(nextCall.status, 200);

    const hol = await staff.req('/api/wmd/clinic/holidays', {
      method: 'POST',
      body: { doctorId: docId, title: 'CME Half Day', startDate: '2027-02-10', mode: 'reduced_hours' }
    });
    assert.equal(hol.status, 201);
    assert.equal((await staff.req(`/api/wmd/clinic/holidays/${hol.data.holiday._id}`, { method: 'DELETE' })).status, 200);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    global.__wmdPreviewStore = null;
    server.close();
  }
});

test('server enforces HTTP -> HTTPS redirect, HSTS, and CSP upgrade-insecure-requests', async () => {
  const prevVercel = process.env.VERCEL;
  const prevSecret = process.env.JWT_SECRET;
  const prevMongo = process.env.MONGODB_URI;
  process.env.VERCEL = '1';
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-https-secret';
  delete process.env.MONGODB_URI;

  const prodApp = require('../server/index');
  const server = prodApp.listen(0);
  const port = server.address().port;

  function rawRequest(reqPath, headers = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: reqPath, method: 'GET', headers }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
      });
      req.on('error', reject);
      req.end();
    });
  }

  try {
    // Non-local proxy HTTP request must redirect 308 -> https://
    const httpRedirect = await rawRequest('/explore?q=skin', {
      Host: 'whereismydr.vercel.app',
      'X-Forwarded-Proto': 'http'
    });
    assert.equal(httpRedirect.status, 308);
    assert.equal(httpRedirect.headers.location, 'https://whereismydr.vercel.app/explore?q=skin');

    // HTTPS proxy request serves 200 with HSTS + upgrade-insecure-requests CSP
    const httpsRes = await rawRequest('/robots.txt', {
      Host: 'whereismydr.vercel.app',
      'X-Forwarded-Proto': 'https'
    });
    assert.equal(httpsRes.status, 200);
    assert.equal(httpsRes.headers['strict-transport-security'], 'max-age=63072000; includeSubDomains; preload');
    assert.equal(httpsRes.headers['content-security-policy'], 'upgrade-insecure-requests');

    // Local loopback stays accessible on http:// for local tests
    const localRes = await rawRequest('/api/health');
    assert.equal(localRes.status, 200);
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
    if (prevMongo !== undefined) process.env.MONGODB_URI = prevMongo;
    server.close();
  }
});
