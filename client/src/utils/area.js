// The database stores one free-text address, not a separate locality column.
// This helper picks the most specific locality-like segment of that address so
// the celebration tabs can show and search an "Area" value.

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

export function extractArea(address, city = '') {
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
    // Strip labels such as "Village -", "PO-", "PS-", "DIST-" (sometimes stacked).
    for (let i = 0; i < 3; i += 1) {
      const next = part.replace(NOISE_PREFIX, '').trim();
      if (next === part) break;
      part = next;
    }
    part = part
      // "DIST bankura", "PIN 722202" and anything after them is not locality.
      .replace(/\b(dist(rict)?|pin(\s*code)?)\b.*$/i, '')
      .replace(/\bwest\s*bengal\b/gi, '')
      .replace(DISTRICT_PATTERN, '')
      .replace(/\b[1-9][0-9O]{5}\b/g, '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,.:\-/]+|[\s,.:\-/]+$/g, '')
      .trim();

    if (hasCity) {
      // Drop the city only when the segment is just the city (optionally with
      // a zone number). Keep longer names such as "Ichapur Panchayet Road".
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
