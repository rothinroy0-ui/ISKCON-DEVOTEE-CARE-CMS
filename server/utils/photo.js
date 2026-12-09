const AVATAR_BASE = '/api/media/avatar';

// Google Drive file ids are URL-safe base64-ish tokens.
const DRIVE_ID = /^[A-Za-z0-9_-]{10,120}$/;

/**
 * Extract a Google Drive file id from any of the URL shapes we store.
 * Returns null when the value is not a Drive link.
 */
function driveIdFrom(value) {
  const s = String(value || '').trim();
  if (!s) return null;
  const patterns = [
    /drive\.google\.com\/open\?id=([^&\s]+)/i,
    /drive\.google\.com\/file\/d\/([^/\s?]+)/i,
    /drive\.google\.com\/thumbnail\?id=([^&\s]+)/i,
    /lh3\.googleusercontent\.com\/d\/([A-Za-z0-9_-]+)/i,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m && DRIVE_ID.test(m[1])) return m[1];
  }
  return null;
}

/**
 * Serialize a stored photo value for the client. Drive photos are served from
 * our own origin (cached at the CDN edge) instead of a slow third-party
 * redirect chain. Anything else is passed through untouched.
 */
function normalizePhotoUrl(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const id = driveIdFrom(s);
  if (id) return `${AVATAR_BASE}/${id}`;
  return s;
}

module.exports = { normalizePhotoUrl, driveIdFrom, DRIVE_ID, AVATAR_BASE };
