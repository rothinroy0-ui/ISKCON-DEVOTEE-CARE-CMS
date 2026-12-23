const express = require('express');
const { logAudit } = require('../db');
const { getDevoteeRows, invalidateDevoteeCache } = require('../devoteeCache');
const { computeBirthdayInfo, getLocalToday, parseDob } = require('../utils/birthday');
const { ensureDevoteeLocations } = require('../geo');
const {
  setPinCodeInAddress,
  setAreaInAddress,
} = require('../utils/addressDerive');
const { ensureMaritalStatusSchema } = require('../maritalStatusMigration');
const { ensureSpousePhotoSchema } = require('../spousePhotoMigration');
const { ensureLocationSchema } = require('../locationMigration');
const { ensureDevoteeSecuritySchema } = require('../devoteeSecurityMigration');
const { ensureDevoteeRelationshipSchema } = require('../devoteeRelationshipMigration');
const { ensureIdCardSchema } = require('../idCardMigration');
const { syncParcelCallingForStatus } = require('../callingMigration');
const { normalizePhotoUrl } = require('../utils/photo');

let locationSchemaPromise = null;
function ensureLocationSchemaOnce(db) {
  if (!locationSchemaPromise) {
    locationSchemaPromise = ensureLocationSchema(db).catch((err) => {
      locationSchemaPromise = null;
      throw err;
    });
  }
  return locationSchemaPromise;
}

function cleanText(value) {
  const text = String(value ?? '').trim();
  return text || null;
}

function parseIdCardIssueDate(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return `${s}T12:00:00.000Z`;
  }
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

function formatWhatsAppNumber(raw) {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) digits = `91${digits}`;
  return digits;
}

async function sendWhatsAppNotification(rawPhone, message) {
  const phone = formatWhatsAppNumber(rawPhone);
  if (!phone) return null;
  const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  let autoSent = false;

  if (process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
    try {
      const resp = await fetch(
        `https://graph.facebook.com/v19.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: phone,
            type: 'text',
            text: { body: message },
          }),
        }
      );
      if (resp.ok) autoSent = true;
    } catch {
      // Non-fatal fallback to waUrl
    }
  } else if (process.env.WHATSAPP_WEBHOOK_URL) {
    try {
      const resp = await fetch(process.env.WHATSAPP_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, message }),
      });
      if (resp.ok) autoSent = true;
    } catch {
      // Non-fatal fallback to waUrl
    }
  }

  return { phone, message, waUrl, autoSent };
}

const VISIT_STATUSES = new Set(['pending', 'visited', 'delivered']);

function parsePhoneBigint(val) {
  if (val === undefined || val === null || val === '') return null;
  const digits = String(val).replace(/\D/g, '');
  if (!digits) return null;
  return digits;
}

function formatDobToIso(dobStr) {
  const parsed = parseDob(dobStr);
  if (!parsed) return '';
  return `${parsed.year}-${String(parsed.month).padStart(2, '0')}-${String(parsed.day).padStart(2, '0')}`;
}

// ── Removal reason / member relationship helpers ────────────────────────────
// Keep these codes in sync with client/src/utils/removalReasons.js.
const REMOVAL_REASON_LABELS = {
  married_consolidation: 'Married – Anniversary Consolidation',
  duplicate: 'Duplicate Member',
  info_updated: 'Member Information Updated',
  not_applicable: 'No Longer Applicable',
  requested: 'Member Requested Removal',
  other: 'Other',
};

const REMOVAL_CATEGORIES = ['birthday', 'anniversary', 'parcel'];

// Final status shown in Removal History. "Merged" links two profiles, while
// "Archived" keeps a profile that is simply no longer part of the active list.
const REMOVAL_STATUS_BY_REASON = {
  married_consolidation: 'Merged',
  duplicate: 'Merged',
  info_updated: 'Merged',
  not_applicable: 'Archived',
  requested: 'Removed',
  other: 'Removed',
};

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function normalizeAnniversaryDateInput(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const parsed = parseDob(text);
  if (!parsed) return null;
  return `${parsed.year}-${String(parsed.month).padStart(2, '0')}-${String(parsed.day).padStart(2, '0')}`;
}

function removalReasonLabel(code, fallback = '') {
  if (code && REMOVAL_REASON_LABELS[code]) return REMOVAL_REASON_LABELS[code];
  return String(fallback || '').trim() || null;
}

function createParcelCategoryFilter(category) {
  if (category === 'birthday') return { parcelCategory: 'Birthday Parcel', occasionLike: '%birthday%' };
  if (category === 'anniversary') return { parcelCategory: 'Anniversary Parcel', occasionLike: '%anniversary%' };
  return null;
}

function enrichDevotee(row, wishedMap, refDate, removedMap = new Map(), parcelMap = new Map()) {
  const bday = computeBirthdayInfo(row.dob, refDate);
  const anniv = computeBirthdayInfo(row.anniversary_date, refDate);
  const phoneStr = row.contact_no ? String(row.contact_no) : '';
  const whatsappStr = row.whatsapp_no ? String(row.whatsapp_no) : '';
  const wishRow = wishedMap.get(String(row.id));
  const {
    upload_your_passport_size_photo,
    wish_year,
    wish_channel,
    wish_gift_status,
    wish_wished_at,
    parcel_gift_status,
    birthday_parcel_created,
    birthday_parcel_delivered,
    anniversary_parcel_created,
    anniversary_parcel_delivered,
    removed_categories: _joinedRemoved,
    deleted_at: _deletedAt,
    deleted_by_name: _deletedBy,
    ...rest
  } = row;
  return {
    ...rest,
    id: row.id,
    sl_no: row.sl_no ?? row.id,
    devotee_id: row.devotee_id || `ISKCON_DGP_${String(row.id).padStart(3, '0')}`,
    phone: phoneStr,
    contact_no: phoneStr,
    whatsapp_no: whatsappStr,
    city: row.town_city || '',
    address: row.full_address || '',
    spiritual_name: row.initiated_name || '',
    photo_url: normalizePhotoUrl(upload_your_passport_size_photo),
    spouse_photo: normalizePhotoUrl(row.spouse_photo),
    dob_iso: formatDobToIso(row.dob),
    anniversary_iso: formatDobToIso(row.anniversary_date),
    anniversary_month: anniv.birth_month,
    anniversary_day: anniv.birth_day,
    anniversary_years: anniv.age,
    anniversary_next_years: anniv.turning_age,
    days_until_anniversary: anniv.days_until_birthday,
    is_anniversary_today: anniv.is_birthday_today,
    status: row.status === 'inactive' ? 'inactive' : 'active',
    ...bday,
    wished_this_year: Boolean(wishRow && wishRow.channel !== 'GiftOnly'),
    // Actual date the wish was recorded, used by the celebration PDFs to show
    // the real delivery month instead of the report generation month.
    wished_at: wish_wished_at || null,
    gift_status: parcelMap.get(row.id) || wishRow?.gift_status || 'none',
    birthday_parcel_created: Boolean(birthday_parcel_created),
    birthday_parcel_delivered: Boolean(birthday_parcel_delivered),
    anniversary_parcel_created: Boolean(anniversary_parcel_created),
    anniversary_parcel_delivered: Boolean(anniversary_parcel_delivered),
    removed_categories: removedMap.get(row.id) || [],
    id_card_issued: Boolean(row.id_card_issued),
    id_card_issued_at: row.id_card_issued_at || null,
    id_card_issued_by: row.id_card_issued_by || null,
    id_card_issued_by_name: row.id_card_issued_by_name || null,
    id_card_remarks: row.id_card_remarks || '',
  };
}

function createDevoteeRoutes(db, { requireAuth, requireRole, requirePermission }) {
  const router = express.Router();
  router.use(requireAuth);

  // Enforce verified Admin role from PostgreSQL users table (never trust client role).
  const adminOnly =
    typeof requireRole === 'function'
      ? requireRole('admin')
      : (req, res, next) =>
          req.user?.role === 'admin'
            ? next()
            : res.status(403).json({ error: 'Only Admin users can modify devotee profiles.' });

  // Vercel does not run server/index.js migrations, so make sure the additive
  // marital_status / spouse_photo columns and RLS policies exist before any read or write.
  let schemaPromise = null;
  router.use(async (_req, _res, next) => {
    try {
      if (!schemaPromise) {
        schemaPromise = Promise.all([
          ensureMaritalStatusSchema(db),
          ensureSpousePhotoSchema(db),
          ensureDevoteeSecuritySchema(db),
          ensureDevoteeRelationshipSchema(db),
          ensureIdCardSchema(db),
          db.query(
            `ALTER TABLE devotee_data ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'`
          ),
        ]);
      }
      await schemaPromise;
      next();
    } catch (err) {
      schemaPromise = null;
      next(err);
    }
  });

  // Any write invalidates the cached devotee dataset so reads stay fresh.
  router.use((req, res, next) => {
    if (req.method !== 'GET') {
      invalidateDevoteeCache();
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          invalidateDevoteeCache();
        }
      });
    }
    next();
  });

  async function getWishedSet(year) {
    const res = await db.query(
      'SELECT devotee_id, channel, gift_status FROM devotee_birthday_wishes WHERE wish_year = $1',
      [year]
    );
    return new Map(res.rows.map((r) => [String(r.devotee_id), r]));
  }

  async function getRemovedMap() {
    const res = await db.query('SELECT devotee_id, category FROM devotee_removals');
    const map = new Map();
    for (const r of res.rows) {
      const id = Number(r.devotee_id);
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(r.category);
    }
    return map;
  }

  async function getParcelMap(year) {
    const res = await db
      .query('SELECT devotee_id, gift_status FROM parcels WHERE parcel_year = $1', [year])
      .catch(() => ({ rows: [] }));
    return new Map(res.rows.map((r) => [Number(r.devotee_id), r.gift_status]));
  }

  async function generateNextId() {
    const r = await db.query('SELECT devotee_id FROM devotee_data');
    let maxNum = 0;
    for (const row of r.rows) {
      const m = String(row.devotee_id || '').match(/(\d+)$/);
      if (m) {
        const n = Number(m[1]);
        if (n > maxNum) maxNum = n;
      }
    }
    return `ISKCON_DGP_${String(maxNum + 1).padStart(3, '0')}`;
  }

  router.get('/', async (req, res, next) => {
    try {
      const {
        search = '',
        month = '',
        status = 'all',
        verified = 'all',
        city = '',
        sort = 'upcoming_birthday',
      } = req.query;
      const refDate = getLocalToday();
      const year = refDate.getFullYear();

      // Cached single round-trip: devotee rows plus wish/parcel/removal state.
      const result = { rows: await getDevoteeRows(db, year) };

      const wishedMap = new Map();
      const removedMap = new Map();
      const parcelMap = new Map();
      for (const row of result.rows) {
        if (row.wish_year !== null && row.wish_year !== undefined) {
          wishedMap.set(String(row.id), {
            channel: row.wish_channel,
            gift_status: row.wish_gift_status,
          });
        }
        if (row.removed_categories && row.removed_categories.length > 0) {
          removedMap.set(Number(row.id), row.removed_categories);
        }
        if (row.parcel_gift_status) {
          parcelMap.set(Number(row.id), row.parcel_gift_status);
        }
      }

      let list = result.rows.map((r) => enrichDevotee(r, wishedMap, refDate, removedMap, parcelMap));

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        list = list.filter(
          (d) =>
            (d.devotee_id && d.devotee_id.toLowerCase().includes(q)) ||
            (d.full_name && d.full_name.toLowerCase().includes(q)) ||
            (d.initiated_name && d.initiated_name.toLowerCase().includes(q)) ||
            (d.contact_no && d.contact_no.toLowerCase().includes(q)) ||
            (d.town_city && d.town_city.toLowerCase().includes(q)) ||
            (d.full_address && d.full_address.toLowerCase().includes(q)) ||
            (d.teacher_name && d.teacher_name.toLowerCase().includes(q))
        );
      }

      if (month && !Number.isNaN(Number(month))) {
        const m = Number(month);
        list = list.filter((d) => d.birth_month === m);
      }

      if (status === 'active' || status === 'inactive') {
        list = list.filter((d) => (d.status || 'active') === status);
      }

      if (city) {
        const wanted = String(city).trim().toLowerCase();
        list = list.filter((d) =>
          String(d.town_city || d.city || '').trim().toLowerCase() === wanted
        );
      }

      if (verified === 'verified' || verified === 'true') {
        list = list.filter((d) => Boolean(d.is_verified));
      } else if (verified === 'unverified' || verified === 'false') {
        list = list.filter((d) => !d.is_verified);
      }

      if (sort === 'devotee_id') {
        list.sort((a, b) => {
          const aid = (a.devotee_id || '').trim().toUpperCase();
          const bid = (b.devotee_id || '').trim().toUpperCase();
          if (!aid && !bid) return a.id - b.id;
          if (!aid) return 1;
          if (!bid) return -1;
          return aid.localeCompare(bid, undefined, { numeric: true });
        });
      } else if (sort === 'upcoming_birthday') {
        list.sort((a, b) => (a.days_until_birthday ?? 999) - (b.days_until_birthday ?? 999));
      } else if (sort === 'name') {
        list.sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''));
      } else if (sort === 'newest') {
        list.sort((a, b) => String(b.devotee_id).localeCompare(String(a.devotee_id)));
      }

      const total = list.length;
      const limitNum = Number(req.query.limit);
      const offsetNum = Number(req.query.offset);
      const hasLimit = Number.isFinite(limitNum) && limitNum > 0;
      const offset = Number.isFinite(offsetNum) && offsetNum > 0 ? Math.floor(offsetNum) : 0;
      if (hasLimit) {
        list = list.slice(offset, offset + Math.floor(limitNum));
      } else if (offset > 0) {
        list = list.slice(offset);
      }

      res.json({ devotees: list, total });
    } catch (err) {
      next(err);
    }
  });

  // Anniversary dataset for the Anniversaries page. It reuses the cached
  // devotee rows, drops devotees already removed from the anniversary tab, and
  // returns only anniversary records instead of the whole directory (~1 MB).
  router.get('/anniversaries', async (_req, res, next) => {
    try {
      const refDate = getLocalToday();
      const year = refDate.getFullYear();
      const rows = await getDevoteeRows(db, year);

      const removedMap = new Map();
      const parcelMap = new Map();
      const wishedMap = new Map();
      for (const row of rows) {
        removedMap.set(Number(row.id), row.removed_categories || []);
        if (row.parcel_gift_status) parcelMap.set(Number(row.id), row.parcel_gift_status);
        if (row.wish_year !== null && row.wish_year !== undefined) {
          wishedMap.set(String(row.id), {
            channel: row.wish_channel,
            gift_status: row.wish_gift_status,
          });
        }
      }

      // Explicit married-couple relationships take precedence over the
      // name-based de-duplication done by the client. The spouse (Member B) is
      // never returned as a separate anniversary row.
      const coupleRes = await db
        .query(`SELECT * FROM devotee_couples WHERE status = 'Active'`)
        .catch(() => ({ rows: [] }));
      const rowsById = new Map(rows.map((row) => [Number(row.id), row]));
      const coupleByPrimary = new Map();
      const coupleSecondaryIds = new Set();
      for (const couple of coupleRes.rows) {
        coupleByPrimary.set(Number(couple.primary_devotee_id), couple);
        coupleSecondaryIds.add(Number(couple.spouse_devotee_id));
      }

      // Keep in sync with the fields used by client/src/pages/Anniversaries.jsx.
      const FIELDS = [
        'id', 'devotee_id', 'full_name', 'initiated_name', 'spiritual_name',
        'spouses_name', 'spouse_photo', 'contact_no', 'phone', 'whatsapp_no',
        'town_city', 'city', 'full_address', 'address', 'photo_url', 'is_verified',
        'verified_at', 'verified_by_name', 'status', 'marital_status', 'dob',
        'anniversary_date', 'anniversary_iso', 'anniversary_month',
        'anniversary_day', 'days_until_anniversary', 'birth_month', 'birth_day',
        'birthday_parcel_created', 'anniversary_parcel_created',
        'anniversary_parcel_delivered', 'gift_status', 'removed_categories',
      ];
      const pick = (row) => {
        const out = {};
        for (const key of FIELDS) if (row[key] !== undefined) out[key] = row[key];
        return out;
      };

      const list = rows
        .filter(
          (r) =>
            String(r.anniversary_date || '').trim() !== '' &&
            !(r.removed_categories || []).includes('anniversary') &&
            !coupleSecondaryIds.has(Number(r.id))
        )
        .map((r) => {
          const couple = coupleByPrimary.get(Number(r.id));
          const rowForEnrich =
            couple?.anniversary_date && String(couple.anniversary_date).trim()
              ? { ...r, anniversary_date: couple.anniversary_date }
              : r;
          const out = pick(
            enrichDevotee(rowForEnrich, wishedMap, refDate, removedMap, parcelMap)
          );

          if (couple) {
            const spouseRow = rowsById.get(Number(couple.spouse_devotee_id));
            out.couple = {
              id: couple.id,
              anniversary_date: couple.anniversary_date || out.anniversary_date,
              primary_devotee_id: couple.primary_devotee_id,
              spouse_devotee_id: couple.spouse_devotee_id,
              spouse: {
                id: couple.spouse_devotee_id,
                devotee_id: spouseRow?.devotee_id || '',
                full_name: spouseRow?.full_name || couple.spouse_name || '',
                initiated_name: spouseRow?.initiated_name || '',
                spiritual_name: spouseRow?.spiritual_name || '',
                photo_url: normalizePhotoUrl(spouseRow?.upload_your_passport_size_photo),
                contact_no: spouseRow?.contact_no ? String(spouseRow.contact_no) : '',
                spouse_photo: normalizePhotoUrl(spouseRow?.spouse_photo),
              },
            };
          }
          return out;
        });

      res.json({ devotees: list, total: list.length });
    } catch (err) {
      next(err);
    }
  });

  router.get('/cities', async (_req, res, next) => {
    try {
      const result = await db.query(`
        SELECT DISTINCT TRIM(town_city) AS city
          FROM devotee_data
         WHERE deleted_at IS NULL AND town_city IS NOT NULL AND TRIM(town_city) <> ''
         ORDER BY city ASC
      `);
      res.json({ cities: result.rows.map((r) => r.city) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/next-id', async (_req, res, next) => {
    try {
      const next_id = await generateNextId();
      res.json({ next_id });
    } catch (err) {
      next(err);
    }
  });

  router.get('/mentors', async (_req, res, next) => {
    try {
      const result = await db.query(`
        SELECT id, mentor_name, is_active, phone, email, notes
          FROM mentors
         WHERE is_active = TRUE
         ORDER BY mentor_name ASC
      `);
      res.json({
        mentors: result.rows.map((r) => ({
          id: r.id,
          name: r.mentor_name,
          mentor_name: r.mentor_name,
          phone: r.phone,
          email: r.email,
          notes: r.notes,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/removals/list', async (_req, res, next) => {
    try {
      const [activeRes, historyRes] = await Promise.all([
        db.query(`
          SELECT
            r.id AS removal_id,
            r.category,
            r.reason,
            r.reason_code,
            r.notes,
            r.status,
            r.merged_devotee_id,
            r.couple_id,
            r.removed_by_name,
            r.removed_at,
            d.id,
            d.sl_no,
            d.devotee_id,
            d.full_name,
            d.initiated_name,
            d.spouses_name,
            d.contact_no,
            d.town_city,
            d.full_address,
            d.dob,
            d.anniversary_date,
            d.is_verified,
            d.verified_by_name,
            d.verified_at,
            d.upload_your_passport_size_photo,
            m.full_name AS merged_full_name,
            m.devotee_id AS merged_devotee_code,
            c.anniversary_date AS couple_anniversary_date
          FROM devotee_removals r
          JOIN devotee_data d ON d.id = r.devotee_id
          LEFT JOIN devotee_data m ON m.id = r.merged_devotee_id
          LEFT JOIN devotee_couples c ON c.id = r.couple_id
          WHERE d.deleted_at IS NULL
          ORDER BY r.removed_at DESC
        `),
        db
          .query(`
            SELECT
              h.id AS history_id,
              h.action,
              h.category,
              h.reason,
              h.reason_code,
              h.notes,
              h.status,
              h.merged_devotee_id,
              h.merged_devotee_name,
              h.merged_devotee_code,
              h.couple_id,
              h.removed_by_name,
              h.removed_at,
              h.devotee_id AS id,
              h.devotee_id AS devotee_pk,
              COALESCE(h.devotee_code, d.devotee_id) AS devotee_id,
              COALESCE(h.devotee_name, d.full_name) AS full_name,
              d.initiated_name,
              d.spouses_name,
              d.contact_no,
              d.town_city,
              d.upload_your_passport_size_photo,
              d.is_verified,
              d.verified_by_name,
              d.verified_at
            FROM devotee_removal_history h
            LEFT JOIN devotee_data d ON d.id = h.devotee_id
            ORDER BY h.removed_at DESC
            LIMIT 1000
          `)
          .catch(() => ({ rows: [] })),
      ]);

      const decorate = (row) => ({
        ...row,
        contact_no: row.contact_no ? String(row.contact_no) : '',
        phone: row.contact_no ? String(row.contact_no) : '',
        photo_url: normalizePhotoUrl(row.upload_your_passport_size_photo),
        reason_label: removalReasonLabel(row.reason_code, row.reason),
      });

      const removals = activeRes.rows.map(decorate);
      const history = historyRes.rows.map(decorate);
      res.json({ removals, history });
    } catch (err) {
      next(err);
    }
  });

  // Active married-couple relationships. Member A (primary) is the shared
  // anniversary recipient; Member B (spouse) remains a full profile.
  router.get('/couples', async (_req, res, next) => {
    try {
      const result = await db.query(`
        SELECT
          c.id,
          c.primary_devotee_id,
          c.spouse_devotee_id,
          c.anniversary_date,
          c.status,
          c.primary_name,
          c.spouse_name,
          c.created_by_name,
          c.created_at,
          c.updated_at,
          p.devotee_id AS primary_code,
          p.initiated_name AS primary_initiated_name,
          p.contact_no AS primary_contact_no,
          p.town_city AS primary_town_city,
          p.upload_your_passport_size_photo AS primary_photo,
          s.devotee_id AS spouse_code,
          s.initiated_name AS spouse_initiated_name,
          s.contact_no AS spouse_contact_no,
          s.town_city AS spouse_town_city,
          s.upload_your_passport_size_photo AS spouse_photo
        FROM devotee_couples c
        JOIN devotee_data p ON p.id = c.primary_devotee_id AND p.deleted_at IS NULL
        JOIN devotee_data s ON s.id = c.spouse_devotee_id AND s.deleted_at IS NULL
        WHERE c.status = 'Active'
        ORDER BY c.updated_at DESC
      `);
      const couples = result.rows.map((row) => ({
        ...row,
        primary_photo_url: normalizePhotoUrl(row.primary_photo),
        spouse_photo_url: normalizePhotoUrl(row.spouse_photo),
        primary_contact_no: row.primary_contact_no ? String(row.primary_contact_no) : '',
        spouse_contact_no: row.spouse_contact_no ? String(row.spouse_contact_no) : '',
      }));
      res.json({ couples });
    } catch (err) {
      next(err);
    }
  });


  // ── Recycle Bin ────────────────────────────────────────────────────────────
  // Deletes are soft (deleted_at), so a full row plus its wishes, parcels and
  // removal entries survive until an admin permanently deletes it.

  router.get('/recycle-bin', requirePermission('devotees_edit'), async (_req, res, next) => {
    try {
      const result = await db.query(`
        SELECT d.*,
               (SELECT COUNT(*)::int FROM devotee_birthday_wishes w
                 WHERE w.devotee_id = d.id::text) AS wish_count,
               (SELECT COUNT(*)::int FROM parcels p
                 WHERE p.devotee_id = d.id) AS parcel_count,
               (SELECT COUNT(*)::int FROM devotee_removals r
                 WHERE r.devotee_id = d.id) AS removal_count
          FROM devotee_data d
         WHERE d.deleted_at IS NOT NULL
         ORDER BY d.deleted_at DESC
      `);
      const devotees = result.rows.map((row) => ({
        id: row.id,
        sl_no: row.sl_no,
        devotee_id: row.devotee_id || `ISKCON_DGP_${String(row.id).padStart(3, '0')}`,
        full_name: row.full_name,
        initiated_name: row.initiated_name,
        contact_no: row.contact_no ? String(row.contact_no) : '',
        phone: row.contact_no ? String(row.contact_no) : '',
        town_city: row.town_city,
        dob: row.dob,
        gender: row.gender,
        photo_url: normalizePhotoUrl(row.upload_your_passport_size_photo),
        deleted_at: row.deleted_at,
        deleted_by_name: row.deleted_by_name,
        wish_count: row.wish_count,
        parcel_count: row.parcel_count,
        removal_count: row.removal_count,
        is_verified: row.is_verified,
        verified_by_name: row.verified_by_name,
        verified_at: row.verified_at,
      }));
      res.json({ devotees, total: devotees.length });
    } catch (err) {
      next(err);
    }
  });

  router.post('/recycle-bin/:id/restore', adminOnly, async (req, res, next) => {
    try {
      const targetId = Number(req.params.id);
      const result = await db.query(
        `UPDATE devotee_data
            SET deleted_at = NULL, deleted_by_name = NULL
          WHERE id = $1 AND deleted_at IS NOT NULL
          RETURNING id, devotee_id, full_name`,
        [targetId]
      );
      const restored = result.rows[0];
      if (!restored) {
        return res.status(404).json({ error: 'Deleted devotee not found' });
      }
      await logAudit(
        db,
        req.user,
        'RESTORE_DEVOTEE',
        'devotee_data',
        targetId,
        `Restored ${restored.full_name} (${restored.devotee_id}) from Recycle Bin`
      );
      res.json({ ok: true, devotee: restored });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/recycle-bin/:id', adminOnly, async (req, res, next) => {
    try {
      if (req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Only an admin can permanently delete a record' });
      }
      const targetId = Number(req.params.id);
      const result = await db.query(
        `DELETE FROM devotee_data
          WHERE id = $1 AND deleted_at IS NOT NULL
          RETURNING id, devotee_id, full_name`,
        [targetId]
      );
      const removed = result.rows[0];
      if (!removed) {
        return res.status(404).json({ error: 'Deleted devotee not found' });
      }
      await db.query('DELETE FROM devotee_birthday_wishes WHERE devotee_id = $1', [String(targetId)]);
      await logAudit(
        db,
        req.user,
        'PERMANENT_DELETE_DEVOTEE',
        'devotee_data',
        targetId,
        `Permanently deleted ${removed.full_name} (${removed.devotee_id}) from Recycle Bin`
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ── Member relationship helpers ───────────────────────────────────────────
  // Copy only values that are missing on the surviving profile. Existing data
  // on the target is never overwritten.
  const SAFE_MERGE_FIELDS = [
    'fathers_name',
    'spouses_name',
    'dob',
    'gender',
    'contact_no',
    'whatsapp_no',
    'blood_group',
    'town_city',
    'full_address',
    'teacher_name',
    'spiritual_master',
    'initiated_name',
    'first_initiation_date',
    'second_initiation_date',
    'anniversary_date',
    'upload_your_passport_size_photo',
    'marital_status',
    'spouse_photo',
  ];

  async function copyMissingProfileFields(client, source, target) {
    const assignments = [];
    const values = [];
    for (const field of SAFE_MERGE_FIELDS) {
      const targetValue = target[field];
      const sourceValue = source[field];
      const targetEmpty =
        targetValue === null ||
        targetValue === undefined ||
        String(targetValue).trim() === '';
      const sourceHas =
        sourceValue !== null &&
        sourceValue !== undefined &&
        String(sourceValue).trim() !== '';
      if (targetEmpty && sourceHas) {
        values.push(sourceValue);
        assignments.push(`${field} = $${values.length}`);
      }
    }
    if (assignments.length === 0) return [];
    values.push(target.id);
    await client.query(
      `UPDATE devotee_data SET ${assignments.join(', ')} WHERE id = $${values.length}`,
      values
    );
    return assignments.map((entry) => entry.split(' = ')[0]);
  }

  async function upsertCouple(client, primary, spouse, anniversaryDate, user) {
    const userName = user.name || user.username;
    const iso = normalizeAnniversaryDateInput(anniversaryDate);
    await client.query(
      `UPDATE devotee_couples
          SET status = 'Archived', updated_by = $1, updated_by_name = $2, updated_at = NOW()
        WHERE status = 'Active'
          AND (primary_devotee_id = ANY($3::int[]) OR spouse_devotee_id = ANY($3::int[]))`,
      [user.id, userName, [primary.id, spouse.id]]
    );
    const result = await client.query(
      `INSERT INTO devotee_couples (
         primary_devotee_id, spouse_devotee_id, anniversary_date, anniversary_date_iso,
         status, primary_name, spouse_name, created_by, created_by_name, updated_by, updated_by_name
       ) VALUES ($1, $2, $3, $4, 'Active', $5, $6, $7, $8, $7, $8)
       ON CONFLICT (primary_devotee_id, spouse_devotee_id) DO UPDATE SET
         anniversary_date = EXCLUDED.anniversary_date,
         anniversary_date_iso = EXCLUDED.anniversary_date_iso,
         status = 'Active',
         primary_name = EXCLUDED.primary_name,
         spouse_name = EXCLUDED.spouse_name,
         updated_by = EXCLUDED.updated_by,
         updated_by_name = EXCLUDED.updated_by_name,
         updated_at = NOW()
       RETURNING *`,
      [
        primary.id,
        spouse.id,
        anniversaryDate,
        iso,
        primary.full_name,
        spouse.full_name,
        user.id,
        userName,
      ]
    );
    return result.rows[0];
  }

  // When two profiles are consolidated, any still-pending parcel for the
  // duplicate/spouse is either transferred to the surviving member or archived
  // if the survivor already has the same parcel. Delivered history is untouched.
  async function consolidatePendingParcels(client, source, target, category, user) {
    const year = getLocalToday().getFullYear();
    const filter = createParcelCategoryFilter(category);
    const params = [year, source.id];
    let categorySql = '';
    if (filter) {
      params.push(filter.parcelCategory, filter.occasionLike);
      categorySql = `AND (p.parcel_category = $3 OR COALESCE(p.occasion, '') ILIKE $4)`;
    }

    const sourceParcels = await client.query(
      `SELECT
         p.id,
         p.parcel_code,
         p.parcel_category,
         COALESCE(p.occasion, '') AS occasion,
         p.workflow_status
       FROM parcels p
      WHERE p.parcel_year = $1
        AND p.devotee_id = $2
        AND COALESCE(p.is_archived, FALSE) = FALSE
        AND p.gift_status <> 'none'
        AND p.workflow_status NOT IN ('Delivered', 'Returned', 'Failed')
        ${categorySql}
      ORDER BY p.id ASC`,
      params
    );
    if (sourceParcels.rows.length === 0) return;

    const historyCheck = await client
      .query("SELECT to_regclass('public.parcel_history') AS tbl")
      .catch(() => ({ rows: [{ tbl: null }] }));
    const hasParcelHistory = Boolean(historyCheck.rows[0]?.tbl);
    const userName = user.name || user.username;

    for (const parcel of sourceParcels.rows) {
      const targetParcel = await client.query(
        `SELECT id, parcel_code
           FROM parcels
          WHERE devotee_id = $1
            AND parcel_year = $2
            AND parcel_category = $3
            AND COALESCE(occasion, '') = $4
            AND COALESCE(is_archived, FALSE) = FALSE
            AND gift_status <> 'none'
            AND workflow_status NOT IN ('Delivered', 'Returned', 'Failed')
          ORDER BY id DESC
          LIMIT 1`,
        [target.id, year, parcel.parcel_category, parcel.occasion]
      );

      if (targetParcel.rows.length > 0) {
        const survivor = targetParcel.rows[0];
        await client.query(
          `UPDATE parcels
              SET is_archived = TRUE,
                  updated_by = $1,
                  updated_by_name = $2,
                  updated_at = NOW(),
                  remarks = LEFT(
                    COALESCE(remarks, '') || $3,
                    500
                  )
            WHERE id = $4`,
          [
            user.id,
            userName,
            ` [Archived: duplicate parcel merged into ${survivor.parcel_code || 'active parcel'}]`,
            parcel.id,
          ]
        );
        if (hasParcelHistory) {
          await client.query(
            `INSERT INTO parcel_history
               (parcel_id, action, from_status, to_status, details, changed_by, changed_by_name)
             VALUES ($1, 'PARCEL_ARCHIVED_DUPLICATE', $2, 'Archived', $3, $4, $5)`,
            [
              parcel.id,
              parcel.workflow_status,
              `Archived duplicate pending parcel while merging profiles; survivor ${survivor.parcel_code || survivor.id}`,
              user.id,
              userName,
            ]
          );
        }
      } else {
        await client.query(
          `UPDATE parcels
              SET devotee_id = $1,
                  devotee_code = $2,
                  full_name = $3,
                  contact_no = $4,
                  town_city = $5,
                  full_address = $6,
                  updated_by = $7,
                  updated_by_name = $8,
                  updated_at = NOW(),
                  remarks = LEFT(
                    COALESCE(remarks, '') || $9,
                    500
                  )
            WHERE id = $10`,
          [
            target.id,
            target.devotee_id || '',
            target.full_name || '',
            target.contact_no ? String(target.contact_no) : '',
            target.town_city || '',
            target.full_address || '',
            user.id,
            userName,
            ` [Transferred from ${source.full_name || 'merged profile'}]`,
            parcel.id,
          ]
        );
        if (hasParcelHistory) {
          await client.query(
            `INSERT INTO parcel_history
               (parcel_id, action, from_status, to_status, details, changed_by, changed_by_name)
             VALUES ($1, 'PARCEL_TRANSFERRED_TO_SURVIVOR', $2, $2, $3, $4, $5)`,
            [
              parcel.id,
              parcel.workflow_status,
              `Pending parcel transferred from ${source.full_name || 'merged profile'} to ${target.full_name || 'surviving profile'}`,
              user.id,
              userName,
            ]
          );
        }
      }
    }
  }

  async function archiveCouplesForMember(client, devoteeId, user, reason) {
    const result = await client.query(
      `UPDATE devotee_couples
          SET status = 'Archived', updated_by = $1, updated_by_name = $2, updated_at = NOW()
        WHERE status = 'Active'
          AND (primary_devotee_id = $3 OR spouse_devotee_id = $3)
        RETURNING id`,
      [user.id, user.name || user.username, devoteeId]
    );
    return result.rows.map((row) => row.id);
  }

  async function logRemovalHistory(client, payload) {
    const result = await client.query(
      `INSERT INTO devotee_removal_history (
         removal_id, devotee_id, devotee_name, devotee_code, category,
         reason_code, reason, notes, status, merged_devotee_id, merged_devotee_name,
         merged_devotee_code, couple_id, action, removed_by, removed_by_name,
         removed_at, metadata
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9, $10, $11,
         $12, $13, $14, $15, $16,
         NOW(), $17
       )
       RETURNING *`,
      [
        payload.removalId || null,
        payload.devoteeId || null,
        payload.devoteeName || null,
        payload.devoteeCode || null,
        payload.category,
        payload.reasonCode || null,
        payload.reason || null,
        payload.notes || null,
        payload.status || 'Removed',
        payload.mergedDevoteeId || null,
        payload.mergedDevoteeName || null,
        payload.mergedDevoteeCode || null,
        payload.coupleId || null,
        payload.action || 'removed',
        payload.user?.id || null,
        payload.user?.name || payload.user?.username || null,
        payload.metadata ? JSON.stringify(payload.metadata) : null,
      ]
    );
    return result.rows[0];
  }

  router.post('/:id/remove-from-tab', requirePermission('devotees_edit', 'removals'), async (req, res, next) => {
    const targetId = Number(req.params.id);
    const category = String(req.body?.category || '').trim().toLowerCase();
    const reasonCode = String(req.body?.reason_code || '').trim().toLowerCase();
    const customReason = req.body?.reason ? String(req.body.reason).trim() : '';
    const notes = req.body?.notes ? String(req.body.notes).trim().slice(0, 2000) : null;
    const mergedRaw =
      req.body?.merged_devotee_id ?? req.body?.mergedDevoteeId ?? null;
    const mergedId =
      mergedRaw !== null && mergedRaw !== undefined && String(mergedRaw).trim() !== ''
        ? Number(mergedRaw)
        : null;
    const anniversaryInput = normalizeAnniversaryDateInput(req.body?.anniversary_date);

    try {
      if (!REMOVAL_CATEGORIES.includes(category)) {
        return res
          .status(400)
          .json({ error: 'Invalid category (must be birthday, anniversary, or parcel)' });
      }
      if (!REMOVAL_REASON_LABELS[reasonCode]) {
        return res.status(400).json({ error: 'Please select a reason for removal' });
      }
      if (reasonCode === 'other' && !customReason) {
        return res.status(400).json({ error: 'Please describe the custom removal reason' });
      }
      if (reasonCode === 'married_consolidation' && category !== 'anniversary') {
        return res.status(400).json({
          error: 'Married – Anniversary Consolidation is only available for Anniversaries',
        });
      }
      if (
        (reasonCode === 'married_consolidation' || reasonCode === 'duplicate') &&
        !mergedId
      ) {
        return res.status(400).json({
          error:
            reasonCode === 'married_consolidation'
              ? 'Please select the primary member to merge this anniversary with'
              : 'Please select the existing member this duplicate should merge into',
        });
      }
      if (mergedId && mergedId === targetId) {
        return res.status(400).json({ error: 'A member cannot be merged with themselves' });
      }

      const client = await db.connect();
      try {
        await client.query('BEGIN');

        const sourceRes = await client.query(
          `SELECT * FROM devotee_data
            WHERE id = $1 AND deleted_at IS NULL
            FOR UPDATE`,
          [targetId]
        );
        const source = sourceRes.rows[0];
        if (!source) throw httpError(404, 'Devotee not found');

        let mergedTarget = null;
        if (mergedId) {
          const targetRes = await client.query(
            `SELECT * FROM devotee_data
              WHERE id = $1 AND deleted_at IS NULL
              FOR UPDATE`,
            [mergedId]
          );
          mergedTarget = targetRes.rows[0];
          if (!mergedTarget) throw httpError(404, 'Selected member not found');
          const alreadyRemoved = await client.query(
            `SELECT 1 FROM devotee_removals WHERE devotee_id = $1 AND category = $2`,
            [mergedTarget.id, category]
          );
          if (alreadyRemoved.rows.length > 0) {
            throw httpError(
              400,
              `${mergedTarget.full_name} is already removed from ${category}. Restore that member first.`
            );
          }
        }

        const reasonText =
          reasonCode === 'other'
            ? customReason
            : removalReasonLabel(reasonCode, customReason);

        let status = REMOVAL_STATUS_BY_REASON[reasonCode] || 'Removed';
        if (reasonCode === 'info_updated' && !mergedTarget) status = 'Archived';

        let couple = null;
        let anniversaryDate = anniversaryInput;

        if (reasonCode === 'married_consolidation') {
          anniversaryDate =
            anniversaryDate ||
            normalizeAnniversaryDateInput(mergedTarget.anniversary_date) ||
            normalizeAnniversaryDateInput(source.anniversary_date);
          if (!anniversaryDate) {
            throw httpError(400, 'Please provide the couple’s wedding anniversary date');
          }

          couple = await upsertCouple(client, mergedTarget, source, anniversaryDate, req.user);

          await client.query(
            `UPDATE devotee_data
                SET spouses_name = $1,
                    marital_status = 'Married',
                    anniversary_date = $2
              WHERE id = $3`,
            [source.full_name, anniversaryDate, mergedTarget.id]
          );
          await client.query(
            `UPDATE devotee_data
                SET spouses_name = $1,
                    marital_status = 'Married',
                    anniversary_date = $2
              WHERE id = $3`,
            [mergedTarget.full_name, anniversaryDate, source.id]
          );

          await consolidatePendingParcels(
            client,
            source,
            mergedTarget,
            'anniversary',
            req.user
          );
        } else if (mergedTarget) {
          // Duplicate / information-updated merges: fill only empty fields on
          // the surviving profile and consolidate still-pending parcels.
          await copyMissingProfileFields(client, source, mergedTarget);
          await consolidatePendingParcels(
            client,
            source,
            mergedTarget,
            category,
            req.user
          );
        } else if (category === 'anniversary') {
          // Removing the primary member of a couple must not leave an active
          // relationship pointing at a removed anniversary recipient.
          const archivedCouples = await archiveCouplesForMember(
            client,
            source.id,
            req.user,
            reasonCode
          );
          couple = archivedCouples.length
            ? { archived: true, ids: archivedCouples }
            : null;
        }

        const removalRes = await client.query(
          `INSERT INTO devotee_removals (
             devotee_id, category, reason, reason_code, notes, status,
             merged_devotee_id, couple_id, removed_by, removed_by_name,
             removed_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10,
             NOW(), NOW()
           )
           ON CONFLICT (devotee_id, category) DO UPDATE SET
             reason = EXCLUDED.reason,
             reason_code = EXCLUDED.reason_code,
             notes = EXCLUDED.notes,
             status = EXCLUDED.status,
             merged_devotee_id = EXCLUDED.merged_devotee_id,
             couple_id = EXCLUDED.couple_id,
             removed_by = EXCLUDED.removed_by,
             removed_by_name = EXCLUDED.removed_by_name,
             removed_at = NOW(),
             updated_at = NOW()
           RETURNING *`,
          [
            source.id,
            category,
            reasonText,
            reasonCode,
            notes,
            status,
            mergedTarget?.id || null,
            couple?.id || null,
            req.user.id,
            req.user.name || req.user.username,
          ]
        );
        const removal = removalRes.rows[0];

        const historyRow = await logRemovalHistory(client, {
          removalId: removal.id,
          devoteeId: source.id,
          devoteeName: source.full_name,
          devoteeCode: source.devotee_id,
          category,
          reasonCode,
          reason: reasonText,
          notes,
          status,
          mergedDevoteeId: mergedTarget?.id || null,
          mergedDevoteeName: mergedTarget?.full_name || null,
          mergedDevoteeCode: mergedTarget?.devotee_id || null,
          coupleId: couple?.id || null,
          action: 'removed',
          user: req.user,
          metadata: {
            reason_label: reasonText,
            anniversary_date: anniversaryDate || null,
            source_name: source.full_name,
            merged_name: mergedTarget?.full_name || null,
          },
        });

        let auditDetails = `Moved ${source.full_name} (${source.devotee_id || `#${source.id}`}) from ${category} to Removal History · ${reasonText}`;
        let auditAction = 'REMOVE_FROM_TAB';
        if (reasonCode === 'married_consolidation') {
          auditAction = 'MERGE_ANNIVERSARY_COUPLE';
          auditDetails = `Linked ${source.full_name} (${source.devotee_id || `#${source.id}`}) as spouse of ${mergedTarget.full_name} (${mergedTarget.devotee_id || `#${mergedTarget.id}`}) with shared anniversary ${anniversaryDate}. Member A remains the anniversary parcel recipient.`;
        } else if (reasonCode === 'duplicate') {
          auditAction = 'MERGE_DUPLICATE_MEMBER';
          auditDetails = `Merged duplicate ${source.full_name} (${source.devotee_id || `#${source.id}`}) into ${mergedTarget.full_name} (${mergedTarget.devotee_id || `#${mergedTarget.id}`}) from ${category}.`;
        } else if (reasonCode === 'info_updated') {
          auditAction = 'ARCHIVE_UPDATED_MEMBER';
          auditDetails = `Archived updated profile ${source.full_name} (${source.devotee_id || `#${source.id}`}) from ${category}${mergedTarget ? ` and linked it to ${mergedTarget.full_name}` : ''}.`;
        }
        if (notes) auditDetails += ` Notes: ${notes}`;
        await logAudit(client, req.user, auditAction, 'DEVOTEE', source.id, auditDetails);

        await client.query('COMMIT');

        res.json({
          ok: true,
          devotee_id: source.id,
          category,
          status,
          reason_code: reasonCode,
          reason_label: reasonText,
          merged_devotee_id: mergedTarget?.id || null,
          merged_devotee_name: mergedTarget?.full_name || null,
          couple: couple && !couple.archived
            ? {
                id: couple.id,
                primary_devotee_id: couple.primary_devotee_id,
                spouse_devotee_id: couple.spouse_devotee_id,
                anniversary_date: couple.anniversary_date,
              }
            : null,
          removal,
          history: historyRow,
        });
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ error: err.message });
      }
      next(err);
    }
  });

  router.delete('/:id/remove-from-tab/:category', requirePermission('devotees_edit', 'removals'), async (req, res, next) => {
    const targetId = Number(req.params.id);
    const category = String(req.params.category || '').trim().toLowerCase();
    try {
      if (!REMOVAL_CATEGORIES.includes(category)) {
        return res.status(400).json({ error: 'Invalid category' });
      }

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const devRes = await client.query(
          `SELECT id, devotee_id, full_name FROM devotee_data
            WHERE id = $1 AND deleted_at IS NULL
            FOR UPDATE`,
          [targetId]
        );
        const devotee = devRes.rows[0];
        if (!devotee) throw httpError(404, 'Devotee not found');

        const removalRes = await client.query(
          `SELECT * FROM devotee_removals
            WHERE devotee_id = $1 AND category = $2
            FOR UPDATE`,
          [targetId, category]
        );
        const removal = removalRes.rows[0] || null;

        if (removal?.couple_id) {
          await client.query(
            `UPDATE devotee_couples
                SET status = 'Archived',
                    updated_by = $1,
                    updated_by_name = $2,
                    updated_at = NOW()
              WHERE id = $3 AND status = 'Active'`,
            [req.user.id, req.user.name || req.user.username, removal.couple_id]
          );
        }

        await client.query(
          'DELETE FROM devotee_removals WHERE devotee_id = $1 AND category = $2',
          [targetId, category]
        );

        await logRemovalHistory(client, {
          removalId: removal?.id || null,
          devoteeId: devotee.id,
          devoteeName: devotee.full_name,
          devoteeCode: devotee.devotee_id,
          category,
          reasonCode: removal?.reason_code || null,
          reason: removal?.reason || null,
          notes: removal?.notes || null,
          status: 'Active',
          mergedDevoteeId: removal?.merged_devotee_id || null,
          coupleId: removal?.couple_id || null,
          action: 'restored',
          user: req.user,
          metadata: { restored_from_status: removal?.status || null },
        });

        await logAudit(
          client,
          req.user,
          'RESTORE_TO_TAB',
          'DEVOTEE',
          targetId,
          `Restored ${devotee.full_name} (#${targetId}) back to ${category}`
        );

        await client.query('COMMIT');
        res.json({ ok: true, devotee_id: targetId, category });
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ error: err.message });
      }
      next(err);
    }
  });

  router.get('/export/csv', async (_req, res, next) => {
    try {
      const refDate = getLocalToday();
      const rows = await getDevoteeRows(db, refDate.getFullYear());
      const wishedSet = new Map(
        rows
          .filter((r) => r.wish_year !== null && r.wish_year !== undefined)
          .map((r) => [String(r.id), { channel: r.wish_channel, gift_status: r.wish_gift_status }])
      );
      const list = rows.map((r) => enrichDevotee(r, wishedSet, refDate));

      const headers = [
        'Devotee ID',
        'Full Name',
        'Fathers Name',
        'Spouses Name',
        'Initiated Name',
        'Contact No',
        'WhatsApp No',
        'DOB',
        'Age',
        'Days Until Birthday',
        'Gender',
        'Blood Group',
        'Town / City',
        'Full Address',
        'Teacher Name',
        'Spiritual Master',
        'First Initiation Date',
        'Second Initiation Date',
        'Anniversary Date',
        'Wished This Year',
      ];

      const escapeCsv = (val) => {
        const str = String(val ?? '');
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      };

      const csvLines = [
        headers.join(','),
        ...list.map((d) =>
          [
            d.devotee_id,
            d.full_name,
            d.fathers_name,
            d.spouses_name,
            d.initiated_name,
            d.contact_no,
            d.whatsapp_no,
            d.dob,
            d.age,
            d.days_until_birthday,
            d.gender,
            d.blood_group,
            d.town_city,
            d.full_address,
            d.teacher_name,
            d.spiritual_master,
            d.first_initiation_date,
            d.second_initiation_date,
            d.anniversary_date,
            d.wished_this_year ? 'Yes' : 'No',
          ]
            .map(escapeCsv)
            .join(',')
        ),
      ];

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="devotees_iskcon_durgapur.csv"');
      res.send('\uFEFF' + csvLines.join('\r\n'));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const result = await db.query(
        'SELECT * FROM devotee_data WHERE id = $1 AND deleted_at IS NULL',
        [Number(req.params.id)]
      );
      const row = result.rows[0];
      if (!row) return res.status(404).json({ error: 'Devotee not found' });
      const refDate = getLocalToday();
      const wishedSet = await getWishedSet(refDate.getFullYear());
      res.json({ devotee: enrichDevotee(row, wishedSet, refDate) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', adminOnly, async (req, res, next) => {
    try {
      await ensureLocationSchemaOnce(db).catch((err) =>
        console.error('Location schema warning:', err?.message)
      );
      const {
        devotee_id,
        full_name,
        fathers_name,
        spouses_name,
        dob,
        gender,
        contact_no,
        phone,
        whatsapp_no,
        blood_group,
        town_city,
        city,
        full_address,
        address,
        area,
        sub_area,
        pin_code,
        teacher_name,
        spiritual_master,
        initiated_name,
        spiritual_name,
        first_initiation_date,
        second_initiation_date,
        anniversary_date,
        upload_your_passport_size_photo,
        photo_url,
        marital_status,
        spouse_photo,
        status,
      } = req.body || {};

      const contactBigint = parsePhoneBigint(contact_no || phone);
      if (!full_name || !contactBigint || !dob) {
        return res.status(400).json({ error: 'Full name, contact number, and date of birth are required' });
      }
      if (!parseDob(dob)) {
        return res.status(400).json({ error: 'Please provide a valid date of birth' });
      }

      if (!req.body.allowDuplicate) {
        const cleanName = String(full_name).trim().replace(/\s+/g, ' ').toLowerCase();
        const cleanDob = String(dob).trim();
        const p10 = String(contactBigint).slice(-10);
        const waBigint = parsePhoneBigint(whatsapp_no);
        const wa10 = waBigint ? String(waBigint).slice(-10) : '';

        const [devCheck, appCheck] = await Promise.all([
          db.query(
            `SELECT id, devotee_id, full_name, contact_no, whatsapp_no, dob
             FROM devotee_data WHERE deleted_at IS NULL`
          ),
          db.query(
            `SELECT id, full_name, contact_no, whatsapp_no, dob
             FROM devotee_applications WHERE status = 'pending'`
          ),
        ]);

        const matchDev = devCheck.rows.find((d) => {
          const dp = String(d.contact_no || '').replace(/\D/g, '').slice(-10);
          const dwa = String(d.whatsapp_no || '').replace(/\D/g, '').slice(-10);
          const dn = String(d.full_name || '').trim().replace(/\s+/g, ' ').toLowerCase();
          const dd = String(d.dob || '').trim();
          const phoneHit =
            (p10 && (p10 === dp || p10 === dwa)) ||
            (wa10 && (wa10 === dp || wa10 === dwa));
          const nameDobHit = cleanName === dn && cleanDob === dd;
          return phoneHit || nameDobHit;
        });

        if (matchDev) {
          return res.status(409).json({
            error: `Duplicate entry avoided: "${matchDev.full_name}" (${matchDev.devotee_id || `#${matchDev.id}`}) already exists in the Devotees database.`,
          });
        }

        const matchApp = appCheck.rows.find((a) => {
          const ap = String(a.contact_no || '').replace(/\D/g, '').slice(-10);
          const awa = String(a.whatsapp_no || '').replace(/\D/g, '').slice(-10);
          const an = String(a.full_name || '').trim().replace(/\s+/g, ' ').toLowerCase();
          const ad = String(a.dob || '').trim();
          const phoneHit =
            (p10 && (p10 === ap || p10 === awa)) ||
            (wa10 && (wa10 === ap || wa10 === awa));
          const nameDobHit = cleanName === an && cleanDob === ad;
          return phoneHit || nameDobHit;
        });

        if (matchApp) {
          return res.status(409).json({
            error: `Duplicate entry avoided: A pending application for "${matchApp.full_name}" (APP-${matchApp.id}) already exists.`,
          });
        }
      }

      const finalDevoteeId = devotee_id
        ? String(devotee_id).trim().toUpperCase()
        : await generateNextId();

      const dup = await db.query('SELECT devotee_id FROM devotee_data WHERE devotee_id = $1', [
        finalDevoteeId,
      ]);
      if (dup.rows.length > 0) {
        return res.status(409).json({ error: `Devotee ID "${finalDevoteeId}" already exists` });
      }

      const slRes = await db.query('SELECT COALESCE(MAX(sl_no), 0)::int + 1 AS next_sl FROM devotee_data');
      const nextSlNo = slRes.rows[0]?.next_sl || 1;

      const inserted = await db.query(
        `INSERT INTO devotee_data (
          sl_no, devotee_id, full_name, fathers_name, spouses_name, dob, gender,
          contact_no, whatsapp_no, blood_group, town_city, full_address,
          teacher_name, spiritual_master, initiated_name,
          first_initiation_date, second_initiation_date, anniversary_date,
          upload_your_passport_size_photo, marital_status, spouse_photo,
          area, sub_area, pin_code, status
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11, $12,
          $13, $14, $15,
          $16, $17, $18,
          $19, $20, $21,
          $22, $23, $24, $25
        )
        RETURNING *`,
        [
          nextSlNo,
          finalDevoteeId,
          String(full_name).trim(),
          fathers_name ? String(fathers_name).trim() : null,
          spouses_name ? String(spouses_name).trim() : null,
          String(dob).trim(),
          gender || 'Male',
          contactBigint,
          parsePhoneBigint(whatsapp_no),
          blood_group ? String(blood_group).trim() : null,
          (town_city || city) ? String(town_city || city).trim() : null,
          (full_address || address) ? String(full_address || address).trim() : null,
          teacher_name ? String(teacher_name).trim() : null,
          spiritual_master ? String(spiritual_master).trim() : null,
          (initiated_name || spiritual_name) ? String(initiated_name || spiritual_name).trim() : null,
          first_initiation_date ? String(first_initiation_date).trim() : null,
          second_initiation_date ? String(second_initiation_date).trim() : null,
          anniversary_date ? String(anniversary_date).trim() : null,
          upload_your_passport_size_photo || photo_url || null,
          marital_status ? String(marital_status).trim() : null,
          spouse_photo || null,
          cleanText(area),
          cleanText(sub_area),
          cleanText(pin_code),
          status === 'inactive' ? 'inactive' : 'active',
        ]
      );

      const created = inserted.rows[0];
      if (created.area && created.pin_code) {
        await db
          .query(
            `INSERT INTO area_pin_codes (area, sub_area, pin_code)
             VALUES ($1, $2, $3)
             ON CONFLICT DO NOTHING`,
            [created.area, created.sub_area || '', created.pin_code]
          )
          .catch((err) => console.error('Area/PIN mapping warning:', err?.message));
      }
      const refDate = getLocalToday();
      const wishedSet = await getWishedSet(refDate.getFullYear());

      await logAudit(db, req.user, 'CREATE_DEVOTEE', 'DEVOTEE', null, `Registered ${created.full_name} (${created.devotee_id})`);
      res.status(201).json({ devotee: enrichDevotee(created, wishedSet, refDate) });
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/:id',
    adminOnly,
    async (req, res, next) => {
    try {
      await ensureLocationSchemaOnce(db).catch((err) =>
        console.error('Location schema warning:', err?.message)
      );
      const targetId = Number(req.params.id);
      const existingRes = await db.query(
        'SELECT * FROM devotee_data WHERE id = $1 AND deleted_at IS NULL',
        [targetId]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ error: 'Devotee not found' });
      }

      const {
        devotee_id,
        full_name,
        fathers_name,
        spouses_name,
        dob,
        gender,
        contact_no,
        phone,
        whatsapp_no,
        blood_group,
        town_city,
        city,
        full_address,
        address,
        area,
        sub_area,
        pin_code,
        teacher_name,
        spiritual_master,
        initiated_name,
        spiritual_name,
        first_initiation_date,
        second_initiation_date,
        anniversary_date,
        upload_your_passport_size_photo,
        photo_url,
        is_verified,
        marital_status,
        spouse_photo,
        status,
      } = req.body || {};

      if (dob !== undefined && !parseDob(dob)) {
        return res.status(400).json({ error: 'Please provide a valid date of birth' });
      }

      const nextDevoteeId =
        devotee_id !== undefined && String(devotee_id).trim()
          ? String(devotee_id).trim().toUpperCase()
          : existing.devotee_id;

      if (nextDevoteeId !== existing.devotee_id) {
        const dup = await db.query('SELECT devotee_id FROM devotee_data WHERE devotee_id = $1', [
          nextDevoteeId,
        ]);
        if (dup.rows.length > 0) {
          return res.status(409).json({ error: `Devotee ID "${nextDevoteeId}" already exists` });
        }
      }

      const nextFullName = full_name !== undefined ? String(full_name).trim() : existing.full_name;
      const rawContact = contact_no !== undefined ? contact_no : phone;
      const nextContact = rawContact !== undefined ? parsePhoneBigint(rawContact) : existing.contact_no;
      if (!nextFullName || !nextContact) {
        return res.status(400).json({ error: 'Full name and contact number cannot be empty' });
      }

      const rawCity = town_city !== undefined ? town_city : city;
      const rawAddr = full_address !== undefined ? full_address : address;
      const rawInit = initiated_name !== undefined ? initiated_name : spiritual_name;
      const rawPhoto = upload_your_passport_size_photo !== undefined ? upload_your_passport_size_photo : photo_url;
      const nextVerified =
        is_verified === undefined
          ? true
          : is_verified === true ||
            is_verified === 1 ||
            is_verified === '1' ||
            String(is_verified).toLowerCase() === 'true';

      const nextStatus =
        status === 'inactive'
          ? 'inactive'
          : status === 'active'
          ? 'active'
          : existing.status || 'active';

      const updatedRes = await db.query(
        `UPDATE devotee_data SET
          devotee_id = $1,
          full_name = $2,
          fathers_name = $3,
          spouses_name = $4,
          dob = $5,
          gender = $6,
          contact_no = $7,
          whatsapp_no = $8,
          blood_group = $9,
          town_city = $10,
          full_address = $11,
          teacher_name = $12,
          spiritual_master = $13,
          initiated_name = $14,
          first_initiation_date = $15,
          second_initiation_date = $16,
          anniversary_date = $17,
          upload_your_passport_size_photo = $18,
          is_verified = $20::boolean,
          verified_at = CASE WHEN $20::boolean THEN NOW() ELSE NULL END,
          verified_by = CASE WHEN $20::boolean THEN $21::integer ELSE NULL END,
          verified_by_name = CASE WHEN $20::boolean THEN $22::text ELSE NULL END,
          marital_status = $23,
          spouse_photo = $24,
          area = $25,
          sub_area = $26,
          pin_code = $27,
          status = $28
        WHERE id = $19
        RETURNING *`,
        [
          nextDevoteeId,
          nextFullName,
          fathers_name !== undefined ? (fathers_name ? String(fathers_name).trim() : null) : existing.fathers_name,
          spouses_name !== undefined ? (spouses_name ? String(spouses_name).trim() : null) : existing.spouses_name,
          dob !== undefined ? String(dob).trim() : existing.dob,
          gender !== undefined ? gender : existing.gender,
          nextContact,
          whatsapp_no !== undefined ? parsePhoneBigint(whatsapp_no) : existing.whatsapp_no,
          blood_group !== undefined ? (blood_group ? String(blood_group).trim() : null) : existing.blood_group,
          rawCity !== undefined ? (rawCity ? String(rawCity).trim() : null) : existing.town_city,
          rawAddr !== undefined ? (rawAddr ? String(rawAddr).trim() : null) : existing.full_address,
          teacher_name !== undefined ? (teacher_name ? String(teacher_name).trim() : null) : existing.teacher_name,
          spiritual_master !== undefined ? (spiritual_master ? String(spiritual_master).trim() : null) : existing.spiritual_master,
          rawInit !== undefined ? (rawInit ? String(rawInit).trim() : null) : existing.initiated_name,
          first_initiation_date !== undefined ? (first_initiation_date ? String(first_initiation_date).trim() : null) : existing.first_initiation_date,
          second_initiation_date !== undefined ? (second_initiation_date ? String(second_initiation_date).trim() : null) : existing.second_initiation_date,
          anniversary_date !== undefined ? (anniversary_date ? String(anniversary_date).trim() : null) : existing.anniversary_date,
          rawPhoto !== undefined ? (rawPhoto || null) : existing.upload_your_passport_size_photo,
          targetId,
          nextVerified,
          req.user.id,
          req.user.name || req.user.username,
          marital_status !== undefined
            ? marital_status
              ? String(marital_status).trim()
              : null
            : existing.marital_status,
          spouse_photo !== undefined
            ? spouse_photo || null
            : existing.spouse_photo,
          area !== undefined ? cleanText(area) : existing.area,
          sub_area !== undefined ? cleanText(sub_area) : existing.sub_area,
          pin_code !== undefined ? cleanText(pin_code) : existing.pin_code,
          nextStatus,
        ]
      );

      const updated = updatedRes.rows[0];

      // Keep active parcels aligned with the devotee's location. Explicit
      // parcel-level values are preserved when already present.
      if (area !== undefined || sub_area !== undefined || pin_code !== undefined) {
        await db
          .query(
            `UPDATE parcels
                SET area = CASE WHEN TRIM(COALESCE(area, '')) = '' THEN $1 ELSE area END,
                    sub_area = CASE WHEN TRIM(COALESCE(sub_area, '')) = '' THEN $2 ELSE sub_area END,
                    pin_code = CASE WHEN TRIM(COALESCE(pin_code, '')) = '' THEN $3 ELSE pin_code END,
                    updated_at = NOW()
              WHERE devotee_id = $4 AND COALESCE(is_archived, FALSE) = FALSE`,
            [
              updated.area,
              updated.sub_area,
              updated.pin_code,
              targetId,
            ]
          )
          .catch((err) => console.error('Parcel location sync warning:', err?.message));
      }

      // Address corrections must reach every live parcel of this devotee.
      // Terminal parcels keep their delivery-time snapshot.
      if (rawCity !== undefined || rawAddr !== undefined) {
        await db
          .query(
            `UPDATE parcels
                SET town_city = $1,
                    full_address = $2,
                    updated_at = NOW()
              WHERE devotee_id = $3
                AND COALESCE(is_archived, FALSE) = FALSE
                AND COALESCE(workflow_status, '') NOT IN ('Delivered', 'Failed', 'Returned')`,
            [updated.town_city, updated.full_address, targetId]
          )
          .catch((err) => console.error('Parcel address sync warning:', err?.message));
      }

      if (updated.area && updated.pin_code) {
        await db
          .query(
            `INSERT INTO area_pin_codes (area, sub_area, pin_code)
             VALUES ($1, $2, $3)
             ON CONFLICT DO NOTHING`,
            [updated.area, updated.sub_area || '', updated.pin_code]
          )
          .catch((err) => console.error('Area/PIN mapping warning:', err?.message));
      }
      const refDate = getLocalToday();
      const wishedSet = await getWishedSet(refDate.getFullYear());

      await logAudit(
        db,
        req.user,
        'UPDATE_DEVOTEE',
        'DEVOTEE',
        null,
        `Updated ${updated.full_name} (${updated.devotee_id})${nextVerified ? '' : ' · marked unverified'}`
      );
      res.json({ devotee: enrichDevotee(updated, wishedSet, refDate) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', adminOnly, async (req, res, next) => {
    try {
      const targetId = Number(req.params.id);
      const result = await db.query(
        `UPDATE devotee_data
            SET deleted_at = NOW(), deleted_by_name = $2
          WHERE id = $1 AND deleted_at IS NULL
          RETURNING id, devotee_id, full_name`,
        [targetId, req.user.name || req.user.username || 'Unknown']
      );
      const existing = result.rows[0];
      if (!existing) {
        return res.status(404).json({ error: 'Devotee not found' });
      }

      // Keep wishes, parcels and removal entries so a restore is lossless.
      await logAudit(
        db,
        req.user,
        'MOVE_TO_RECYCLE_BIN',
        'devotee_data',
        targetId,
        `Moved ${existing.full_name} (${existing.devotee_id}) to Recycle Bin`
      );
      res.json({ ok: true, recycled: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/wish', requirePermission('devotees_edit', 'birthdays'), async (req, res, next) => {
    try {
      const targetId = Number(req.params.id);
      const existingRes = await db.query(
        'SELECT id, devotee_id, full_name FROM devotee_data WHERE id = $1 AND deleted_at IS NULL',
        [targetId]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ error: 'Devotee not found' });
      }

      const year = getLocalToday().getFullYear();
      const { wished = true, channel = 'Call/Message', note = '' } = req.body || {};

      if (wished) {
        await db.query(
          `INSERT INTO devotee_birthday_wishes (devotee_id, wish_year, wished_by, channel, note)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (devotee_id, wish_year) DO UPDATE SET
             wished_by = EXCLUDED.wished_by,
             channel = EXCLUDED.channel,
             note = EXCLUDED.note,
             wished_at = NOW()`,
          [String(targetId), year, req.user.id, String(channel), String(note)]
        );
        await logAudit(db, req.user, 'BIRTHDAY_WISH', 'devotee_data', targetId, `Marked birthday wish for ${existing.full_name}`);
      } else {
        await db.query('DELETE FROM devotee_birthday_wishes WHERE devotee_id = $1 AND wish_year = $2', [String(targetId), year]);
        await logAudit(db, req.user, 'BIRTHDAY_UNWISH', 'devotee_data', targetId, `Removed birthday wish for ${existing.full_name}`);
      }

      res.json({ ok: true, wished: Boolean(wished) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/gift', requirePermission('parcels', 'devotees_edit'), async (req, res, next) => {
    try {
      const targetId = Number(req.params.id);
      const existingRes = await db.query(
        'SELECT id, devotee_id, full_name, contact_no, town_city, full_address FROM devotee_data WHERE id = $1 AND deleted_at IS NULL',
        [targetId]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ error: 'Devotee not found' });
      }

      const year = getLocalToday().getFullYear();
      const { gift_status = 'none' } = req.body || {};
      const validStatus = ['none', 'packed', 'in_transit', 'delivered'].includes(gift_status)
        ? gift_status
        : 'none';
      const workflowStatus =
        validStatus === 'delivered'
          ? 'Delivered'
          : validStatus === 'in_transit'
          ? 'In Transit'
          : validStatus === 'packed'
          ? 'Ready for Dispatch'
          : 'Registered';
      const isArchived = validStatus === 'none';

      const curParcelRes = await db.query(
        `SELECT id, delivery_method FROM parcels
         WHERE devotee_id = $1 AND parcel_year = $2 AND is_archived = FALSE
         ORDER BY id DESC LIMIT 1`,
        [targetId, year]
      );

      let syncedParcelId = null;
      let syncedMethod = null;
      if (curParcelRes.rows.length > 0) {
        syncedParcelId = curParcelRes.rows[0].id;
        syncedMethod = curParcelRes.rows[0].delivery_method;
        await db.query(
          `UPDATE parcels
              SET devotee_code = $1,
                  full_name = $2,
                  contact_no = $3,
                  town_city = $4,
                  full_address = $5,
                  gift_status = $6,
                  workflow_status = $7,
                  is_archived = $8,
                  delivery_date = CASE WHEN $6 = 'delivered' THEN COALESCE(delivery_date, CURRENT_DATE) ELSE delivery_date END,
                  updated_by = $9,
                  updated_by_name = $10,
                  updated_at = NOW()
            WHERE id = $11`,
          [
            existing.devotee_id || '',
            existing.full_name || '',
            existing.contact_no ? String(existing.contact_no) : '',
            existing.town_city || '',
            existing.full_address || '',
            validStatus,
            workflowStatus,
            isArchived,
            req.user.id,
            req.user.name || req.user.username,
            syncedParcelId,
          ]
        );
      } else if (!isArchived) {
        const locRes = await db
          .query(
            'SELECT latitude, longitude FROM devotee_locations WHERE devotee_id = $1 AND failed = FALSE',
            [targetId]
          )
          .catch(() => ({ rows: [] }));
        const lat = locRes.rows[0]?.latitude !== undefined ? Number(locRes.rows[0].latitude) : null;
        const lng = locRes.rows[0]?.longitude !== undefined ? Number(locRes.rows[0].longitude) : null;
        const distKm =
          Number.isFinite(lat) && Number.isFinite(lng)
            ? Number(distanceFromTempleKm(lat, lng).toFixed(1))
            : null;
        const textHint = `${existing.town_city || ''} ${existing.full_address || ''}`.toLowerCase();
        const suggestedMethod =
          distKm !== null
            ? distKm <= 8
              ? 'self_delivery'
              : 'delhivery'
            : textHint.includes('durgapur')
            ? 'self_delivery'
            : 'delhivery';

        const ins = await db.query(
          `INSERT INTO parcels (
            devotee_id, devotee_code, full_name, contact_no, town_city, full_address,
            parcel_year, gift_status, workflow_status, delivery_method, suggested_method, distance_km,
            delivery_date, is_archived, updated_by, updated_by_name, updated_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, CASE WHEN $8 = 'delivered' THEN CURRENT_DATE ELSE NULL END, FALSE, $13, $14, NOW())
          RETURNING id`,
          [
            targetId,
            existing.devotee_id || '',
            existing.full_name || '',
            existing.contact_no ? String(existing.contact_no) : '',
            existing.town_city || '',
            existing.full_address || '',
            year,
            validStatus,
            workflowStatus,
            suggestedMethod,
            suggestedMethod,
            distKm,
            req.user.id,
            req.user.name || req.user.username,
          ]
        );
        syncedParcelId = ins.rows[0].id;
        syncedMethod = suggestedMethod;
        const parcelCode = `PCL-${year}-${String(syncedParcelId).padStart(4, '0')}`;
        await db.query('UPDATE parcels SET parcel_code = $1 WHERE id = $2', [
          parcelCode,
          syncedParcelId,
        ]);
      }

      if (!isArchived && syncedParcelId) {
        await syncParcelCallingForStatus(db, {
          parcelId: syncedParcelId,
          deliveryMethod: syncedMethod,
          workflowStatus,
          giftStatus: validStatus,
          userId: req.user.id,
        });
      }

      await logAudit(db, req.user, 'PARCEL_STATUS', 'parcels', targetId, `Parcel status "${validStatus}" for ${existing.full_name}`);
      res.json({ ok: true, gift_status: validStatus });
    } catch (err) {
      next(err);
    }
  });

  router.get('/applications/list', requirePermission('applications', 'devotees_edit'), async (req, res, next) => {
    try {
      const [result, devoteesRes] = await Promise.all([
        db.query('SELECT * FROM devotee_applications ORDER BY created_at DESC'),
        db.query(
          'SELECT id, devotee_id, full_name, contact_no, whatsapp_no, dob FROM devotee_data WHERE deleted_at IS NULL'
        ),
      ]);

      const norm10 = (v) => {
        const d = String(v || '').replace(/\D/g, '');
        return d.length >= 10 ? d.slice(-10) : '';
      };
      const normName = (v) =>
        String(v || '')
          .trim()
          .replace(/\s+/g, ' ')
          .toLowerCase();

      const rawApps = result.rows;
      const existingDevotees = devoteesRes.rows;

      const applications = rawApps.map((row) => {
        const appName = normName(row.full_name);
        const appPhone = norm10(row.contact_no);
        const appWa = norm10(row.whatsapp_no);
        const appDob = String(row.dob || '').trim();
        const duplicate_matches = [];

        for (const d of existingDevotees) {
          // Skip the devotee record created from this approved application itself
          if (
            row.status === 'approved' &&
            row.devotee_id &&
            d.devotee_id === row.devotee_id
          ) {
            continue;
          }
          const dPhone = norm10(d.contact_no);
          const dWa = norm10(d.whatsapp_no);
          const dName = normName(d.full_name);
          const dDob = String(d.dob || '').trim();

          const phoneMatch =
            (appPhone && (appPhone === dPhone || appPhone === dWa)) ||
            (appWa && (appWa === dPhone || appWa === dWa));
          const nameMatch = appName && dName && appName === dName;
          const dobMatch = appDob && dDob && appDob === dDob;

          if (phoneMatch || nameMatch) {
            const reasons = [];
            if (phoneMatch) reasons.push('Phone/WhatsApp');
            if (nameMatch && dobMatch) reasons.push('Name & DOB');
            else if (nameMatch) reasons.push('Full Name');
            duplicate_matches.push({
              source: 'Devotee Database',
              id: d.devotee_id || `#${d.id}`,
              name: d.full_name,
              reason: reasons.join(' + '),
            });
          }
        }

        for (const other of rawApps) {
          if (other.id === row.id || other.status === 'rejected') continue;
          const oPhone = norm10(other.contact_no);
          const oWa = norm10(other.whatsapp_no);
          const oName = normName(other.full_name);
          const oDob = String(other.dob || '').trim();

          const phoneMatch =
            (appPhone && (appPhone === oPhone || appPhone === oWa)) ||
            (appWa && (appWa === oPhone || appWa === oWa));
          const nameDobMatch =
            appName && oName && appName === oName && appDob && oDob && appDob === oDob;

          if (phoneMatch || nameDobMatch) {
            duplicate_matches.push({
              source: `Application (${other.status})`,
              id: `APP-${other.id}`,
              name: other.full_name,
              reason: phoneMatch ? 'Phone/WhatsApp' : 'Name & DOB',
            });
          }
        }

        return {
          ...row,
          contact_no: row.contact_no ? String(row.contact_no) : '',
          phone: row.contact_no ? String(row.contact_no) : '',
          whatsapp_no: row.whatsapp_no ? String(row.whatsapp_no) : '',
          photo_url: normalizePhotoUrl(row.upload_your_passport_size_photo),
          duplicate_matches,
        };
      });

      res.json({ applications });
    } catch (err) {
      next(err);
    }
  });

  router.post('/applications', requirePermission('devotees_edit', 'applications'), async (req, res, next) => {
    try {
      const {
        devotee_id,
        full_name,
        fathers_name,
        spouses_name,
        dob,
        gender,
        contact_no,
        phone,
        whatsapp_no,
        blood_group,
        town_city,
        city,
        full_address,
        address,
        teacher_name,
        spiritual_master,
        initiated_name,
        spiritual_name,
        first_initiation_date,
        second_initiation_date,
        anniversary_date,
        upload_your_passport_size_photo,
        photo_url,
      } = req.body || {};

      const contactBigint = parsePhoneBigint(contact_no || phone);
      if (!full_name || !contactBigint || !dob) {
        return res.status(400).json({ error: 'Full name, contact number, and date of birth are required' });
      }
      if (!parseDob(dob)) {
        return res.status(400).json({ error: 'Please provide a valid date of birth' });
      }

      if (!req.body.allowDuplicate) {
        const cleanName = String(full_name).trim().replace(/\s+/g, ' ').toLowerCase();
        const cleanDob = String(dob).trim();
        const p10 = String(contactBigint).slice(-10);
        const waBigint = parsePhoneBigint(whatsapp_no);
        const wa10 = waBigint ? String(waBigint).slice(-10) : '';

        const [devCheck, appCheck] = await Promise.all([
          db.query(
            `SELECT id, devotee_id, full_name, contact_no, whatsapp_no, dob
             FROM devotee_data WHERE deleted_at IS NULL`
          ),
          db.query(
            `SELECT id, full_name, contact_no, whatsapp_no, dob
             FROM devotee_applications WHERE status = 'pending'`
          ),
        ]);

        const matchDev = devCheck.rows.find((d) => {
          const dp = String(d.contact_no || '').replace(/\D/g, '').slice(-10);
          const dwa = String(d.whatsapp_no || '').replace(/\D/g, '').slice(-10);
          const dn = String(d.full_name || '').trim().replace(/\s+/g, ' ').toLowerCase();
          const dd = String(d.dob || '').trim();
          const phoneHit =
            (p10 && (p10 === dp || p10 === dwa)) ||
            (wa10 && (wa10 === dp || wa10 === dwa));
          const nameDobHit = cleanName === dn && cleanDob === dd;
          return phoneHit || nameDobHit;
        });

        if (matchDev) {
          return res.status(409).json({
            error: `Duplicate entry avoided: "${matchDev.full_name}" (${matchDev.devotee_id || `#${matchDev.id}`}) already exists in the Devotees database.`,
          });
        }

        const matchApp = appCheck.rows.find((a) => {
          const ap = String(a.contact_no || '').replace(/\D/g, '').slice(-10);
          const awa = String(a.whatsapp_no || '').replace(/\D/g, '').slice(-10);
          const an = String(a.full_name || '').trim().replace(/\s+/g, ' ').toLowerCase();
          const ad = String(a.dob || '').trim();
          const phoneHit =
            (p10 && (p10 === ap || p10 === awa)) ||
            (wa10 && (wa10 === ap || wa10 === awa));
          const nameDobHit = cleanName === an && cleanDob === ad;
          return phoneHit || nameDobHit;
        });

        if (matchApp) {
          return res.status(409).json({
            error: `Duplicate entry avoided: A pending application for "${matchApp.full_name}" (APP-${matchApp.id}) already exists.`,
          });
        }
      }

      const inserted = await db.query(
        `INSERT INTO devotee_applications (
          devotee_id, full_name, fathers_name, spouses_name, dob, gender,
          contact_no, whatsapp_no, blood_group, town_city, full_address,
          teacher_name, spiritual_master, initiated_name,
          first_initiation_date, second_initiation_date, anniversary_date,
          upload_your_passport_size_photo, status, submitted_by, submitted_by_name
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10, $11,
          $12, $13, $14,
          $15, $16, $17,
          $18, 'pending', $19, $20
        )
        RETURNING *`,
        [
          devotee_id ? String(devotee_id).trim().toUpperCase() : null,
          String(full_name).trim(),
          fathers_name ? String(fathers_name).trim() : null,
          spouses_name ? String(spouses_name).trim() : null,
          String(dob).trim(),
          gender || 'Male',
          contactBigint,
          parsePhoneBigint(whatsapp_no),
          blood_group ? String(blood_group).trim() : null,
          (town_city || city) ? String(town_city || city).trim() : null,
          (full_address || address) ? String(full_address || address).trim() : null,
          teacher_name ? String(teacher_name).trim() : null,
          spiritual_master ? String(spiritual_master).trim() : null,
          (initiated_name || spiritual_name) ? String(initiated_name || spiritual_name).trim() : null,
          first_initiation_date ? String(first_initiation_date).trim() : null,
          second_initiation_date ? String(second_initiation_date).trim() : null,
          anniversary_date ? String(anniversary_date).trim() : null,
          upload_your_passport_size_photo || photo_url || null,
          req.user.id,
          req.user.name || req.user.username,
        ]
      );

      await logAudit(
        db,
        req.user,
        'SUBMIT_APPLICATION',
        'devotee_applications',
        inserted.rows[0].id,
        `Submitted registration application for ${inserted.rows[0].full_name}`
      );
      res.status(201).json({ application: inserted.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/applications/:id/approve', requirePermission('applications'), async (req, res, next) => {
    try {
      const appId = Number(req.params.id);
      const appRes = await db.query(
        'SELECT * FROM devotee_applications WHERE id = $1',
        [appId]
      );
      const appRow = appRes.rows[0];
      if (!appRow) {
        return res.status(404).json({ error: 'Application not found' });
      }
      if (appRow.status === 'approved') {
        return res.status(400).json({ error: 'Application is already approved' });
      }

      let finalDevoteeId = appRow.devotee_id
        ? String(appRow.devotee_id).trim().toUpperCase()
        : await generateNextId();

      const dup = await db.query(
        'SELECT devotee_id FROM devotee_data WHERE devotee_id = $1',
        [finalDevoteeId]
      );
      if (dup.rows.length > 0) {
        finalDevoteeId = await generateNextId();
      }

      const slRes = await db.query(
        'SELECT COALESCE(MAX(sl_no), 0)::int + 1 AS next_sl FROM devotee_data'
      );
      const nextSlNo = slRes.rows[0]?.next_sl || 1;

      const inserted = await db.query(
        `INSERT INTO devotee_data (
          sl_no, devotee_id, full_name, fathers_name, spouses_name, dob, gender,
          contact_no, whatsapp_no, blood_group, town_city, full_address,
          teacher_name, spiritual_master, initiated_name,
          first_initiation_date, second_initiation_date, anniversary_date,
          upload_your_passport_size_photo
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11, $12,
          $13, $14, $15,
          $16, $17, $18,
          $19
        )
        RETURNING *`,
        [
          nextSlNo,
          finalDevoteeId,
          appRow.full_name,
          appRow.fathers_name,
          appRow.spouses_name,
          appRow.dob,
          appRow.gender,
          appRow.contact_no,
          appRow.whatsapp_no,
          appRow.blood_group,
          appRow.town_city,
          appRow.full_address,
          appRow.teacher_name,
          appRow.spiritual_master,
          appRow.initiated_name,
          appRow.first_initiation_date,
          appRow.second_initiation_date,
          appRow.anniversary_date,
          appRow.upload_your_passport_size_photo,
        ]
      );

      await db.query(
        `UPDATE devotee_applications
         SET status = 'approved', reviewed_by = $1, reviewed_by_name = $2, reviewed_at = NOW(), devotee_id = $3
         WHERE id = $4`,
        [req.user.id, req.user.name || req.user.username, finalDevoteeId, appId]
      );

      await logAudit(
        db,
        req.user,
        'APPROVE_APPLICATION',
        'devotee_data',
        inserted.rows[0].id,
        `Approved application #${appId} for ${appRow.full_name} (${finalDevoteeId})`
      );

      const waMsg = `Hare Krishna ${appRow.full_name}! Your application has been approved at ISKCON Durgapur (RADHAPUR Devotee Care). Your Devotee ID is ${finalDevoteeId}.`;
      const whatsappNotification = await sendWhatsAppNotification(
        appRow.whatsapp_no || appRow.contact_no,
        waMsg
      );

      res.json({
        ok: true,
        devotee: inserted.rows[0],
        whatsappNotification,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/applications/:id/reject', requirePermission('applications'), async (req, res, next) => {
    try {
      const appId = Number(req.params.id);
      const appRes = await db.query(
        'SELECT id, full_name, contact_no, whatsapp_no, status FROM devotee_applications WHERE id = $1',
        [appId]
      );
      if (appRes.rows.length === 0) {
        return res.status(404).json({ error: 'Application not found' });
      }
      const appRow = appRes.rows[0];

      await db.query(
        `UPDATE devotee_applications
         SET status = 'rejected', reviewed_by = $1, reviewed_by_name = $2, reviewed_at = NOW()
         WHERE id = $3`,
        [req.user.id, req.user.name || req.user.username, appId]
      );

      await logAudit(
        db,
        req.user,
        'REJECT_APPLICATION',
        'devotee_applications',
        appId,
        `Rejected application #${appId} for ${appRow.full_name}`
      );

      const waMsg = `Hare Krishna ${appRow.full_name}, your registration application at ISKCON Durgapur (RADHAPUR Devotee Care) was not approved. Please contact the temple office for details.`;
      const whatsappNotification = await sendWhatsAppNotification(
        appRow.whatsapp_no || appRow.contact_no,
        waMsg
      );

      res.json({ ok: true, whatsappNotification });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/applications/:id', requirePermission('applications'), async (req, res, next) => {
    try {
      const appId = Number(req.params.id);
      const appRes = await db.query(
        'SELECT id, full_name FROM devotee_applications WHERE id = $1',
        [appId]
      );
      if (appRes.rows.length === 0) {
        return res.status(404).json({ error: 'Application not found' });
      }
      const appRow = appRes.rows[0];
      await db.query('DELETE FROM devotee_applications WHERE id = $1', [appId]);

      await logAudit(
        db,
        req.user,
        'DELETE_APPLICATION',
        'devotee_applications',
        appId,
        `Deleted application #${appId} for ${appRow.full_name}`
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/applications/bulk-delete', requirePermission('applications'), async (req, res, next) => {
    try {
      const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
      const ids = rawIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
      if (ids.length === 0) {
        return res.status(400).json({ error: 'No valid application IDs selected' });
      }

      const delRes = await db.query(
        'DELETE FROM devotee_applications WHERE id = ANY($1::int[]) RETURNING id, full_name',
        [ids]
      );

      await logAudit(
        db,
        req.user,
        'BULK_DELETE_APPLICATIONS',
        'devotee_applications',
        null,
        `Bulk deleted ${delRes.rows.length} application(s): ${delRes.rows.map((r) => r.full_name).slice(0, 5).join(', ')}`
      );

      res.json({ ok: true, deletedCount: delRes.rows.length });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/visit-planner/locations',
    requirePermission('devotees', 'parcels', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
        const ids = [
          ...new Set(
            rawIds
              .map((value) => Number(value))
              .filter((value) => Number.isInteger(value) && value > 0)
          ),
        ];
        if (ids.length > 100) {
          return res.status(400).json({ error: 'Please select 100 devotees or fewer' });
        }

        const result = await ensureDevoteeLocations(db, ids);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/visit-planner/statuses',
    requirePermission('devotees', 'parcels', 'devotees_edit'),
    async (_req, res, next) => {
      try {
        const result = await db.query(
          'SELECT devotee_id, status, updated_at, updated_by_name FROM devotee_visits'
        );
        res.json({ statuses: result.rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/visit-planner/statuses/:id',
    requirePermission('devotees_edit', 'parcels'),
    async (req, res, next) => {
      try {
        const devoteeId = Number(req.params.id);
        const status = String(req.body?.status || '').trim().toLowerCase();
        if (!Number.isInteger(devoteeId) || devoteeId <= 0) {
          return res.status(400).json({ error: 'Invalid devotee id' });
        }
        if (!VISIT_STATUSES.has(status)) {
          return res.status(400).json({ error: 'Invalid visit status' });
        }

        const devRes = await db.query(
          'SELECT id, full_name FROM devotee_data WHERE id = $1 AND deleted_at IS NULL',
          [devoteeId]
        );
        if (devRes.rows.length === 0) {
          return res.status(404).json({ error: 'Devotee not found' });
        }

        const updatedBy = req.user?.name || req.user?.username || null;
        const result = await db.query(
          `INSERT INTO devotee_visits (devotee_id, status, updated_at, updated_by_name)
           VALUES ($1, $2, NOW(), $3)
           ON CONFLICT (devotee_id) DO UPDATE SET
             status = EXCLUDED.status,
             updated_at = NOW(),
             updated_by_name = EXCLUDED.updated_by_name
           RETURNING devotee_id, status, updated_at, updated_by_name`,
          [devoteeId, status, updatedBy]
        );

        await logAudit(
          db,
          req.user,
          'VISIT_STATUS',
          'devotee_visits',
          devoteeId,
          `Visit status "${status}" for ${devRes.rows[0].full_name}`
        );

        res.json({ visit: result.rows[0] });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post('/bulk-update', adminOnly, async (req, res, next) => {
    try {
      const ALLOWED_FIELDS = new Set([
        'spiritual_master',
        'teacher_name',
        'initiated_name',
        'town_city',
        'blood_group',
        'gender',
      ]);
      const ADDRESS_FIELDS = new Set(['__area__', '__pin_code__']);

      const { field, toValue, devoteeIds } = req.body || {};
      if (!ALLOWED_FIELDS.has(field) && !ADDRESS_FIELDS.has(field)) {
        return res.status(400).json({ error: 'Invalid field for bulk update' });
      }

      const cleanTo = toValue !== undefined && toValue !== null ? String(toValue).trim() : '';
      if (!Array.isArray(devoteeIds) || devoteeIds.length === 0) {
        return res.status(400).json({ error: 'Please select at least one devotee record' });
      }

      const ids = devoteeIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
      if (ids.length === 0) {
        return res.status(400).json({ error: 'No valid devotee IDs provided' });
      }

      // Area and PIN live inside full_address, so rewrite only that part of the
      // address instead of overwriting the whole field.
      if (ADDRESS_FIELDS.has(field)) {
        if (field === '__pin_code__' && !/^\d{6}$/.test(cleanTo)) {
          return res.status(400).json({ error: 'PIN code must be exactly 6 digits' });
        }
        if (field === '__area__' && !cleanTo) {
          return res.status(400).json({ error: 'Area cannot be empty' });
        }

        const rows = await db.query(
          `SELECT id, full_address, town_city
             FROM devotee_data
            WHERE id = ANY($1::int[]) AND deleted_at IS NULL`,
          [ids]
        );

        let updated = 0;
        for (const row of rows.rows) {
          const nextAddress =
            field === '__pin_code__'
              ? setPinCodeInAddress(row.full_address, cleanTo)
              : setAreaInAddress(row.full_address, row.town_city, cleanTo);

          if (!nextAddress || nextAddress === row.full_address) continue;

          await db.query(
            `UPDATE devotee_data
                SET full_address = $1,
                    is_verified = TRUE,
                    verified_at = NOW(),
                    verified_by = $2,
                    verified_by_name = $3
              WHERE id = $4 AND deleted_at IS NULL`,
            [nextAddress, req.user.id, req.user.name || req.user.username, row.id]
          );
          updated += 1;
        }

        invalidateDevoteeCache();
        await logAudit(
          db,
          req.user,
          'BULK_UPDATE',
          'devotee_data',
          null,
          `Bulk updated ${field === '__pin_code__' ? 'PIN code' : 'Area'} to "${cleanTo}" for ${updated} devotees`
        );

        return res.json({ ok: true, updatedCount: updated });
      }

      const upd = await db.query(
        `UPDATE devotee_data
            SET ${field} = $1,
                is_verified = TRUE,
                verified_at = NOW(),
                verified_by = $3,
                verified_by_name = $4
          WHERE id = ANY($2::int[]) AND deleted_at IS NULL`,
        [cleanTo || null, ids, req.user.id, req.user.name || req.user.username]
      );

      await logAudit(
        db,
        req.user,
        'BULK_UPDATE',
        'devotee_data',
        null,
        `Bulk updated ${field} to "${cleanTo}" for ${upd.rowCount} devotees`
      );

      res.json({ ok: true, updatedCount: upd.rowCount });
    } catch (err) {
      next(err);
    }
  });

  router.post('/communicate', async (req, res, next) => {
    try {
      const { devoteeId, phone, message, category, subType } = req.body || {};
      const cleanMsg = String(message || '').trim();
      if (!cleanMsg) {
        return res.status(400).json({ error: 'Message text is required' });
      }
      const whatsappNotification = await sendWhatsAppNotification(phone, cleanMsg);
      if (!whatsappNotification) {
        return res.status(400).json({ error: 'Valid phone or WhatsApp number is required' });
      }

      if (devoteeId) {
        await logAudit(
          db,
          req.user,
          'COMMUNICATION_WHATSAPP',
          'devotee_data',
          Number(devoteeId) || null,
          `Sent ${category || 'general'}${subType ? ` (${subType})` : ''} WhatsApp communication`
        );
      }

      res.json({ ok: true, whatsappNotification });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/applications/:id', requirePermission('applications'), async (req, res, next) => {
    try {
      const appId = Number(req.params.id);
      const appRes = await db.query(
        'SELECT id, full_name FROM devotee_applications WHERE id = $1',
        [appId]
      );
      if (appRes.rows.length === 0) {
        return res.status(404).json({ error: 'Application not found' });
      }
      const appRow = appRes.rows[0];
      await db.query('DELETE FROM devotee_applications WHERE id = $1', [appId]);

      await logAudit(
        db,
        req.user,
        'DELETE_APPLICATION',
        'devotee_applications',
        appId,
        `Deleted application #${appId} for ${appRow.full_name}`
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/applications/bulk-delete', requirePermission('applications'), async (req, res, next) => {
    try {
      const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
      const ids = rawIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
      if (ids.length === 0) {
        return res.status(400).json({ error: 'No valid application IDs selected' });
      }

      const delRes = await db.query(
        'DELETE FROM devotee_applications WHERE id = ANY($1::int[]) RETURNING id, full_name',
        [ids]
      );

      await logAudit(
        db,
        req.user,
        'BULK_DELETE_APPLICATIONS',
        'devotee_applications',
        null,
        `Bulk deleted ${delRes.rows.length} application(s): ${delRes.rows.map((r) => r.full_name).slice(0, 5).join(', ')}`
      );

      res.json({ ok: true, deletedCount: delRes.rows.length });
    } catch (err) {
      next(err);
    }
  });

  router.post('/call-log', async (req, res, next) => {
    try {
      const { devoteeId, devoteeName, phone, purpose, outcome, notes } =
        req.body || {};
      const cleanOutcome = String(outcome || '').trim();
      if (!cleanOutcome) {
        return res.status(400).json({ error: 'Call outcome is required' });
      }

      const detailParts = [
        `Call (${cleanOutcome})`,
        devoteeName ? `to ${devoteeName}` : null,
        phone ? `[${phone}]` : null,
        purpose ? `— Purpose: ${purpose}` : null,
        notes ? `— Note: ${String(notes).trim()}` : null,
      ].filter(Boolean);

      await logAudit(
        db,
        req.user,
        'DEVOTEE_CALL',
        'devotee_data',
        Number(devoteeId) || null,
        detailParts.join(' ')
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ── ID Card Issuance Tracking ─────────────────────────────────────────────
  router.put(
    '/:id/id-card',
    requirePermission('reports', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const targetId = Number(req.params.id);
        if (!Number.isInteger(targetId) || targetId <= 0) {
          return res.status(400).json({ error: 'Invalid devotee id' });
        }

        const existingRes = await db.query(
          'SELECT id, devotee_id, full_name FROM devotee_data WHERE id = $1 AND deleted_at IS NULL',
          [targetId]
        );
        const existing = existingRes.rows[0];
        if (!existing) {
          return res.status(404).json({ error: 'Devotee not found' });
        }

        const { issued, issued_at, remarks } = req.body || {};
        const nextIssued = Boolean(issued);
        const cleanRemarks = cleanText(remarks);
        const parsedDate = nextIssued ? parseIdCardIssueDate(issued_at) : null;

        if (nextIssued && issued_at && !parsedDate) {
          return res.status(400).json({ error: 'Invalid issue date' });
        }

        const actorName = req.user?.name || req.user?.username || 'Staff';
        const updatedRes = await db.query(
          `UPDATE devotee_data
              SET id_card_issued = $1::boolean,
                  id_card_issued_at = CASE
                    WHEN $1::boolean THEN COALESCE($2::timestamptz, NOW())
                    ELSE NULL
                  END,
                  id_card_issued_by = CASE
                    WHEN $1::boolean THEN $3::integer
                    ELSE NULL
                  END,
                  id_card_issued_by_name = CASE
                    WHEN $1::boolean THEN $4::text
                    ELSE NULL
                  END,
                  id_card_remarks = $5
            WHERE id = $6 AND deleted_at IS NULL
            RETURNING *`,
          [nextIssued, parsedDate, req.user?.id || null, actorName, cleanRemarks, targetId]
        );

        invalidateDevoteeCache();
        const updated = updatedRes.rows[0];
        await logAudit(
          db,
          req.user,
          'ID_CARD_STATUS',
          'devotee_data',
          targetId,
          `Marked ID Card as ${nextIssued ? 'Issued' : 'Pending'} for ${existing.full_name} (${existing.devotee_id || `#${targetId}`})${cleanRemarks ? ` — ${cleanRemarks}` : ''}`
        );

        const refDate = getLocalToday();
        const wishedSet = await getWishedSet(refDate.getFullYear());
        res.json({ ok: true, devotee: enrichDevotee(updated, wishedSet, refDate) });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/id-card/bulk',
    requirePermission('reports', 'devotees_edit'),
    async (req, res, next) => {
      try {
        const {
          ids,
          issued,
          issued_at,
          remarks,
          remarks_mode,
          clear_remarks,
        } = req.body || {};
        const cleanIds = Array.isArray(ids)
          ? [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
          : [];
        if (cleanIds.length === 0) {
          return res.status(400).json({ error: 'Please select at least one devotee record' });
        }

        const hasIssuedChange = typeof issued === 'boolean';
        const nextIssued = Boolean(issued);
        const cleanRemarks = cleanText(remarks);

        let remarksMode = 'keep';
        if (remarks_mode === 'clear' || clear_remarks === true) {
          remarksMode = 'clear';
        } else if (remarks_mode === 'set' || cleanRemarks !== null) {
          remarksMode = cleanRemarks !== null ? 'set' : 'clear';
        }

        const parsedDate =
          issued_at && (!hasIssuedChange || nextIssued)
            ? parseIdCardIssueDate(issued_at)
            : null;
        if (issued_at && (!hasIssuedChange || nextIssued) && !parsedDate) {
          return res.status(400).json({ error: 'Invalid issue date' });
        }

        if (!hasIssuedChange && !parsedDate && remarksMode === 'keep') {
          return res.status(400).json({ error: 'Choose at least one field to update' });
        }

        const actorName = req.user?.name || req.user?.username || 'Staff';
        const upd = await db.query(
          `UPDATE devotee_data
              SET id_card_issued = CASE
                    WHEN $1::boolean THEN $2::boolean
                    ELSE id_card_issued
                  END,
                  id_card_issued_at = CASE
                    WHEN $1::boolean AND $2::boolean THEN COALESCE($3::timestamptz, NOW())
                    WHEN $1::boolean AND NOT $2::boolean THEN NULL
                    WHEN NOT $1::boolean AND $3::timestamptz IS NOT NULL AND id_card_issued = TRUE THEN $3::timestamptz
                    ELSE id_card_issued_at
                  END,
                  id_card_issued_by = CASE
                    WHEN $1::boolean AND $2::boolean THEN $4::integer
                    WHEN $1::boolean AND NOT $2::boolean THEN NULL
                    ELSE id_card_issued_by
                  END,
                  id_card_issued_by_name = CASE
                    WHEN $1::boolean AND $2::boolean THEN $5::text
                    WHEN $1::boolean AND NOT $2::boolean THEN NULL
                    ELSE id_card_issued_by_name
                  END,
                  id_card_remarks = CASE
                    WHEN $6::text = 'clear' THEN NULL
                    WHEN $6::text = 'set' THEN $7::text
                    ELSE id_card_remarks
                  END
            WHERE id = ANY($8::int[]) AND deleted_at IS NULL
            RETURNING id, id_card_issued, id_card_issued_at, id_card_issued_by, id_card_issued_by_name, id_card_remarks`,
          [
            hasIssuedChange,
            nextIssued,
            parsedDate,
            req.user?.id || null,
            actorName,
            remarksMode,
            cleanRemarks,
            cleanIds,
          ]
        );

        invalidateDevoteeCache();
        const changeSummary = [
          hasIssuedChange ? `status=${nextIssued ? 'Issued' : 'Pending'}` : null,
          parsedDate ? `date=${String(issued_at).slice(0, 10)}` : null,
          remarksMode === 'set'
            ? `remarks="${cleanRemarks}"`
            : remarksMode === 'clear'
            ? 'remarks cleared'
            : null,
        ]
          .filter(Boolean)
          .join(', ');

        await logAudit(
          db,
          req.user,
          'BULK_ID_CARD_STATUS',
          'devotee_data',
          null,
          `Bulk updated ${upd.rowCount} devotee ID card(s) (${changeSummary})`
        );

        res.json({
          ok: true,
          updatedCount: upd.rowCount,
          rows: upd.rows,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

module.exports = createDevoteeRoutes;
