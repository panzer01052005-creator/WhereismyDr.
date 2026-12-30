'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isValidIndianPincode, normalizeIndianCity, lookupIndianPincode } = require('../lib/pincode-lookup');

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
