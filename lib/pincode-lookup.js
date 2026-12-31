'use strict';

const pincodeCache = global.__wmdPincodeCache || new Map();
global.__wmdPincodeCache = pincodeCache;
const geocodeCache = global.__wmdGeocodeCache || new Map();
global.__wmdGeocodeCache = geocodeCache;

const PREFIX_FALLBACK = Object.freeze({
  '110': { city: 'Delhi NCR', state: 'Delhi', lat: 28.6139, lng: 77.2090 },
  '122': { city: 'Gurugram', state: 'Haryana', lat: 28.4595, lng: 77.0266 },
  '160': { city: 'Chandigarh', state: 'Chandigarh', lat: 30.7333, lng: 76.7794 },
  '201': { city: 'Noida', state: 'Uttar Pradesh', lat: 28.5355, lng: 77.3910 },
  '226': { city: 'Lucknow', state: 'Uttar Pradesh', lat: 26.8467, lng: 80.9462 },
  '250': { city: 'Meerut', state: 'Uttar Pradesh', lat: 28.9845, lng: 77.7064 },
  '302': { city: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.7873 },
  '380': { city: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lng: 72.5714 },
  '400': { city: 'Mumbai', state: 'Maharashtra', lat: 19.0760, lng: 72.8777 },
  '411': { city: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567 },
  '500': { city: 'Hyderabad', state: 'Telangana', lat: 17.3850, lng: 78.4867 },
  '560': { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946 },
  '600': { city: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707 },
  '700': { city: 'Kolkata', state: 'West Bengal', lat: 22.5726, lng: 88.3639 }
});

function isValidIndianPincode(raw) {
  return /^[1-9]\d{5}$/.test(String(raw || '').trim());
}

function normalizeIndianCity(districtOrCity, state = '') {
  const c = String(districtOrCity || '').trim();
  const s = String(state || '').trim();
  const lower = c.toLowerCase();
  const stateLower = s.toLowerCase();

  if (
    stateLower === 'delhi' ||
    stateLower === 'new delhi' ||
    lower === 'delhi' ||
    lower === 'new delhi' ||
    /(central|north|south|east|west|north east|north west|south east|south west)\s*delhi|shahdara/.test(lower)
  ) {
    return 'Delhi NCR';
  }
  if (/^bangalore|^bengaluru/.test(lower)) return 'Bengaluru';
  if (/^mumbai|^greater bombay|^bombay/.test(lower)) return 'Mumbai';
  if (lower === 'gautam buddha nagar') return 'Noida';
  if (lower === 'gurgaon' || lower === 'gurugram') return 'Gurugram';
  return c || s || '';
}

async function lookupIndianPincode(rawPin, deps = {}) {
  const pin = String(rawPin || '').trim();
  if (!isValidIndianPincode(pin)) return null;

  const fetchImpl = deps.fetch || global.fetch;
  const geoKey = deps.geoKey !== undefined ? deps.geoKey : String(process.env.GEOAPIFY_API_KEY || '').trim();

  if (!deps.skipCache && pincodeCache.has(pin)) {
    return pincodeCache.get(pin);
  }

  let resolved = null;

  // 1. India Post official API
  try {
    const r = await fetchImpl(`https://api.postalpincode.in/pincode/${pin}`, {
      signal: AbortSignal.timeout(4500)
    });
    if (r.ok) {
      const data = await r.json();
      const first = Array.isArray(data) ? data[0] : null;
      const po = first?.Status === 'Success' ? first?.PostOffice?.[0] : null;
      if (po) {
        const district = String(po.District || '').trim();
        const state = String(po.State || '').trim();
        const area = String(po.Name || po.Block || '').trim();
        const city = normalizeIndianCity(district || po.Division, state);
        if (city) {
          resolved = {
            pincode: pin,
            city,
            area: area || city,
            district: district || city,
            state,
            lat: PREFIX_FALLBACK[pin.slice(0, 3)]?.lat ?? null,
            lng: PREFIX_FALLBACK[pin.slice(0, 3)]?.lng ?? null,
            source: 'indiapost'
          };
        }
      }
    }
  } catch {
    // Fall through to Geoapify / Nominatim
  }

  // 2. Geoapify Postcode Geocoding
  if (!resolved && geoKey) {
    try {
      const url = `https://api.geoapify.com/v1/geocode/search?postcode=${encodeURIComponent(pin)}&country=India&type=postcode&format=json&limit=1&apiKey=${encodeURIComponent(geoKey)}`;
      const r = await fetchImpl(url, { signal: AbortSignal.timeout(4500) });
      if (r.ok) {
        const data = await r.json();
        const first = data?.results?.[0];
        if (first) {
          const state = String(first.state || '').trim();
          const district = String(first.city || first.county || first.state_district || '').trim();
          const city = normalizeIndianCity(district, state);
          if (city) {
            resolved = {
              pincode: pin,
              city,
              area: String(first.suburb || first.district || city).trim(),
              district: district || city,
              state,
              lat: Number.isFinite(Number(first.lat)) ? Number(first.lat) : null,
              lng: Number.isFinite(Number(first.lon)) ? Number(first.lon) : null,
              source: 'geoapify'
            };
          }
        }
      }
    } catch {
      // Fall through to Nominatim
    }
  }

  // 3. OpenStreetMap Nominatim Postcode Search
  if (!resolved) {
    try {
      const url = `https://nominatim.openstreetmap.org/search?postalcode=${encodeURIComponent(pin)}&country=India&format=jsonv2&addressdetails=1&limit=1`;
      const r = await fetchImpl(url, {
        headers: { 'User-Agent': 'WhereismyDr/1.0 (https://whereismydr.panzer01052005.workers.dev)' },
        signal: AbortSignal.timeout(4500)
      });
      if (r.ok) {
        const data = await r.json();
        const first = Array.isArray(data) ? data[0] : null;
        const addr = first?.address || {};
        const rawCity = addr.city || addr.town || addr.state_district || addr.county || '';
        const state = String(addr.state || '').trim();
        const city = normalizeIndianCity(rawCity, state);
        if (city) {
          resolved = {
            pincode: pin,
            city,
            area: String(addr.suburb || addr.neighbourhood || addr.town || city).trim(),
            district: String(addr.state_district || rawCity || city).trim(),
            state,
            lat: Number.isFinite(Number(first.lat)) ? Number(first.lat) : null,
            lng: Number.isFinite(Number(first.lon)) ? Number(first.lon) : null,
            source: 'nominatim'
          };
        }
      }
    } catch {
      // Fall through to offline PIN prefix fallback
    }
  }

  // 4. Built-in fallback for major metro PIN prefixes (guaranteed zero-latency if offline)
  if (!resolved) {
    const prefix = PREFIX_FALLBACK[pin.slice(0, 3)];
    if (prefix) {
      resolved = {
        pincode: pin,
        city: prefix.city,
        area: prefix.city,
        district: prefix.city,
        state: prefix.state,
        lat: prefix.lat,
        lng: prefix.lng,
        source: 'prefix_fallback'
      };
    }
  }

  if (resolved && !deps.skipCache) {
    if (pincodeCache.size > 1000) pincodeCache.clear();
    pincodeCache.set(pin, resolved);
  }
  return resolved;
}

function parseCoords(query = {}) {
  const lat = Number(query.lat);
  const lng = Number(query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

function cleanPostcode(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 6);
  return digits || null;
}

function isGenericCityLabel(city) {
  const lower = String(city || '').trim().toLowerCase();
  return !lower || lower === 'nearby' || lower === 'live gps' || lower === 'gps live';
}

async function finalizeGeocodeResult({ rawCity, state, area, postcode, lat, lng, displayName, source }, deps = {}) {
  const pin = cleanPostcode(postcode);
  let city = isGenericCityLabel(rawCity) ? '' : normalizeIndianCity(rawCity, state);
  let resolvedArea = String(area || '').trim();
  if (!city && pin && isValidIndianPincode(pin)) {
    const pinData = await lookupIndianPincode(pin, deps);
    if (pinData?.city) {
      city = pinData.city;
      if (!resolvedArea) resolvedArea = pinData.area || city;
    }
  }
  if (!city) city = 'Nearby';
  if (!resolvedArea) resolvedArea = city;
  return {
    city: String(city),
    area: String(resolvedArea),
    postcode: pin,
    lat,
    lng,
    displayName: String(displayName || ''),
    source
  };
}

async function reverseGeocodeCoords(coords, deps = {}) {
  const fetchImpl = deps.fetch || global.fetch;
  const geoKey = deps.geoKey !== undefined ? deps.geoKey : String(process.env.GEOAPIFY_API_KEY || '').trim();
  const googleKey = deps.googleKey !== undefined ? deps.googleKey : String(process.env.GOOGLE_MAPS_API_KEY || '').trim();
  const cacheKey = `${geoKey ? 'ga' : (googleKey ? 'g' : 'o')}:${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}`;

  if (!deps.skipCache && geocodeCache.has(cacheKey)) {
    return geocodeCache.get(cacheKey);
  }

  const saveAndReturn = (result) => {
    if (!deps.skipCache) {
      if (geocodeCache.size > 500) geocodeCache.clear();
      geocodeCache.set(cacheKey, result);
    }
    return result;
  };

  if (geoKey) {
    try {
      const url = `https://api.geoapify.com/v1/geocode/reverse?lat=${encodeURIComponent(coords.lat)}&lon=${encodeURIComponent(coords.lng)}&format=json&apiKey=${encodeURIComponent(geoKey)}`;
      const r = await fetchImpl(url, { signal: AbortSignal.timeout(5000) });
      if (r.ok) {
        const data = await r.json();
        const first = data.results?.[0];
        if (first) {
          const rawCity = first.city || first.county || first.state_district || first.state || '';
          const area = first.suburb || first.neighbourhood || first.district || first.street || first.address_line1 || '';
          return saveAndReturn(await finalizeGeocodeResult({
            rawCity,
            state: first.state || '',
            area,
            postcode: first.postcode,
            lat: coords.lat,
            lng: coords.lng,
            displayName: first.formatted,
            source: 'geoapify'
          }, deps));
        }
      }
    } catch {
      // Fall through to Google / Nominatim
    }
  }

  if (googleKey) {
    try {
      const gUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(`${coords.lat},${coords.lng}`)}&key=${encodeURIComponent(googleKey)}`;
      const gr = await fetchImpl(gUrl, { signal: AbortSignal.timeout(5000) });
      if (gr.ok) {
        const gData = await gr.json();
        const first = gData.status === 'OK' ? gData.results?.[0] : null;
        if (first) {
          const comps = first.address_components || [];
          const pick = (types) => comps.find((c) => types.some((t) => (c.types || []).includes(t)))?.long_name || '';
          const rawCity = pick(['locality', 'administrative_area_level_2', 'administrative_area_level_1']);
          const state = pick(['administrative_area_level_1']);
          const area = pick(['sublocality_level_1', 'sublocality', 'neighborhood', 'route']);
          return saveAndReturn(await finalizeGeocodeResult({
            rawCity,
            state,
            area,
            postcode: pick(['postal_code']),
            lat: coords.lat,
            lng: coords.lng,
            displayName: first.formatted_address,
            source: 'google'
          }, deps));
        }
      }
    } catch {
      // Fall through to Nominatim
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(coords.lat)}&lon=${encodeURIComponent(coords.lng)}&zoom=16&addressdetails=1`;
    const r = await fetchImpl(url, {
      headers: { 'User-Agent': 'WhereismyDr/1.0 (https://whereismydr.panzer01052005.workers.dev)' },
      signal: AbortSignal.timeout(5000)
    });
    if (r.ok) {
      const data = await r.json();
      const addr = data.address || {};
      const rawCity = addr.city || addr.town || addr.village || addr.state_district || addr.county || addr.state || '';
      const area = addr.suburb || addr.neighbourhood || addr.quarter || addr.road || addr.city_district || addr.town || 'Current Area';
      return saveAndReturn(await finalizeGeocodeResult({
        rawCity,
        state: addr.state || '',
        area,
        postcode: addr.postcode,
        lat: coords.lat,
        lng: coords.lng,
        displayName: data.display_name,
        source: 'nominatim'
      }, deps));
    }
  } catch {
    // Fall through to coordinate fallback
  }

  return {
    city: 'Live GPS',
    area: `${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)}`,
    postcode: null,
    lat: coords.lat,
    lng: coords.lng,
    source: 'coords'
  };
}

async function resolveRegistrationLocation({ city: rawCity = '', pincode: rawPincode = '' } = {}, deps = {}) {
  const pin = String(rawPincode || '').trim();
  if (pin && !isValidIndianPincode(pin)) {
    return { error: 'Enter a valid 6-digit Indian PIN code.' };
  }
  const trimmedCity = String(rawCity || '').trim();
  let city = isGenericCityLabel(trimmedCity) ? '' : normalizeIndianCity(trimmedCity);
  if (!city && pin) {
    const resolvedPin = await lookupIndianPincode(pin, deps);
    if (resolvedPin?.city) {
      city = resolvedPin.city;
    } else {
      return { error: 'Could not detect city for this PIN code. Check the digits or tap Auto-Detect.' };
    }
  }
  if (!city) city = 'Meerut';
  return { city, pincode: pin || null };
}

module.exports = {
  isValidIndianPincode,
  normalizeIndianCity,
  lookupIndianPincode,
  parseCoords,
  reverseGeocodeCoords,
  resolveRegistrationLocation
};
