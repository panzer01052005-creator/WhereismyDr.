'use strict';

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const {
  isValidIndianPincode,
  normalizeIndianCity,
  lookupIndianPincode,
  parseCoords,
  reverseGeocodeCoords,
  resolveRegistrationLocation
} = require('../lib/pincode-lookup');
const previewRouter = require('../server/wmd-preview');

test('isValidIndianPincode validates 6-digit Indian PIN codes properly', () => {
  assert.equal(isValidIndianPincode('250001'), true);
  assert.equal(isValidIndianPincode('110001'), true);
  assert.equal(isValidIndianPincode('560001'), true);
  assert.equal(isValidIndianPincode('010001'), false);
  assert.equal(isValidIndianPincode('25001'), false);
  assert.equal(isValidIndianPincode('2500011'), false);
  assert.equal(isValidIndianPincode('25000a'), false);
  assert.equal(isValidIndianPincode(''), false);
});

test('normalizeIndianCity normalizes metro districts cleanly', () => {
  assert.equal(normalizeIndianCity('Central Delhi', 'Delhi'), 'Delhi NCR');
  assert.equal(normalizeIndianCity('Bangalore', 'Karnataka'), 'Bengaluru');
  assert.equal(normalizeIndianCity('Mumbai', 'Maharashtra'), 'Mumbai');
  assert.equal(normalizeIndianCity('Gautam Buddha Nagar', 'Uttar Pradesh'), 'Noida');
  assert.equal(normalizeIndianCity('Meerut', 'Uttar Pradesh'), 'Meerut');
  assert.equal(normalizeIndianCity('Pune', 'Maharashtra'), 'Pune');
});

test('lookupIndianPincode resolves from India Post response shape', async () => {
  const mockFetch = async () => ({
    ok: true,
    json: async () => ([{
      Status: 'Success',
      PostOffice: [{ Name: 'Abdullapur', District: 'Meerut', State: 'Uttar Pradesh' }]
    }])
  });
  const res = await lookupIndianPincode('250001', { fetch: mockFetch, skipCache: true });
  assert.equal(res.city, 'Meerut');
  assert.equal(res.area, 'Abdullapur');
  assert.equal(res.state, 'Uttar Pradesh');
  assert.equal(res.source, 'indiapost');
});

test('lookupIndianPincode falls back to prefix map if external APIs fail', async () => {
  const failingFetch = async () => { throw new Error('network down'); };
  const res = await lookupIndianPincode('560001', { fetch: failingFetch, geoKey: '', skipCache: true });
  assert.equal(res.city, 'Bengaluru');
  assert.equal(res.state, 'Karnataka');
  assert.equal(res.source, 'prefix_fallback');

  const invalid = await lookupIndianPincode('000000', { fetch: failingFetch, skipCache: true });
  assert.equal(invalid, null);
});

test('parseCoords validates coordinate pairs and rejects invalid or zero values', () => {
  assert.deepEqual(parseCoords({ lat: '28.9845', lng: '77.7064' }), { lat: 28.9845, lng: 77.7064 });
  assert.equal(parseCoords({ lat: '0', lng: '0' }), null);
  assert.equal(parseCoords({ lat: '95', lng: '77' }), null);
  assert.equal(parseCoords({ lat: 'abc', lng: '77' }), null);
});

test('reverseGeocodeCoords normalizes city and falls back to PIN lookup when needed', async () => {
  const nominatimFetch = async () => ({
    ok: true,
    json: async () => ({
      display_name: 'Baroda House, New Delhi, Delhi, 110001, India',
      address: { city: 'New Delhi', state: 'Delhi', suburb: 'Connaught Place', postcode: '110001' }
    })
  });
  const geo = await reverseGeocodeCoords({ lat: 28.6139, lng: 77.209 }, {
    fetch: nominatimFetch,
    geoKey: '',
    googleKey: '',
    skipCache: true
  });
  assert.equal(geo.city, 'Delhi NCR');
  assert.equal(geo.postcode, '110001');
  assert.equal(geo.source, 'nominatim');

  const offlineFetch = async () => { throw new Error('offline'); };
  const fallback = await reverseGeocodeCoords({ lat: 28.6139, lng: 77.209 }, {
    fetch: offlineFetch,
    geoKey: '',
    googleKey: '',
    skipCache: true
  });
  assert.equal(fallback.city, 'Live GPS');
  assert.equal(fallback.source, 'coords');
});

test('resolveRegistrationLocation resolves city from PIN code and ignores generic GPS labels', async () => {
  const failingFetch = async () => { throw new Error('offline'); };
  const resolved = await resolveRegistrationLocation(
    { city: 'Live GPS', pincode: '560001' },
    { fetch: failingFetch, geoKey: '', skipCache: true }
  );
  assert.deepEqual(resolved, { city: 'Bengaluru', pincode: '560001' });

  const invalidFormat = await resolveRegistrationLocation({ pincode: '012345' });
  assert.ok(invalidFormat.error);

  const unresolved = await resolveRegistrationLocation(
    { city: '', pincode: '999999' },
    { fetch: failingFetch, geoKey: '', skipCache: true }
  );
  assert.ok(unresolved.error);
});

test('patient signup pages remove manual city input and provide PIN code + GPS Auto-Detect', () => {
  const siteLogin = fs.readFileSync(path.join(__dirname, '..', 'site', 'login.html'), 'utf8');
  assert.equal(siteLogin.includes('id="r-city"'), false);
  assert.equal(siteLogin.includes('id="r-pincode"'), true);
  assert.equal(siteLogin.includes('id="r-autodetect-btn"'), true);
  assert.equal(siteLogin.includes('id="r-detected-city-badge"'), true);
  assert.equal(siteLogin.includes('WMD.detectGpsLocation'), true);

  const legacyReg = fs.readFileSync(path.join(__dirname, '..', 'pages', 'WhereismyDr. patient registration.html'), 'utf8');
  assert.equal(legacyReg.includes('id="city"'), false);
  assert.equal(legacyReg.includes('id="pincode"'), true);
  assert.equal(legacyReg.includes('id="autoDetectPin"'), true);
  assert.equal(legacyReg.includes('navigator.geolocation.getCurrentPosition'), true);
});

test('preview router supports PIN code lookup and patient registration with PIN code', async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', previewRouter);
  const server = app.listen(0);
  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    const pinRes = await fetch(`${base}/api/wmd/pincode/560001`);
    assert.equal(pinRes.status, 200);
    const pinData = await pinRes.json();
    assert.equal(pinData.city, 'Bengaluru');

    const badPinRes = await fetch(`${base}/api/wmd/pincode/012345`);
    assert.equal(badPinRes.status, 400);

    const regRes = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Patient',
        email: `pin_test_${Date.now()}@example.com`,
        phone: '+91 98110 11111',
        pincode: '560001',
        password: 'Password123!',
        acceptedTerms: true
      })
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    assert.equal(regData.requiresOtp, false);
    assert.equal(regData.user.city, 'Bengaluru');
    assert.equal(regData.user.pincode, '560001');
  } finally {
    server.close();
  }
});
