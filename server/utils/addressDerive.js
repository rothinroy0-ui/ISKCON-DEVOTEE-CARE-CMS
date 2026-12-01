// Address helpers shared by the bulk-correction endpoint.
// The database stores a single free-text address; PIN code and Area are derived
// from that text. These helpers mirror client/src/utils/{pinCode,area}.js so the
// server can safely rewrite only the relevant part of an address.

const NON_AREA = new Set([
  'west bengal',
  'westbengal',
  'wb',
  'w b',
  'india',
  'bardhaman',
  'bardhamman',
  'barddhaman',
  'burdwan',
  'paschim bardhaman',
  'paschim bardhamman',
  'paschim barddhaman',
  'paschim burdwan',
  'purba bardhaman',
  'purba bardhamman',
  'purba barddhaman',
  'purba burdwan',
  'bankura',
  'birbhum',
  'purulia',
  'hooghly',
  'howrah',
  'kolkata',
  'nadia',
  'murshidabad',
  'other',
  'dgp',
  'west',
  'paschim',
  'purba',
]);

const DISTRICT_PATTERN =
  /\b(paschim\s+bardham+a?n|purba\s+bardham+a?n|bardham+a?n|burdwan|bankura|birbhum|purulia|hooghly|howrah|kolkata|nadia|murshidabad)\b/gi;

const NOISE_PREFIX =
  /^(police\s*station|vill(age)?|post(\s*office)?|p\.?\s?o\.?|p\.?\s?s\.?|pin(\s*code)?|dist(rict)?)\b\s*[-:.]?\s*/i;

const KEEP_UPPER = new Set([
  'ISKCON',
  'DGP',
  'NH',
  'PO',
  'PS',
  'PIN',
  'WB',
  'A',
  'B',
  'C',
  'D',
]);

function normalizeKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toTitleCase(value) {
  return value
    .toLowerCase()
    .split(/([\s/-]+)/)
    .map((token) => {
      if (!token || /^[\s/-]+$/.test(token)) return token;
      const upper = token.toUpperCase();
      if (KEEP_UPPER.has(upper)) return upper;
      if (/^\d+[a-z]?$/i.test(token)) return upper;
      return token.charAt(0).toUpperCase() + token.slice(1);
    })
    .join('');
}

function extractPinCode(address) {
  const text = String(address || '').toUpperCase();
  if (!text) return '';
  const match = text.match(/\b([1-9][0-9O]{5})\b/);
  return match ? match[1].replace(/O/g, '0') : '';
}

function extractArea(address, city = '') {
  const text = String(address || '').replace(/\r/g, '').trim();
  if (!text) return '';

  const cityKey = normalizeKey(city);
  const hasCity = cityKey && cityKey !== 'other' && cityKey !== 'n/a';
  const parts = text
    .replace(/\n+/g, ',')
    .split(/[,;|]+|\.\s+|\.(?=[A-Za-z]{2,}-)/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const cleaned = [];
  for (const raw of parts) {
    let part = raw;
    for (let i = 0; i < 3; i += 1) {
      const next = part.replace(NOISE_PREFIX, '').trim();
      if (next === part) break;
      part = next;
    }
    part = part
      .replace(/\b(dist(rict)?|pin(\s*code)?)\b.*$/i, '')
      .replace(/\bwest\s*bengal\b/gi, '')
      .replace(DISTRICT_PATTERN, '')
      .replace(/\b[1-9][0-9O]{5}\b/g, '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,.:\-/]+|[\s,.:\-/]+$/g, '')
      .trim();

    if (hasCity) {
      const cityPattern = new RegExp(
        `^\\s*${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-:]?\\s*\\d*\\s*$`,
        'i'
      );
      if (cityPattern.test(part)) part = '';
    }

    if (!part) continue;
    const key = normalizeKey(part);
    if (!key) continue;
    if (NON_AREA.has(key)) continue;
    if (cityKey && key === cityKey) continue;
    if (/^[\d/\-]+$/.test(part)) continue;
    if (/^dgp[-\s]?\d+$/i.test(part)) continue;
    if (key.length < 2) continue;
    cleaned.push(part);
  }

  if (cleaned.length === 0) {
    return hasCity ? toTitleCase(String(city).trim()) : '';
  }

  const area = cleaned[cleaned.length - 1]
    .replace(/^\d+[\d/\-]*\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!area) return hasCity ? toTitleCase(String(city).trim()) : '';
  return toTitleCase(area).replace(/\b([A-D])\s*-\s*Zone\b/g, '$1 Zone');
}

// Replace an existing PIN inside the address, or append one when missing.
function setPinCodeInAddress(address, pin) {
  const cleanPin = String(pin || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanPin)) return null;
  const text = String(address || '').trim();
  const existing = text.match(/\b[1-9][0-9O]{5}\b/);
  if (existing) {
    return text.slice(0, existing.index) + cleanPin + text.slice(existing.index + existing[0].length);
  }
  return text ? `${text}, ${cleanPin}` : cleanPin;
}

// Replace the locality segment that extractArea() identified, or append it.
function setAreaInAddress(address, city, area) {
  const cleanArea = String(area || '').replace(/\s+/g, ' ').trim();
  if (!cleanArea) return null;
  const text = String(address || '').trim();
  if (!text) return cleanArea;

  const current = extractArea(text, city);
  if (!current) return `${text}, ${cleanArea}`;

  const lowerText = text.toLowerCase();
  const lowerCurrent = current.toLowerCase();
  const idx = lowerText.lastIndexOf(lowerCurrent);
  if (idx === -1) return `${text}, ${cleanArea}`;

  return text.slice(0, idx) + cleanArea + text.slice(idx + current.length);
}

module.exports = {
  extractPinCode,
  extractArea,
  setPinCodeInAddress,
  setAreaInAddress,
};
