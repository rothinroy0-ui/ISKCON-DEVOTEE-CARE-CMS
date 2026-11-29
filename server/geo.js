/**
 * Shared geocoding + distance helpers.
 *
 * Extracted from routes/devotees.js so the parcel module can reuse exactly the
 * same temple coordinates, validation rules and provider order without
 * duplicating network logic. Behaviour is unchanged.
 */

const TEMPLE_COORDS = { lat: 23.5350475, lng: 87.3380425 };
const MAX_GEOCODE_RADIUS_KM = 400;
const MAX_TEMPLE_HIT_KM = 0.15;
const GENERIC_CITY_VALUES = new Set([
  'other',
  'others',
  'n/a',
  'na',
  'none',
  'unknown',
  '-',
  '',
]);

function haversineKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function distanceFromTempleKm(latitude, longitude) {
  return haversineKm(TEMPLE_COORDS, { lat: latitude, lng: longitude });
}

function isPlausibleLocation(latitude, longitude) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  return distanceFromTempleKm(latitude, longitude) <= MAX_GEOCODE_RADIUS_KM;
}

function isTempleHit(latitude, longitude) {
  return distanceFromTempleKm(latitude, longitude) < MAX_TEMPLE_HIT_KM;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanAddressForGeocode(raw) {
  return String(raw || '')
    .replace(/\b(?:c\/o|s\/o|w\/o|d\/o|mob|ph|phone|pin)\s*[:.-]?\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPinCode(raw) {
  const m = String(raw || '').match(/\b([1-9]\d{5})\b/);
  return m ? m[1] : '';
}

async function geocodeWithPhoton(query, { allowTempleHit = false } = {}) {
  try {
    const url = `https://photon.komoot.io/api/?limit=3&lat=${TEMPLE_COORDS.lat}&lon=${TEMPLE_COORDS.lng}&q=${encodeURIComponent(query)}`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'ISKCON-Durgapur-CMS/1.0 (visit planner)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const features = Array.isArray(data?.features) ? data.features : [];
    for (const feature of features) {
      const coords = feature?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const [longitude, latitude] = coords;
      if (!isPlausibleLocation(latitude, longitude)) continue;
      if (!allowTempleHit && isTempleHit(latitude, longitude)) continue;
      const p = feature.properties || {};
      const label = [p.name, p.city, p.state].filter(Boolean).join(', ');
      return { latitude, longitude, display_name: label || query };
    }
    return null;
  } catch {
    return null;
  }
}

async function geocodeWithNominatim(query, { allowTempleHit = false } = {}) {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=3&q=${encodeURIComponent(query)}`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'ISKCON-Durgapur-CMS/1.0 (visit planner)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const hits = Array.isArray(data) ? data : [];
    for (const hit of hits) {
      const latitude = Number(hit?.lat);
      const longitude = Number(hit?.lon);
      if (!isPlausibleLocation(latitude, longitude)) continue;
      if (!allowTempleHit && isTempleHit(latitude, longitude)) continue;
      return { latitude, longitude, display_name: hit.display_name || query };
    }
    return null;
  } catch {
    return null;
  }
}

async function geocodeDevoteeAddress(fullAddress, townCity) {
  const address = cleanAddressForGeocode(fullAddress);
  const rawCity = String(townCity || '').trim();
  const city = GENERIC_CITY_VALUES.has(rawCity.toLowerCase()) ? '' : rawCity;
  const pin = extractPinCode(fullAddress);
  const combined = `${address} ${city}`.toLowerCase();
  const allowTempleHit =
    combined.includes('iskcon') || combined.includes('radhapur');

  const queries = [];
  if (address && city) queries.push(`${address}, ${city}, West Bengal, India`);
  if (address) queries.push(`${address}, West Bengal, India`);
  if (pin && city) queries.push(`${pin}, ${city}, West Bengal, India`);
  if (pin) queries.push(`${pin}, India`);
  if (city) queries.push(`${city}, West Bengal, India`);
  if (address && city) queries.push(`${address}, ${city}`);

  for (const query of queries.slice(0, 4)) {
    const nominatim = await geocodeWithNominatim(query, { allowTempleHit });
    if (nominatim) return nominatim;
    await sleep(150);
    const photon = await geocodeWithPhoton(query, { allowTempleHit });
    if (photon) return photon;
    await sleep(150);
  }
  return null;
}

function addressSignature(fullAddress, townCity) {
  return `${String(fullAddress || '').trim()}||${String(townCity || '').trim()}`;
}

/**
 * Resolve cached coordinates for a set of devotees, geocoding the misses.
 *
 * Mirrors the Visit Planner cache contract: successful lookups are reused until
 * the address changes, failures are retried after 24 hours, and stale temple
 * hits are ignored unless the address itself mentions the temple.
 */
async function ensureDevoteeLocations(db, rawIds) {
  const ids = [
    ...new Set(
      (Array.isArray(rawIds) ? rawIds : [])
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)
    ),
  ];
  if (ids.length === 0) {
    return { locations: [], geocoded: 0, notFound: [] };
  }

  const [existingRes, devRes] = await Promise.all([
    db.query(
      `SELECT devotee_id, latitude, longitude, display_name, failed, source_address, geocoded_at
         FROM devotee_locations WHERE devotee_id = ANY($1::int[])`,
      [ids]
    ),
    db.query(
      `SELECT id, full_address, town_city FROM devotee_data
        WHERE id = ANY($1::int[]) AND deleted_at IS NULL`,
      [ids]
    ),
  ]);

  const cached = new Map(existingRes.rows.map((row) => [row.devotee_id, row]));
  const devotees = devRes.rows;
  const found = new Map();
  const retryAfterMs = 24 * 60 * 60 * 1000;
  let geocoded = 0;

  for (const devotee of devotees) {
    const signature = addressSignature(devotee.full_address, devotee.town_city);
    const row = cached.get(devotee.id);
    const sameAddress = row && row.source_address === signature;
    const lowerSig = signature.toLowerCase();
    const staleTempleHit =
      row &&
      !row.failed &&
      Number.isFinite(Number(row.latitude)) &&
      Number.isFinite(Number(row.longitude)) &&
      isTempleHit(Number(row.latitude), Number(row.longitude)) &&
      !lowerSig.includes('iskcon') &&
      !lowerSig.includes('radhapur');

    if (
      sameAddress &&
      !row.failed &&
      !staleTempleHit &&
      Number.isFinite(Number(row.latitude))
    ) {
      found.set(devotee.id, row);
      continue;
    }
    if (
      sameAddress &&
      row.failed &&
      row.geocoded_at &&
      Date.now() - new Date(row.geocoded_at).getTime() < retryAfterMs
    ) {
      continue;
    }

    const geo = await geocodeDevoteeAddress(devotee.full_address, devotee.town_city);
    const saved = await db.query(
      `INSERT INTO devotee_locations
         (devotee_id, latitude, longitude, display_name, failed, source_address, geocoded_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (devotee_id) DO UPDATE SET
         latitude = EXCLUDED.latitude,
         longitude = EXCLUDED.longitude,
         display_name = EXCLUDED.display_name,
         failed = EXCLUDED.failed,
         source_address = EXCLUDED.source_address,
         geocoded_at = NOW()
       RETURNING devotee_id, latitude, longitude, display_name, failed`,
      [
        devotee.id,
        geo ? geo.latitude : null,
        geo ? geo.longitude : null,
        geo ? geo.display_name : null,
        !geo,
        signature,
      ]
    );
    if (geo) {
      found.set(devotee.id, saved.rows[0]);
      geocoded += 1;
    }
  }

  const locations = devotees
    .map((devotee) => found.get(devotee.id))
    .filter(Boolean)
    .map((row) => ({
      devotee_id: row.devotee_id,
      latitude: row.latitude,
      longitude: row.longitude,
      display_name: row.display_name,
    }));
  const locatedIds = new Set(locations.map((row) => row.devotee_id));
  const notFound = ids.filter((id) => !locatedIds.has(id));

  return { locations, geocoded, notFound };
}

function formatWhatsAppNumber(raw) {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) digits = `91${digits}`;
  return digits;
}

module.exports = {
  TEMPLE_COORDS,
  MAX_GEOCODE_RADIUS_KM,
  haversineKm,
  distanceFromTempleKm,
  isPlausibleLocation,
  isTempleHit,
  cleanAddressForGeocode,
  extractPinCode,
  geocodeDevoteeAddress,
  addressSignature,
  ensureDevoteeLocations,
  formatWhatsAppNumber,
};
