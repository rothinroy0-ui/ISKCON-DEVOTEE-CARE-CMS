// Short-lived in-memory cache for the devotee dataset.
//
// The database lives on a remote host, so transferring all ~800 devotee rows is
// the dominant cost of most requests. A short cache lets search, filters,
// pagination and navigation reuse a single fetch while every write endpoint
// invalidates it immediately (see the router-level hook in routes/devotees.js).
// A background refresher keeps it warm between requests.
//
// The cached data is not user-specific: every authenticated role can read the
// same devotee records, and per-user auth is still enforced by requireAuth.

// Long-running servers keep a warm cache (refreshed in the background), while
// serverless instances are many and independent, so they use a short TTL to
// avoid serving data that another instance already invalidated.
const TTL_MS = process.env.VERCEL ? 15000 : 180000;

let cache = { year: null, at: 0, rows: null };

const COMBINED_SQL = `
  SELECT d.*,
         w.wish_year       AS wish_year,
         w.channel         AS wish_channel,
         w.gift_status     AS wish_gift_status,
         w.wished_at       AS wish_wished_at,
         p.gift_status     AS parcel_gift_status,
         COALESCE(pc.birthday_parcel_created, FALSE)      AS birthday_parcel_created,
         COALESCE(pc.birthday_parcel_delivered, FALSE)    AS birthday_parcel_delivered,
         COALESCE(pc.anniversary_parcel_created, FALSE)   AS anniversary_parcel_created,
         COALESCE(pc.anniversary_parcel_delivered, FALSE) AS anniversary_parcel_delivered,
         dl.latitude       AS geo_lat,
         dl.longitude      AS geo_lng,
         COALESCE(r.categories, ARRAY[]::text[]) AS removed_categories
    FROM devotee_data d
    LEFT JOIN LATERAL (
      SELECT w.wish_year, w.channel, w.gift_status, w.wished_at
        FROM devotee_birthday_wishes w
       WHERE w.devotee_id = d.id::text AND w.wish_year = $1
       ORDER BY w.wished_at DESC NULLS LAST
       LIMIT 1
    ) w ON TRUE
    LEFT JOIN LATERAL (
      SELECT p.gift_status
        FROM parcels p
       WHERE p.devotee_id = d.id
         AND p.parcel_year = $1
         AND COALESCE(p.is_archived, FALSE) = FALSE
         AND p.gift_status <> 'none'
       ORDER BY p.updated_at DESC, p.id DESC
       LIMIT 1
    ) p ON TRUE
    LEFT JOIN LATERAL (
      SELECT BOOL_OR(
               (p.parcel_category = 'Birthday Parcel' AND COALESCE(p.occasion, '') NOT ILIKE '%anniversary%')
               OR COALESCE(p.occasion, '') ILIKE '%birthday%'
             ) AS birthday_parcel_created,
             BOOL_OR(
               ((p.parcel_category = 'Birthday Parcel' AND COALESCE(p.occasion, '') NOT ILIKE '%anniversary%')
                OR COALESCE(p.occasion, '') ILIKE '%birthday%')
               AND (p.workflow_status = 'Delivered' OR p.gift_status = 'delivered')
             ) AS birthday_parcel_delivered,
             BOOL_OR(
               p.parcel_category = 'Anniversary Parcel'
               OR COALESCE(p.occasion, '') ILIKE '%anniversary%'
             ) AS anniversary_parcel_created,
             BOOL_OR(
               (p.parcel_category = 'Anniversary Parcel'
                OR COALESCE(p.occasion, '') ILIKE '%anniversary%')
               AND (p.workflow_status = 'Delivered' OR p.gift_status = 'delivered')
             ) AS anniversary_parcel_delivered
        FROM parcels p
       WHERE p.devotee_id = d.id
         AND p.parcel_year = $1
         AND COALESCE(p.is_archived, FALSE) = FALSE
         AND p.gift_status <> 'none'
    ) pc ON TRUE
    LEFT JOIN LATERAL (
      SELECT dl.latitude, dl.longitude
        FROM devotee_locations dl
       WHERE dl.devotee_id = d.id AND dl.failed = FALSE
       LIMIT 1
    ) dl ON TRUE
    LEFT JOIN LATERAL (
      SELECT array_agg(rr.category) AS categories
        FROM devotee_removals rr
       WHERE rr.devotee_id = d.id
    ) r ON TRUE
   WHERE d.deleted_at IS NULL
   ORDER BY d.devotee_id ASC`;

async function getDevoteeRows(db, year) {
  const now = Date.now();
  if (cache.rows && cache.year === year && now - cache.at < TTL_MS) {
    return cache.rows;
  }
  const result = await db.query(COMBINED_SQL, [year]);
  cache = { year, at: now, rows: result.rows };
  return result.rows;
}

// Force a refresh. Used on startup and by the background refresher so the
// first request after an idle period does not pay the full remote fetch.
async function warmDevoteeCache(db, year = new Date().getFullYear()) {
  try {
    const result = await db.query(COMBINED_SQL, [year]);
    cache = { year, at: Date.now(), rows: result.rows };
    return true;
  } catch {
    return false;
  }
}

function invalidateDevoteeCache() {
  cache = { year: null, at: 0, rows: null };
}

module.exports = { getDevoteeRows, warmDevoteeCache, invalidateDevoteeCache };
