const express = require('express');
const { getDevoteeRows } = require('../devoteeCache');
const { computeBirthdayInfo, getLocalToday } = require('../utils/birthday');

function normalizePhotoUrl(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const driveMatch =
    s.match(/drive\.google\.com\/open\?id=([^&\s]+)/i) ||
    s.match(/drive\.google\.com\/file\/d\/([^/\s]+)/i);
  if (driveMatch) {
    return `https://drive.google.com/thumbnail?id=${driveMatch[1]}&sz=w200`;
  }
  return s;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function createAnalyticsRoutes(db, { requireAuth, requirePermission }) {
  const router = express.Router();
  router.use(requireAuth);

  router.get('/birthdays', async (_req, res, next) => {
    try {
      const refDate = getLocalToday();
      const currentYear = refDate.getFullYear();
      const currentMonth = refDate.getMonth() + 1;

      const rows = await getDevoteeRows(db, currentYear);

      const enriched = rows.map((r) => {
        const {
          wish_year,
          wish_wished_at,
          wish_channel,
          wish_gift_status,
          parcel_gift_status,
          removed_categories,
          ...row
        } = r;
        const bday = computeBirthdayInfo(row.dob, refDate);
        const wished = wish_year !== null && wish_year !== undefined;
        return {
          ...row,
          id: row.id,
          devotee_id: row.devotee_id || `ISKCON_DGP_${String(row.id).padStart(3, '0')}`,
          phone: row.contact_no ? String(row.contact_no) : '',
          city: row.town_city || '',
          spiritual_name: row.initiated_name || '',
          photo_url: normalizePhotoUrl(row.upload_your_passport_size_photo),
          ...bday,
          wished_this_year: wished,
          wished_at: wished ? wish_wished_at : null,
        };
      });

      const todayBirthdays = enriched
        .filter((d) => d.is_birthday_today)
        .sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''));

      // Today's Anniversaries
      const todayAnniversaries = rows
        .filter((r) => {
          if (!r.anniversary_date) return false;
          try {
            const ann = computeBirthdayInfo(r.anniversary_date, refDate);
            return ann.is_birthday_today; // reuse birthday logic for anniversary
          } catch { return false; }
        })
        .map((r) => {
          const ann = computeBirthdayInfo(r.anniversary_date, refDate);
          return {
            id: r.id,
            full_name: r.full_name,
            initiated_name: r.initiated_name || '',
            spiritual_name: r.initiated_name || '',
            phone: r.contact_no ? String(r.contact_no) : '',
            city: r.town_city || '',
            photo_url: normalizePhotoUrl(r.upload_your_passport_size_photo),
            is_verified: Boolean(r.is_verified),
            anniversary_date: r.anniversary_date,
            turning_age: ann.turning_age,
          };
        })
        .sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''));

      // Upcoming 30-day anniversaries
      const upcomingAnniversaries = rows
        .filter((r) => {
          if (!r.anniversary_date) return false;
          try {
            const ann = computeBirthdayInfo(r.anniversary_date, refDate);
            return ann.days_until_birthday !== null && ann.days_until_birthday >= 0 && ann.days_until_birthday <= 30;
          } catch { return false; }
        })
        .map((r) => {
          const ann = computeBirthdayInfo(r.anniversary_date, refDate);
          return {
            id: r.id,
            full_name: r.full_name,
            initiated_name: r.initiated_name || '',
            spiritual_name: r.initiated_name || '',
            phone: r.contact_no ? String(r.contact_no) : '',
            city: r.town_city || '',
            photo_url: normalizePhotoUrl(r.upload_your_passport_size_photo),
            is_verified: Boolean(r.is_verified),
            anniversary_date: r.anniversary_date,
            days_until_anniversary: ann.days_until_birthday,
            is_anniversary_today: ann.is_birthday_today,
          };
        })
        .sort((a, b) => a.days_until_anniversary - b.days_until_anniversary);

      const upcoming7Days = enriched
        .filter((d) => d.days_until_birthday !== null && d.days_until_birthday > 0 && d.days_until_birthday <= 7)
        .sort((a, b) => a.days_until_birthday - b.days_until_birthday);

      const upcoming30Days = enriched
        .filter((d) => d.days_until_birthday !== null && d.days_until_birthday >= 0 && d.days_until_birthday <= 30)
        .sort((a, b) => a.days_until_birthday - b.days_until_birthday);

      const thisMonthBirthdays = enriched
        .filter((d) => d.birth_month === currentMonth)
        .sort((a, b) => (a.birth_day ?? 0) - (b.birth_day ?? 0));

      const monthlyCounts = Array.from({ length: 12 }, (_, idx) => ({
        month: idx + 1,
        name: MONTH_NAMES[idx],
        shortName: MONTH_NAMES[idx].slice(0, 3),
        count: 0,
      }));
      for (const d of enriched) {
        if (d.birth_month >= 1 && d.birth_month <= 12) {
          monthlyCounts[d.birth_month - 1].count += 1;
        }
      }

      const ageGroups = [
        { label: 'Under 18', count: 0 },
        { label: '18–25', count: 0 },
        { label: '26–35', count: 0 },
        { label: '36–50', count: 0 },
        { label: '51+', count: 0 },
      ];
      for (const d of enriched) {
        if (d.age === null) continue;
        if (d.age < 18) ageGroups[0].count += 1;
        else if (d.age <= 25) ageGroups[1].count += 1;
        else if (d.age <= 35) ageGroups[2].count += 1;
        else if (d.age <= 50) ageGroups[3].count += 1;
        else ageGroups[4].count += 1;
      }

      const genderMap = {};
      for (const d of enriched) {
        const g = d.gender || 'Other';
        genderMap[g] = (genderMap[g] || 0) + 1;
      }
      const genderBreakdown = Object.entries(genderMap).map(([label, count]) => ({ label, count }));

      const cityMap = {};
      for (const d of enriched) {
        const c = (d.town_city || 'Unassigned').trim() || 'Unassigned';
        cityMap[c] = (cityMap[c] || 0) + 1;
      }
      const centerBreakdown = Object.entries(cityMap)
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8);

      const logsRes = await db.query(
        'SELECT id, user_name, action, entity_type, details, created_at FROM audit_logs ORDER BY id DESC LIMIT 12'
      );

      const appCountsRes = await db
        .query(
          `SELECT status, COUNT(*)::int AS cnt
           FROM devotee_applications
           GROUP BY status`
        )
        .catch(() => ({ rows: [] }));

      const recentAppsRes = await db
        .query(
          `SELECT id, full_name, initiated_name, contact_no, town_city, status, created_at
           FROM devotee_applications
           ORDER BY created_at DESC
           LIMIT 5`
        )
        .catch(() => ({ rows: [] }));

      const applicationStats = { pending: 0, approved: 0, rejected: 0, total: 0 };
      for (const r of appCountsRes.rows) {
        const cnt = Number(r.cnt) || 0;
        if (r.status === 'pending') applicationStats.pending = cnt;
        else if (r.status === 'approved') applicationStats.approved = cnt;
        else if (r.status === 'rejected') applicationStats.rejected = cnt;
        applicationStats.total += cnt;
      }

      res.json({
        summary: {
          totalDevotees: rows.length,
          activeDevotees: rows.length,
          inactiveDevotees: 0,
          verifiedCount: rows.filter((r) => Boolean(r.is_verified)).length,
          birthdayTotalCount: rows.filter((r) => Boolean(r.dob && String(r.dob).trim())).length,
          anniversaryTotalCount: rows.filter((r) => Boolean(r.anniversary_date && String(r.anniversary_date).trim())).length,
          todayCount: todayBirthdays.length,
          upcoming7Count: upcoming7Days.length,
          upcoming30Count: upcoming30Days.length,
          thisMonthCount: thisMonthBirthdays.length,
          todayAnniversaryCount: todayAnniversaries.length,
          upcoming30AnniversaryCount: upcomingAnniversaries.length,
          wishedThisYearCount: rows.filter((r) => r.wish_year !== null && r.wish_year !== undefined).length,
        },
        applicationStats,
        recentApplications: recentAppsRes.rows,
        todayBirthdays,
        upcoming7Days,
        upcoming30Days,
        thisMonthBirthdays,
        todayAnniversaries,
        upcomingAnniversaries,
        monthlyCounts,
        ageGroups,
        genderBreakdown,
        centerBreakdown,
        recentLogs: logsRes.rows,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/insights', requirePermission('insights'), async (_req, res, next) => {
    try {
      const refDate = getLocalToday();
      const currentYear = refDate.getFullYear();

      const rows = await getDevoteeRows(db, currentYear);
      const total = rows.length;
      const statsRes = await db
        .query(
          `SELECT
             (SELECT COALESCE(json_agg(json_build_object('channel', w.channel)), '[]'::json)
                FROM devotee_birthday_wishes w
                JOIN devotee_data d ON d.id::text = w.devotee_id AND d.deleted_at IS NULL
               WHERE w.wish_year = $1) AS wishes,
             (SELECT COALESCE(json_agg(json_build_object('gift_status', p.gift_status)), '[]'::json)
                FROM parcels p
                JOIN devotee_data d ON d.id = p.devotee_id AND d.deleted_at IS NULL
               WHERE p.parcel_year = $1) AS parcels,
             (SELECT COALESCE(json_agg(json_build_object('category', r.category)), '[]'::json)
                FROM devotee_removals r
                JOIN devotee_data d ON d.id = r.devotee_id AND d.deleted_at IS NULL) AS removals`,
          [currentYear]
        )
        .catch(() => ({ rows: [{ wishes: [], parcels: [], removals: [] }] }));
      const stats = statsRes.rows[0] || { wishes: [], parcels: [], removals: [] };

      const isFilled = (v) => {
        if (v === null || v === undefined) return false;
        const s = String(v).trim();
        return s !== '' && !['null', 'none', 'na', 'n/a', '-'].includes(s.toLowerCase());
      };

      const columnDefs = [
        { key: 'sl_no', label: 'SL NO' },
        { key: 'devotee_id', label: 'Devotee ID' },
        { key: 'full_name', label: 'Full Name' },
        { key: 'fathers_name', label: "Father's Name" },
        { key: 'spouses_name', label: "Spouse's Name" },
        { key: 'dob', label: 'Date of Birth' },
        { key: 'gender', label: 'Gender' },
        { key: 'contact_no', label: 'Contact No' },
        { key: 'whatsapp_no', label: 'WhatsApp No' },
        { key: 'blood_group', label: 'Blood Group' },
        { key: 'town_city', label: 'Town / City' },
        { key: 'full_address', label: 'Full Address' },
        { key: 'teacher_name', label: 'Teacher / Counselor' },
        { key: 'spiritual_master', label: 'Spiritual Master' },
        { key: 'initiated_name', label: 'Initiated Name' },
        { key: 'first_initiation_date', label: '1st Initiation Date' },
        { key: 'second_initiation_date', label: '2nd Initiation Date' },
        { key: 'anniversary_date', label: 'Anniversary Date' },
        { key: 'upload_your_passport_size_photo', label: 'Passport Photo' },
      ];

      const completeness = columnDefs.map((col) => {
        const filled = rows.reduce(
          (acc, r) => (isFilled(r[col.key]) ? acc + 1 : acc),
          0
        );
        return {
          key: col.key,
          label: col.label,
          filled,
          missing: total - filled,
          pct: total > 0 ? Math.round((filled / total) * 100) : 0,
        };
      });

      const groupBy = (getter) => {
        const map = new Map();
        for (const r of rows) {
          const raw = getter(r);
          const label = isFilled(raw) ? String(raw).trim() : 'Not Specified';
          map.set(label, (map.get(label) || 0) + 1);
        }
        return Array.from(map.entries())
          .map(([label, count]) => ({
            label,
            count,
            pct: total > 0 ? Math.round((count / total) * 100) : 0,
          }))
          .sort((a, b) => b.count - a.count);
      };

      const gender = groupBy((r) => r.gender);
      const bloodGroup = groupBy((r) =>
        isFilled(r.blood_group) ? String(r.blood_group).trim().toUpperCase() : ''
      );
      const townCity = groupBy((r) => r.town_city);
      const teacherName = groupBy((r) => r.teacher_name);
      const spiritualMaster = groupBy((r) => r.spiritual_master);

      const ageBuckets = {
        'Under 18': 0,
        '18 – 25': 0,
        '26 – 40': 0,
        '41 – 60': 0,
        '60+': 0,
        Unknown: 0,
      };
      const birthMonths = MONTH_NAMES.map((name, idx) => ({
        month: idx + 1,
        name,
        shortName: name.slice(0, 3),
        count: 0,
      }));
      const anniversaryMonths = MONTH_NAMES.map((name, idx) => ({
        month: idx + 1,
        name,
        shortName: name.slice(0, 3),
        count: 0,
      }));

      let initiatedNameCount = 0;
      let firstInitiationCount = 0;
      let secondInitiationCount = 0;
      let anniversaryCount = 0;

      for (const r of rows) {
        if (isFilled(r.initiated_name)) initiatedNameCount += 1;
        if (isFilled(r.first_initiation_date)) firstInitiationCount += 1;
        if (isFilled(r.second_initiation_date)) secondInitiationCount += 1;
        if (isFilled(r.anniversary_date)) anniversaryCount += 1;

        const b = computeBirthdayInfo(r.dob, refDate);
        if (b.birth_month) birthMonths[b.birth_month - 1].count += 1;
        if (b.age === null || b.age < 0) ageBuckets.Unknown += 1;
        else if (b.age < 18) ageBuckets['Under 18'] += 1;
        else if (b.age <= 25) ageBuckets['18 – 25'] += 1;
        else if (b.age <= 40) ageBuckets['26 – 40'] += 1;
        else if (b.age <= 60) ageBuckets['41 – 60'] += 1;
        else ageBuckets['60+'] += 1;

        const a = computeBirthdayInfo(r.anniversary_date, refDate);
        if (a.birth_month) anniversaryMonths[a.birth_month - 1].count += 1;
      }

      const ageGroups = Object.entries(ageBuckets).map(([label, count]) => ({
        label,
        count,
        pct: total > 0 ? Math.round((count / total) * 100) : 0,
      }));

      let wishedThisYear = 0;
      let packed = 0;
      let inTransit = 0;
      let delivered = 0;
      for (const w of stats.wishes || []) {
        if (w.channel !== 'GiftOnly') wishedThisYear += 1;
      }
      for (const p of stats.parcels || []) {
        if (p.gift_status === 'packed') packed += 1;
        else if (p.gift_status === 'in_transit') inTransit += 1;
        else if (p.gift_status === 'delivered') delivered += 1;
      }

      const removals = {
        birthday: 0,
        anniversary: 0,
        parcel: 0,
        total: (stats.removals || []).length,
      };
      for (const rem of stats.removals || []) {
        if (rem.category === 'birthday') removals.birthday += 1;
        else if (rem.category === 'anniversary') removals.anniversary += 1;
        else if (rem.category === 'parcel') removals.parcel += 1;
      }

      const avgCompleteness =
        completeness.length > 0
          ? Math.round(
              completeness.reduce((acc, c) => acc + c.pct, 0) / completeness.length
            )
          : 0;

      res.json({
        totalDevotees: total,
        avgCompleteness,
        completeness,
        initiation: {
          initiatedNameCount,
          uninitiatedCount: total - initiatedNameCount,
          firstInitiationCount,
          secondInitiationCount,
          anniversaryCount,
        },
        breakdowns: {
          gender,
          bloodGroup,
          townCity,
          teacherName,
          spiritualMaster,
          ageGroups,
          birthMonths,
          anniversaryMonths,
        },
        giftsAndWishes: {
          wishedThisYear,
          packed,
          inTransit,
          delivered,
          none: Math.max(0, total - packed - inTransit - delivered),
        },
        removals,
      });
    } catch (err) {
      next(err);
    }
  });

  // Monthly parcel delivery stats — groups parcels by month of updated_at for the given year
  router.get('/monthly-parcels', async (req, res, next) => {
    try {
      const year = Number(req.query.year) || new Date().getFullYear();

      // All parcels for the year with their status and month
      const parcelsRes = await db.query(
        `SELECT
           EXTRACT(MONTH FROM updated_at)::int AS month,
           gift_status,
           COUNT(*) AS cnt
         FROM parcels
         WHERE parcel_year = $1
           AND COALESCE(is_archived, FALSE) = FALSE
           AND gift_status <> 'none'
         GROUP BY month, gift_status
         ORDER BY month`,
        [year]
      ).catch(() => ({ rows: [] }));

      // Also get total parcels per year (all years) for the year selector
      const yearsRes = await db.query(
        `SELECT DISTINCT parcel_year AS year FROM parcels ORDER BY parcel_year DESC LIMIT 5`
      ).catch(() => ({ rows: [] }));

      // Build 12-month breakdown
      const months = MONTH_NAMES.map((name, idx) => ({
        month: idx + 1,
        name,
        shortName: name.slice(0, 3),
        total: 0,
        packed: 0,
        in_transit: 0,
        delivered: 0,
        none: 0,
      }));

      for (const row of parcelsRes.rows) {
        const m = months[row.month - 1];
        if (!m) continue;
        const cnt = Number(row.cnt);
        m.total += cnt;
        if (row.gift_status === 'packed') m.packed += cnt;
        else if (row.gift_status === 'in_transit') m.in_transit += cnt;
        else if (row.gift_status === 'delivered') m.delivered += cnt;
        else m.none += cnt;
      }

      // Summary totals
      const summary = months.reduce(
        (acc, m) => {
          acc.total += m.total;
          acc.packed += m.packed;
          acc.in_transit += m.in_transit;
          acc.delivered += m.delivered;
          return acc;
        },
        { total: 0, packed: 0, in_transit: 0, delivered: 0 }
      );

      res.json({
        year,
        months,
        summary,
        availableYears: yearsRes.rows.map((r) => Number(r.year)),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/activity-logs', async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit) || 200, 500);
      const logsRes = await db.query(
        'SELECT id, user_name, action, entity_type, details, created_at FROM audit_logs ORDER BY id DESC LIMIT $1',
        [limit]
      );
      res.json({ logs: logsRes.rows });
    } catch (err) {
      next(err);
    }
  });

  router.get('/executive-dashboard', async (req, res, next) => {
    try {
      const user = req.user || {};
      const isAdmin = user.role === 'admin';
      const perms = Array.isArray(user.permissions) ? user.permissions : [];
      const can = (p) => isAdmin || perms.includes(p);

      const refDate = getLocalToday();
      const currentYear = refDate.getFullYear();

      const growthRange = String(req.query.growthRange || 'this_year');
      const growthFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.growthFrom || '')) ? String(req.query.growthFrom) : null;
      const growthTo = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.growthTo || '')) ? String(req.query.growthTo) : null;

      const callingCategory = String(req.query.callingCategory || 'all');
      const callingStaff = Number.isInteger(Number(req.query.callingStaff)) && Number(req.query.callingStaff) > 0
        ? Number(req.query.callingStaff)
        : null;
      const callingFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.callingFrom || '')) ? String(req.query.callingFrom) : null;
      const callingTo = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.callingTo || '')) ? String(req.query.callingTo) : null;

      const parcelMethod = String(req.query.parcelMethod || 'all');
      const parcelFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.parcelFrom || '')) ? String(req.query.parcelFrom) : null;
      const parcelTo = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.parcelTo || '')) ? String(req.query.parcelTo) : null;

      const activityPage = Math.max(1, Number(req.query.activityPage) || 1);
      const activityLimit = 10;
      const activityOffset = (activityPage - 1) * activityLimit;

      // 1. Celebrations & Devotee counts from existing cached helper
      const rows = await getDevoteeRows(db, currentYear);
      let todayBirthdaysCount = 0;
      let upcomingBirthdaysCount = 0;
      let todayAnniversariesCount = 0;
      let upcomingAnniversariesCount = 0;
      let wishesSent = 0;
      let wishesPending = 0;
      let verifiedCount = 0;
      let unverifiedCount = 0;
      const upcomingBirthdays = [];
      const upcomingAnniversaries = [];
      const monthlyBirthdays = Array.from({ length: 12 }, (_, idx) => ({
        month: idx + 1,
        shortName: MONTH_NAMES[idx].slice(0, 3),
        name: MONTH_NAMES[idx],
        count: 0,
      }));
      const monthlyAnniversaries = Array.from({ length: 12 }, (_, idx) => ({
        month: idx + 1,
        shortName: MONTH_NAMES[idx].slice(0, 3),
        name: MONTH_NAMES[idx],
        count: 0,
      }));

      for (const r of rows) {
        if (r.is_verified) verifiedCount += 1;
        else unverifiedCount += 1;
        const bday = computeBirthdayInfo(r.dob, refDate);
        if (bday.birth_month >= 1 && bday.birth_month <= 12) {
          monthlyBirthdays[bday.birth_month - 1].count += 1;
        }
        const wished = r.wish_year !== null && r.wish_year !== undefined;
        if (bday.is_birthday_today) {
          todayBirthdaysCount += 1;
          if (wished) wishesSent += 1;
          else wishesPending += 1;
        } else if (bday.days_until_birthday !== null && bday.days_until_birthday > 0 && bday.days_until_birthday <= 30) {
          upcomingBirthdaysCount += 1;
        }
        if (
          r.status !== 'inactive' &&
          bday.days_until_birthday !== null &&
          bday.days_until_birthday >= 0 &&
          bday.days_until_birthday <= 15
        ) {
          upcomingBirthdays.push({
            id: r.id,
            full_name: r.full_name || '',
            initiated_name: r.initiated_name || '',
            photo_url: normalizePhotoUrl(r.upload_your_passport_size_photo),
            contact_no: r.contact_no ? String(r.contact_no) : '',
            whatsapp_no: r.whatsapp_no ? String(r.whatsapp_no) : '',
            town_city: r.town_city || '',
            dob: r.dob || '',
            days_until: bday.days_until_birthday,
            is_today: Boolean(bday.is_birthday_today),
          });
        }
        if (r.anniversary_date) {
          try {
            const ann = computeBirthdayInfo(r.anniversary_date, refDate);
            if (ann.birth_month >= 1 && ann.birth_month <= 12) {
              monthlyAnniversaries[ann.birth_month - 1].count += 1;
            }
            if (ann.is_birthday_today) todayAnniversariesCount += 1;
            else if (ann.days_until_birthday !== null && ann.days_until_birthday > 0 && ann.days_until_birthday <= 30) {
              upcomingAnniversariesCount += 1;
            }
            if (
              r.status !== 'inactive' &&
              ann.days_until_birthday !== null &&
              ann.days_until_birthday >= 0 &&
              ann.days_until_birthday <= 15
            ) {
              upcomingAnniversaries.push({
                id: r.id,
                full_name: r.full_name || '',
                initiated_name: r.initiated_name || '',
                spouses_name: r.spouses_name || '',
                photo_url: normalizePhotoUrl(r.upload_your_passport_size_photo),
                contact_no: r.contact_no ? String(r.contact_no) : '',
                whatsapp_no: r.whatsapp_no ? String(r.whatsapp_no) : '',
                town_city: r.town_city || '',
                anniversary_date: r.anniversary_date || '',
                days_until: ann.days_until_birthday,
                is_today: Boolean(ann.is_birthday_today),
              });
            }
          } catch {
            // ignore invalid anniversary date
          }
        }
      }

      upcomingBirthdays.sort((a, b) => a.days_until - b.days_until);
      upcomingAnniversaries.sort((a, b) => a.days_until - b.days_until);

      // 2. Parallel DB aggregations
      const callerScopeDevotee = isAdmin ? '' : 'AND (assigned_to = $1 OR assigned_to IS NULL)';
      const callerParams = isAdmin ? [] : [user.id];

      let growthSqlWhere = '';
      const growthParams = [];
      if (growthRange === '7d') {
        growthSqlWhere = `WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date >= ((NOW() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '6 days')`;
      } else if (growthRange === '30d') {
        growthSqlWhere = `WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date >= ((NOW() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '29 days')`;
      } else if (growthRange === 'this_month') {
        growthSqlWhere = `WHERE DATE_TRUNC('month', created_at AT TIME ZONE 'Asia/Kolkata') = DATE_TRUNC('month', NOW() AT TIME ZONE 'Asia/Kolkata')`;
      } else if (growthRange === 'last_month') {
        growthSqlWhere = `WHERE DATE_TRUNC('month', created_at AT TIME ZONE 'Asia/Kolkata') = DATE_TRUNC('month', (NOW() AT TIME ZONE 'Asia/Kolkata') - INTERVAL '1 month')`;
      } else if (growthRange === 'custom' && (growthFrom || growthTo)) {
        const conds = [];
        if (growthFrom) {
          growthParams.push(growthFrom);
          conds.push(`(created_at AT TIME ZONE 'Asia/Kolkata')::date >= $${growthParams.length}::date`);
        }
        if (growthTo) {
          growthParams.push(growthTo);
          conds.push(`(created_at AT TIME ZONE 'Asia/Kolkata')::date <= $${growthParams.length}::date`);
        }
        growthSqlWhere = `WHERE ${conds.join(' AND ')}`;
      } else {
        growthSqlWhere = `WHERE EXTRACT(YEAR FROM created_at AT TIME ZONE 'Asia/Kolkata') = EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Asia/Kolkata')`;
      }

      const growthGroupByDay = ['7d', '30d', 'this_month', 'last_month', 'custom'].includes(growthRange);
      const growthBucketExpr = growthGroupByDay
        ? `TO_CHAR(created_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon')`
        : `TO_CHAR(created_at AT TIME ZONE 'Asia/Kolkata', 'Mon YYYY')`;
      const growthOrderExpr = growthGroupByDay
        ? `DATE_TRUNC('day', created_at AT TIME ZONE 'Asia/Kolkata')`
        : `DATE_TRUNC('month', created_at AT TIME ZONE 'Asia/Kolkata')`;

      // Parcel chart filters
      const pChartConds = [`COALESCE(is_archived, FALSE) = FALSE`, `gift_status <> 'none'`];
      const pChartParams = [];
      if (parcelMethod === 'self_delivery') pChartConds.push(`delivery_method <> 'delhivery'`);
      else if (parcelMethod === 'delhivery') pChartConds.push(`delivery_method = 'delhivery'`);
      if (parcelFrom) {
        pChartParams.push(parcelFrom);
        pChartConds.push(`COALESCE(delivery_date, (updated_at AT TIME ZONE 'Asia/Kolkata')::date) >= $${pChartParams.length}::date`);
      }
      if (parcelTo) {
        pChartParams.push(parcelTo);
        pChartConds.push(`COALESCE(delivery_date, (updated_at AT TIME ZONE 'Asia/Kolkata')::date) <= $${pChartParams.length}::date`);
      }

      // Calling chart filters
      const cDevConds = ['1=1'];
      const cParConds = ['1=1'];
      const cParams = [];
      if (!isAdmin) {
        cParams.push(user.id);
        cDevConds.push(`(assigned_to = $${cParams.length} OR assigned_to IS NULL)`);
        cParConds.push(`(assigned_to = $${cParams.length} OR assigned_to IS NULL)`);
      } else if (callingStaff) {
        cParams.push(callingStaff);
        cDevConds.push(`assigned_to = $${cParams.length}`);
        cParConds.push(`assigned_to = $${cParams.length}`);
      }
      if (callingFrom) {
        cParams.push(callingFrom);
        cDevConds.push(`(created_at AT TIME ZONE 'Asia/Kolkata')::date >= $${cParams.length}::date`);
        cParConds.push(`(created_at AT TIME ZONE 'Asia/Kolkata')::date >= $${cParams.length}::date`);
      }
      if (callingTo) {
        cParams.push(callingTo);
        cDevConds.push(`(created_at AT TIME ZONE 'Asia/Kolkata')::date <= $${cParams.length}::date`);
        cParConds.push(`(created_at AT TIME ZONE 'Asia/Kolkata')::date <= $${cParams.length}::date`);
      }

      const [
        appStatsRes,
        parcelOverviewRes,
        devCallRes,
        parCallRes,
        sevaTasksRes,
        removalsRes,
        staffWorkloadRes,
        staffListRes,
        growthTrendRes,
        parcelChartRes,
        callingChartDevRes,
        callingChartParRes,
        notifRes,
        auditRes,
        auditCountRes,
      ] = await Promise.allSettled([
        db.query(`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
            COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
            COUNT(*) FILTER (WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date >= ((NOW() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '30 days'))::int AS recent_30d
          FROM devotee_applications
        `),
        db.query(`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE delivery_method <> 'delhivery')::int AS local_delivery,
            COUNT(*) FILTER (WHERE delivery_method = 'delhivery')::int AS courier,
            COUNT(*) FILTER (WHERE workflow_status IN ('Registered', 'Ready for Dispatch', 'Ready for Delivery', 'Volunteer Assigned', 'Rescheduled'))::int AS pending,
            COUNT(*) FILTER (WHERE workflow_status IN ('Dispatched', 'Handed Over'))::int AS dispatched,
            COUNT(*) FILTER (WHERE workflow_status IN ('In Transit', 'Out for Delivery'))::int AS in_transit,
            COUNT(*) FILTER (WHERE workflow_status = 'Delivered')::int AS delivered,
            COUNT(*) FILTER (WHERE workflow_status IN ('Failed', 'Returned'))::int AS returned_failed,
            COUNT(*) FILTER (WHERE delivery_method = 'delhivery' AND COALESCE(awb_number, '') = '' AND workflow_status <> 'Delivered')::int AS courier_no_awb
          FROM parcels
          WHERE COALESCE(is_archived, FALSE) = FALSE AND gift_status <> 'none'
        `),
        db.query(
          `SELECT
             COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE is_completed = TRUE)::int AS completed,
             COUNT(*) FILTER (WHERE is_completed = FALSE)::int AS pending,
             COUNT(*) FILTER (WHERE is_completed = FALSE AND follow_up_date IS NOT NULL)::int AS followup
           FROM devotee_calling_assignments
           WHERE 1=1 ${callerScopeDevotee}`,
          callerParams
        ),
        db.query(
          `SELECT
             COUNT(*) FILTER (WHERE calling_type = 'Pre-Calling')::int AS pre_total,
             COUNT(*) FILTER (WHERE calling_type = 'Pre-Calling' AND is_completed = TRUE)::int AS pre_completed,
             COUNT(*) FILTER (WHERE calling_type = 'Pre-Calling' AND is_completed = FALSE)::int AS pre_pending,
             COUNT(*) FILTER (WHERE calling_type = 'Post-Calling')::int AS post_total,
             COUNT(*) FILTER (WHERE calling_type = 'Post-Calling' AND is_completed = TRUE)::int AS post_completed,
             COUNT(*) FILTER (WHERE calling_type = 'Post-Calling' AND is_completed = FALSE)::int AS post_pending
           FROM parcel_calling_entries
           WHERE 1=1 ${callerScopeDevotee}`,
          callerParams
        ),
        db.query(
          `SELECT
             COUNT(*) FILTER (WHERE (assigned_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date)::int AS today_assigned,
             COUNT(*) FILTER (WHERE assigned_to IS NULL AND status NOT IN ('Completed', 'Cancelled'))::int AS unassigned,
             COUNT(*) FILTER (WHERE due_date IS NOT NULL AND due_date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date AND status NOT IN ('Completed', 'Rejected', 'Cancelled'))::int AS overdue,
             COUNT(*) FILTER (WHERE status NOT IN ('Completed', 'Rejected', 'Cancelled'))::int AS active
           FROM seva_assignments
           ${isAdmin ? '' : 'WHERE assigned_to = $1'}`,
          isAdmin ? [] : [user.id]
        ),
        db.query(`SELECT COUNT(*)::int AS count FROM devotee_removals`),
        isAdmin
          ? db.query(`
              SELECT u.id, u.name, u.role,
                     COUNT(a.id)::int AS assigned,
                     COUNT(a.id) FILTER (WHERE a.is_completed = TRUE)::int AS completed,
                     COUNT(a.id) FILTER (WHERE a.is_completed = FALSE)::int AS pending
              FROM users u
              LEFT JOIN devotee_calling_assignments a ON a.assigned_to = u.id
              WHERE u.is_active = TRUE
              GROUP BY u.id, u.name, u.role
              HAVING COUNT(a.id) > 0
              ORDER BY assigned DESC
              LIMIT 8
            `)
          : Promise.resolve({ rows: [] }),
        isAdmin
          ? db.query(`SELECT id, name, role FROM users WHERE is_active = TRUE ORDER BY name ASC`)
          : Promise.resolve({ rows: [] }),
        db.query(
          `SELECT ${growthBucketExpr} AS label,
                  ${growthOrderExpr} AS sort_key,
                  COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
                  COUNT(*) FILTER (WHERE status = 'pending')::int AS pending
           FROM devotee_applications
           ${growthSqlWhere}
           GROUP BY label, sort_key
           ORDER BY sort_key ASC`,
          growthParams
        ),
        db.query(
          `SELECT
             COUNT(*) FILTER (WHERE workflow_status IN ('Registered', 'Ready for Dispatch', 'Ready for Delivery', 'Volunteer Assigned', 'Rescheduled'))::int AS pending,
             COUNT(*) FILTER (WHERE workflow_status IN ('Dispatched', 'Handed Over'))::int AS dispatched,
             COUNT(*) FILTER (WHERE workflow_status IN ('In Transit', 'Out for Delivery'))::int AS in_transit,
             COUNT(*) FILTER (WHERE workflow_status = 'Delivered')::int AS delivered,
             COUNT(*) FILTER (WHERE workflow_status IN ('Failed', 'Returned'))::int AS returned
           FROM parcels
           WHERE ${pChartConds.join(' AND ')}`,
          pChartParams
        ),
        db.query(
          `SELECT
             COUNT(*) FILTER (WHERE is_completed = TRUE)::int AS completed,
             COUNT(*) FILTER (WHERE is_completed = FALSE AND status <> 'Follow-up Pending' AND follow_up_date IS NULL)::int AS pending,
             COUNT(*) FILTER (WHERE is_completed = FALSE AND (status = 'Follow-up Pending' OR follow_up_date IS NOT NULL))::int AS callback,
             COUNT(*) FILTER (WHERE is_completed = FALSE AND status = 'Not Called')::int AS not_answered
           FROM devotee_calling_assignments
           WHERE ${cDevConds.join(' AND ')}`,
          cParams
        ),
        db.query(
          `SELECT
             calling_type,
             COUNT(*) FILTER (WHERE is_completed = TRUE)::int AS completed,
             COUNT(*) FILTER (WHERE is_completed = FALSE AND status NOT IN ('Call Back Required', 'Not Reachable', 'Switched Off', 'Busy', 'Not Called'))::int AS pending,
             COUNT(*) FILTER (WHERE is_completed = FALSE AND status = 'Call Back Required')::int AS callback,
             COUNT(*) FILTER (WHERE is_completed = FALSE AND status IN ('Not Called', 'Not Reachable', 'Switched Off', 'Busy'))::int AS not_answered
           FROM parcel_calling_entries
           WHERE ${cParConds.join(' AND ')}
           GROUP BY calling_type`,
          cParams
        ),
        db.query(
          `SELECT COUNT(*)::int AS unread FROM seva_notifications WHERE recipient_user_id = $1 AND is_read = FALSE`,
          [user.id]
        ),
        db.query(
          `SELECT id, user_name, action, entity_type, entity_id, details, created_at
             FROM audit_logs
            ${isAdmin ? '' : 'WHERE user_id = $1'}
            ORDER BY id DESC
            LIMIT $${isAdmin ? 1 : 2} OFFSET $${isAdmin ? 2 : 3}`,
          isAdmin ? [activityLimit, activityOffset] : [user.id, activityLimit, activityOffset]
        ),
        db.query(
          `SELECT COUNT(*)::int AS total FROM audit_logs ${isAdmin ? '' : 'WHERE user_id = $1'}`,
          isAdmin ? [] : [user.id]
        ),
      ]);

      const val = (r, fallback) => (r.status === 'fulfilled' ? r.value : fallback);
      const appStats = val(appStatsRes, { rows: [{}] }).rows[0] || {};
      const pOv = val(parcelOverviewRes, { rows: [{}] }).rows[0] || {};
      const devCall = val(devCallRes, { rows: [{}] }).rows[0] || {};
      const parCall = val(parCallRes, { rows: [{}] }).rows[0] || {};
      const sevaTasks = val(sevaTasksRes, { rows: [{}] }).rows[0] || {};
      const removalsCount = val(removalsRes, { rows: [{ count: 0 }] }).rows[0]?.count || 0;
      const staffWorkload = val(staffWorkloadRes, { rows: [] }).rows || [];
      const staffOptions = val(staffListRes, { rows: [] }).rows || [];
      const growthSeries = val(growthTrendRes, { rows: [] }).rows || [];
      const parcelChart = val(parcelChartRes, { rows: [{}] }).rows[0] || {};
      const cDev = val(callingChartDevRes, { rows: [{}] }).rows[0] || {};
      const cParRows = val(callingChartParRes, { rows: [] }).rows || [];
      const unreadNotifs = val(notifRes, { rows: [{ unread: 0 }] }).rows[0]?.unread || 0;
      const auditRows = val(auditRes, { rows: [] }).rows || [];
      const auditTotal = val(auditCountRes, { rows: [{ total: 0 }] }).rows[0]?.total || 0;

      const cPre = cParRows.find((r) => r.calling_type === 'Pre-Calling') || {};
      const cPost = cParRows.find((r) => r.calling_type === 'Post-Calling') || {};

      let callingPerf = { completed: 0, pending: 0, callback: 0, notAnswered: 0 };
      if (callingCategory === 'sambandha') {
        callingPerf = {
          completed: cDev.completed || 0,
          pending: cDev.pending || 0,
          callback: cDev.callback || 0,
          notAnswered: cDev.not_answered || 0,
        };
      } else if (callingCategory === 'prasthana') {
        callingPerf = {
          completed: cPre.completed || 0,
          pending: cPre.pending || 0,
          callback: cPre.callback || 0,
          notAnswered: cPre.not_answered || 0,
        };
      } else if (callingCategory === 'prapti') {
        callingPerf = {
          completed: cPost.completed || 0,
          pending: cPost.pending || 0,
          callback: cPost.callback || 0,
          notAnswered: cPost.not_answered || 0,
        };
      } else {
        callingPerf = {
          completed: (cDev.completed || 0) + (cPre.completed || 0) + (cPost.completed || 0),
          pending: (cDev.pending || 0) + (cPre.pending || 0) + (cPost.pending || 0),
          callback: (cDev.callback || 0) + (cPre.callback || 0) + (cPost.callback || 0),
          notAnswered: (cDev.not_answered || 0) + (cPre.not_answered || 0) + (cPost.not_answered || 0),
        };
      }

      const [monthlyDevCallRes, monthlyParCallRes] = await Promise.allSettled([
        db.query(
          `SELECT EXTRACT(MONTH FROM COALESCE(completed_at, created_at) AT TIME ZONE 'Asia/Kolkata')::int AS month,
                  COUNT(*)::int AS count
             FROM devotee_calling_assignments
            WHERE EXTRACT(YEAR FROM COALESCE(completed_at, created_at) AT TIME ZONE 'Asia/Kolkata')::int = $1
            GROUP BY month`,
          [currentYear]
        ),
        db.query(
          `SELECT EXTRACT(MONTH FROM COALESCE(completed_at, created_at) AT TIME ZONE 'Asia/Kolkata')::int AS month,
                  COUNT(*)::int AS count
             FROM parcel_calling_entries
            WHERE EXTRACT(YEAR FROM COALESCE(completed_at, created_at) AT TIME ZONE 'Asia/Kolkata')::int = $1
            GROUP BY month`,
          [currentYear]
        ),
      ]);
      const monthlyCalling = Array.from({ length: 12 }, (_, idx) => ({
        month: idx + 1,
        shortName: MONTH_NAMES[idx].slice(0, 3),
        name: MONTH_NAMES[idx],
        count: 0,
      }));
      for (const r of (monthlyDevCallRes.status === 'fulfilled' ? monthlyDevCallRes.value.rows : [])) {
        if (r.month >= 1 && r.month <= 12) monthlyCalling[r.month - 1].count += r.count;
      }
      for (const r of (monthlyParCallRes.status === 'fulfilled' ? monthlyParCallRes.value.rows : [])) {
        if (r.month >= 1 && r.month <= 12) monthlyCalling[r.month - 1].count += r.count;
      }

      const pct = (done, total) => (total > 0 ? Math.round((done / total) * 100) : 0);

      res.json({
        generatedAt: new Date().toISOString(),
        kpi: {
          totalDevotees: can('devotees') ? rows.length : null,
          activeDevotees: can('devotees') ? verifiedCount : null,
          newRegistrations: can('applications') ? (appStats.pending ?? 0) : null,
          callingPending:
            (can('devotee_calling') ? (devCall.pending || 0) : 0) +
            (can('parcel_calling') ? ((parCall.pre_pending || 0) + (parCall.post_pending || 0)) : 0),
          parcelPending: can('parcels') ? (pOv.pending ?? 0) : null,
          parcelsInTransit: can('parcels') ? ((pOv.in_transit || 0) + (pOv.dispatched || 0)) : null,
          todayBirthdays: can('birthdays') || can('devotees') ? todayBirthdaysCount : null,
          todayAnniversaries: can('anniversaries') || can('devotees') ? todayAnniversariesCount : null,
        },
        dailySeva: {
          sambandha: can('devotee_calling')
            ? {
                total: devCall.total || 0,
                completed: devCall.completed || 0,
                pending: devCall.pending || 0,
                followUp: devCall.followup || 0,
                pct: pct(devCall.completed || 0, devCall.total || 0),
              }
            : null,
          prasthana: can('parcel_calling')
            ? {
                total: parCall.pre_total || 0,
                completed: parCall.pre_completed || 0,
                pending: parCall.pre_pending || 0,
                pct: pct(parCall.pre_completed || 0, parCall.pre_total || 0),
              }
            : null,
          prapti: can('parcel_calling')
            ? {
                total: parCall.post_total || 0,
                completed: parCall.post_completed || 0,
                pending: parCall.post_pending || 0,
                pct: pct(parCall.post_completed || 0, parCall.post_total || 0),
              }
            : null,
          tasks: {
            todayAssigned: sevaTasks.today_assigned || 0,
            unassigned: sevaTasks.unassigned || 0,
            overdue: sevaTasks.overdue || 0,
            active: sevaTasks.active || 0,
          },
          staffWorkload,
        },
        parcelOverview: can('parcels')
          ? {
              total: pOv.total || 0,
              localDelivery: pOv.local_delivery || 0,
              courier: pOv.courier || 0,
              pending: pOv.pending || 0,
              dispatched: pOv.dispatched || 0,
              inTransit: pOv.in_transit || 0,
              delivered: pOv.delivered || 0,
              returnedFailed: pOv.returned_failed || 0,
            }
          : null,
        celebrations: {
          todayBirthdaysCount,
          todayAnniversariesCount,
          upcomingBirthdaysCount,
          upcomingAnniversariesCount,
          wishesPending,
          wishesSent,
          upcomingBirthdays:
            can('birthdays') || can('devotees') ? upcomingBirthdays.slice(0, 25) : [],
          upcomingAnniversaries:
            can('anniversaries') || can('devotees') ? upcomingAnniversaries.slice(0, 25) : [],
        },
        alerts: {
          pendingApplications: can('applications') ? (appStats.pending || 0) : null,
          pendingRemovals: can('removals') ? removalsCount : null,
          unverifiedAddresses: can('devotees_edit') || can('devotees') ? unverifiedCount : null,
          unassignedSeva: can('seva_manage') ? (sevaTasks.unassigned || 0) : null,
          overdueTasks: can('seva_manage') || can('seva_view') ? (sevaTasks.overdue || 0) : null,
          courierUpdatesNeeded: can('parcels_dispatch') || can('parcels') ? (pOv.courier_no_awb || 0) : null,
          unreadNotifications: unreadNotifs,
        },
        charts: {
          monthlyBirthdays,
          monthlyAnniversaries,
          monthlyCalling,
          devoteeGrowth: can('applications') || can('devotees') ? growthSeries : [],
          callingPerformance: callingPerf,
          staffOptions,
          parcelPerformance: can('parcels')
            ? {
                pending: parcelChart.pending || 0,
                dispatched: parcelChart.dispatched || 0,
                inTransit: parcelChart.in_transit || 0,
                delivered: parcelChart.delivered || 0,
                returned: parcelChart.returned || 0,
              }
            : null,
        },
        recentActivity: {
          items: auditRows,
          total: auditTotal,
          page: activityPage,
          totalPages: Math.max(1, Math.ceil(auditTotal / activityLimit)),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = createAnalyticsRoutes;
