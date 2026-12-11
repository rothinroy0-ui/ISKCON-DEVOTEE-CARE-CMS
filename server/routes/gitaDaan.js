const express = require('express');
const { logAudit } = require('../db');
const {
  ensureGitaDaanSchema,
  DEFAULT_GITA_DAAN_CONFIG,
} = require('../gitaDaanMigration');

const PAYMENT_MODES = ['UPI', 'Bank Transfer', 'Cash', 'Card', 'Cheque', 'Online'];
const PUBLIC_PAYMENT_MODES = ['UPI', 'Bank Transfer', 'Cash'];
const PAYMENT_STATUSES = ['Pending Verification', 'Verified', 'Cancelled'];

let schemaPromise = null;

async function guaranteeSchema(db) {
  if (!schemaPromise) {
    schemaPromise = ensureGitaDaanSchema(db).catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
}

function formatWhatsAppNumber(raw) {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) digits = `91${digits}`;
  return digits;
}

function buildGitaDaanWhatsAppMessage(donation, config = {}) {
  const items = Array.isArray(donation.items_json) ? donation.items_json : [];
  const itemLines = items
    .map(
      (it) =>
        `• ${it.title}${it.category === 'pack' && it.language ? ` (${it.language})` : ''} × ${it.quantity} = ₹${Number(it.line_total || 0).toLocaleString('en-IN')}`
    )
    .join('\n');

  return [
    `Hare Krishna ${donation.donor_name}! 🙏`,
    `Your Gita Daan payment is *approved* at *${config.templeName || 'ISKCON Durgapur (Radhapur)'}*.`,
    '',
    `*Receipt No:* ${donation.receipt_no || `GD-${donation.id}`}`,
    `*Total Gitas Sponsored:* ${donation.total_gitas || 0}`,
    `*Total Amount:* ₹${Number(donation.total_amount || 0).toLocaleString('en-IN')} (${donation.payment_mode})`,
    `*Status:* ${donation.payment_status}`,
    itemLines ? `\n*Offerings:*\n${itemLines}` : '',
    donation.preferred_language ? `*Preferred Language:* ${donation.preferred_language}` : '',
    '',
    'May Sri Sri Radha Madhav & Lord Sri Krishna bless you and your family abundantly! 🌸',
  ]
    .filter((l) => l !== null && l !== undefined)
    .join('\n');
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
      // fallback to waUrl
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
      // fallback to waUrl
    }
  }

  return { phone, message, waUrl, autoSent };
}

function cleanText(raw, maxLen = 250) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  return s.slice(0, maxLen);
}

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91') && digits.length === 12) {
    return digits.slice(2);
  }
  return digits;
}

function parseIntBounded(raw, min, max, fallback = 0) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) return fallback;
  return rounded;
}

async function readGitaDaanConfig(db) {
  const r = await db
    .query("SELECT value FROM portal_settings WHERE key = 'gita_daan_config'")
    .catch(() => ({ rows: [] }));
  if (r.rows.length === 0) return { ...DEFAULT_GITA_DAAN_CONFIG };
  try {
    return { ...DEFAULT_GITA_DAAN_CONFIG, ...JSON.parse(r.rows[0].value) };
  } catch {
    return { ...DEFAULT_GITA_DAAN_CONFIG };
  }
}

async function buildLineItemsAndTotals(db, rawItems, rawCustomAmount, config) {
  const requested = Array.isArray(rawItems) ? rawItems : [];
  const qtyByItemId = new Map();
  const langByItemId = new Map();

  for (const entry of requested) {
    const itemId = Number(entry?.itemId || entry?.id);
    const qty = parseIntBounded(entry?.quantity, 0, 500, 0);
    if (!Number.isInteger(itemId) || itemId <= 0 || qty <= 0) continue;
    qtyByItemId.set(itemId, Math.min(500, (qtyByItemId.get(itemId) || 0) + qty));
    const prefLang = cleanText(entry?.preferred_language, 60);
    if (prefLang) langByItemId.set(itemId, prefLang);
  }

  let dbItems = [];
  if (qtyByItemId.size > 0) {
    const ids = Array.from(qtyByItemId.keys());
    const res = await db.query(
      `SELECT id, code, title, category, language, gita_count, amount
         FROM gita_daan_items
        WHERE id = ANY($1::int[]) AND is_active = TRUE`,
      [ids]
    );
    dbItems = res.rows;
  }

  const lineItems = [];
  let itemsSubtotal = 0;
  let totalGitas = 0;

  for (const item of dbItems) {
    const quantity = qtyByItemId.get(item.id) || 0;
    if (quantity <= 0) continue;
    const lineTotal = Number(item.amount) * quantity;
    const gitaCopies = Number(item.gita_count || 1) * quantity;
    itemsSubtotal += lineTotal;
    totalGitas += gitaCopies;
    const chosenLanguage =
      item.category === 'pack' && langByItemId.get(item.id)
        ? langByItemId.get(item.id)
        : item.language || '';
    lineItems.push({
      id: item.id,
      code: item.code,
      title: item.title,
      category: item.category,
      language: chosenLanguage,
      unit_amount: Number(item.amount),
      gita_count: Number(item.gita_count || 1),
      quantity,
      total_copies: gitaCopies,
      line_total: lineTotal,
    });
  }

  const allowCustom = config.allowCustomAmount !== false;
  const customAmount = allowCustom
    ? parseIntBounded(rawCustomAmount, 0, 1000000, 0)
    : 0;
  const totalAmount = itemsSubtotal + customAmount;

  return { lineItems, customAmount, totalGitas, totalAmount };
}

async function withTransaction(db, fn) {
  if (typeof db.connect !== 'function') return fn(db);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw err;
  } finally {
    client.release();
  }
}

async function insertDonationWithReceipt(db, fields, returningClause) {
  return withTransaction(db, async (tx) => {
    const ins = await tx.query(
      `INSERT INTO gita_daan_donations (
         devotee_id, donor_name, donor_phone, donor_email, donor_city, donor_pan,
         gotra, preferred_language, sankalpa_purpose, items_json, custom_amount, total_gitas, total_amount,
         payment_mode, payment_status, transaction_ref, upi_id_used, source, notes,
         collected_by, collected_by_name, verified_by, verified_by_name, verified_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10::jsonb, $11, $12, $13,
         $14, $15, $16, $17, $18, $19,
         $20, $21, $22, $23, $24
       )
       RETURNING id`,
      [
        fields.devoteeId ?? null,
        fields.donorName,
        fields.donorPhone,
        fields.donorEmail ?? null,
        fields.donorCity ?? null,
        fields.donorPan ?? null,
        fields.gotra ?? null,
        fields.preferredLanguage ?? null,
        fields.sankalpaPurpose ?? null,
        JSON.stringify(fields.lineItems || []),
        fields.customAmount ?? 0,
        fields.totalGitas ?? 0,
        fields.totalAmount,
        fields.paymentMode,
        fields.paymentStatus,
        fields.transactionRef ?? null,
        fields.upiIdUsed ?? null,
        fields.source,
        fields.notes ?? null,
        fields.collectedBy ?? null,
        fields.collectedByName ?? null,
        fields.verifiedBy ?? null,
        fields.verifiedByName ?? null,
        fields.verifiedAt ?? null,
      ]
    );

    const newId = ins.rows[0].id;
    const upd = await tx.query(
      `UPDATE gita_daan_donations
          SET receipt_no = 'GD-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || LPAD(id::text, 4, '0')
        WHERE id = $1
        RETURNING ${returningClause}`,
      [newId]
    );

    return upd.rows[0];
  });
}

function createGitaDaanRoutes(db, { requireAuth, requirePermission }) {
  const router = express.Router();

  router.use(async (_req, _res, next) => {
    try {
      await guaranteeSchema(db);
      next();
    } catch (err) {
      next(err);
    }
  });

  // ── Public Endpoints (no auth required) ───────────────────────────────────

  router.get('/public/catalog', async (_req, res, next) => {
    try {
      const [config, itemsRes, statsRes] = await Promise.all([
        readGitaDaanConfig(db),
        db.query(
          `SELECT id, code, title, subtitle, category, language, gita_count, amount, badge, sort_order
             FROM gita_daan_items
            WHERE is_active = TRUE
            ORDER BY sort_order ASC, id ASC`
        ),
        db.query(
          `SELECT
             COALESCE(SUM(total_gitas) FILTER (WHERE payment_status = 'Verified'), 0)::int AS verified_gitas,
             COALESCE(SUM(total_gitas) FILTER (WHERE payment_status = 'Verified'), 0)::int AS total_gitas,
             COUNT(*) FILTER (WHERE payment_status = 'Verified')::int AS donor_count
           FROM gita_daan_donations`
        ),
      ]);

      res.json({
        enabled: config.publicEnabled !== false,
        config: {
          templeName: config.templeName,
          campaignTitle: config.campaignTitle,
          campaignSubtitle: config.campaignSubtitle,
          eventDate: config.eventDate,
          heroHighlight1: config.heroHighlight1,
          heroHighlight2: config.heroHighlight2,
          upiId: config.upiId,
          upiPayeeName: config.upiPayeeName,
          bankName: config.bankName,
          bankAccountNo: config.bankAccountNo,
          bankIfsc: config.bankIfsc,
          urn80g: config.urn80g,
          contactPhone: config.contactPhone,
          contactWhatsApp: config.contactWhatsApp,
          allowCustomAmount: config.allowCustomAmount !== false,
        },
        items: itemsRes.rows,
        stats: statsRes.rows[0] || { verified_gitas: 0, total_gitas: 0, donor_count: 0 },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/public/donate', async (req, res, next) => {
    try {
      const config = await readGitaDaanConfig(db);
      if (config.publicEnabled === false) {
        return res
          .status(403)
          .json({ error: 'Online Gita Daan donations are currently paused. Please contact the temple.' });
      }

      const body = req.body || {};
      const donorName = cleanText(body.donor_name, 120);
      const donorPhone = normalizePhone(body.donor_phone);
      const donorEmail = cleanText(body.donor_email, 140);
      const donorCity = cleanText(body.donor_city, 100);
      const donorPan = cleanText(body.donor_pan, 20);
      const gotra = cleanText(body.gotra, 80);
      const preferredLanguage = cleanText(body.preferred_language, 60);
      const sankalpaPurpose = cleanText(body.sankalpa_purpose, 300);
      const paymentMode = PUBLIC_PAYMENT_MODES.includes(body.payment_mode)
        ? body.payment_mode
        : 'UPI';
      const transactionRef = cleanText(body.transaction_ref, 100);

      if (!donorName || donorName.length < 2) {
        return res.status(400).json({ error: 'Please enter your full name.' });
      }
      if (donorPhone.length < 10 || donorPhone.length > 15) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
      }
      if (donorPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(donorPan)) {
        return res.status(400).json({ error: 'Invalid PAN format (e.g. ABCDE1234F).' });
      }
      if (paymentMode !== 'Cash' && (!transactionRef || transactionRef.length < 4)) {
        return res.status(400).json({
          error: 'Please enter the UPI / Bank Transaction Reference (UTR) number after paying.',
        });
      }

      const { lineItems, customAmount, totalGitas, totalAmount } = await buildLineItemsAndTotals(
        db,
        body.items,
        body.custom_amount,
        config
      );

      if (totalAmount <= 0) {
        return res.status(400).json({
          error: 'Please select at least one Bhagavad Gita / pack or enter a valid donation amount.',
        });
      }

      const donation = await insertDonationWithReceipt(
        db,
        {
          donorName,
          donorPhone,
          donorEmail,
          donorCity,
          donorPan: donorPan ? donorPan.toUpperCase() : null,
          gotra,
          preferredLanguage,
          sankalpaPurpose,
          lineItems,
          customAmount,
          totalGitas,
          totalAmount,
          paymentMode,
          paymentStatus: 'Pending Verification',
          transactionRef,
          upiIdUsed: paymentMode === 'UPI' ? cleanText(config.upiId, 120) : null,
          source: 'public',
        },
        `id, receipt_no, donor_name, donor_phone, donor_email, donor_city,
         gotra, preferred_language, sankalpa_purpose, items_json, custom_amount, total_gitas,
         total_amount, payment_mode, payment_status, transaction_ref, created_at`
      );
      await logAudit(
        db,
        null,
        'GITA_DAAN_PUBLIC_DONATE',
        'gita_daan_donations',
        donation.id,
        `Public Gita Daan ${donation.receipt_no}: ₹${donation.total_amount} (${donation.total_gitas} Gitas) by ${donation.donor_name}`
      );

      res.status(201).json({ ok: true, donation });
    } catch (err) {
      next(err);
    }
  });

  // Public receipt/approval status check (requires receiptNo + matching phone)
  router.get('/public/status/:receiptNo', async (req, res, next) => {
    try {
      const receiptNo = cleanText(req.params.receiptNo, 40);
      const phone = normalizePhone(req.query.phone);
      if (!receiptNo || phone.length < 10) {
        return res.status(400).json({ error: 'Receipt number and WhatsApp number are required.' });
      }
      const r = await db.query(
        `SELECT id, receipt_no, donor_name, donor_phone, donor_city, preferred_language,
                items_json, custom_amount, total_gitas, total_amount, payment_mode,
                payment_status, transaction_ref, receipt_sent, verified_at, created_at
           FROM gita_daan_donations
          WHERE UPPER(receipt_no) = UPPER($1)
            AND RIGHT(REGEXP_REPLACE(COALESCE(donor_phone, ''), '\\D', '', 'g'), 10) = RIGHT($2, 10)
          LIMIT 1`,
        [receiptNo, phone]
      );
      if (r.rows.length === 0) {
        return res.status(404).json({ error: 'Donation receipt not found.' });
      }
      res.json({ donation: r.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  // Public status lookup by WhatsApp number (+ optional receipt number)
  router.get('/public/lookup', async (req, res, next) => {
    try {
      const phone = normalizePhone(req.query.phone);
      const receiptNo = cleanText(req.query.receipt, 40);
      if (phone.length < 10) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit WhatsApp number.' });
      }
      const params = [phone];
      let receiptFilter = '';
      if (receiptNo) {
        params.push(receiptNo);
        receiptFilter = ` AND UPPER(receipt_no) = UPPER($${params.length})`;
      }
      const r = await db.query(
        `SELECT id, receipt_no, donor_name, donor_phone, donor_city, preferred_language,
                items_json, custom_amount, total_gitas, total_amount, payment_mode,
                payment_status, transaction_ref, receipt_sent, verified_at, created_at
           FROM gita_daan_donations
          WHERE RIGHT(REGEXP_REPLACE(COALESCE(donor_phone, ''), '\\D', '', 'g'), 10) = RIGHT($1, 10)
            ${receiptFilter}
          ORDER BY created_at DESC, id DESC
          LIMIT 10`,
        params
      );
      res.json({ donations: r.rows });
    } catch (err) {
      next(err);
    }
  });

  // ── Authenticated CMS Endpoints ───────────────────────────────────────────

  router.use(requireAuth);

  router.get('/overview', requirePermission('gita_daan'), async (req, res, next) => {
    try {
      const { search = '', status = 'all', mode = 'all', source = 'all' } = req.query;
      const where = [];
      const params = [];

      if (status && status !== 'all' && PAYMENT_STATUSES.includes(status)) {
        params.push(status);
        where.push(`payment_status = $${params.length}`);
      }
      if (mode && mode !== 'all' && PAYMENT_MODES.includes(mode)) {
        params.push(mode);
        where.push(`payment_mode = $${params.length}`);
      }
      if (source && source !== 'all' && ['cms', 'public'].includes(source)) {
        params.push(source);
        where.push(`source = $${params.length}`);
      }
      if (String(search).trim()) {
        const q = `%${String(search).trim()}%`;
        params.push(q);
        const idx = params.length;
        where.push(
          `(donor_name ILIKE $${idx} OR donor_phone ILIKE $${idx} OR COALESCE(receipt_no,'') ILIKE $${idx} OR COALESCE(transaction_ref,'') ILIKE $${idx} OR COALESCE(donor_city,'') ILIKE $${idx})`
        );
      }

      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

      const [config, itemsRes, donationsRes, summaryRes, allNonCancelledRes] = await Promise.all([
        readGitaDaanConfig(db),
        db.query(
          `SELECT id, code, title, subtitle, category, language, gita_count, amount, badge, sort_order, is_active, updated_at
             FROM gita_daan_items
            ORDER BY sort_order ASC, id ASC`
        ),
        db.query(
          `SELECT *
             FROM gita_daan_donations
             ${whereSql}
            ORDER BY created_at DESC, id DESC
            LIMIT 500`,
          params
        ),
        db.query(`
          SELECT
            COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'Verified'), 0)::bigint AS verified_amount,
            COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'Pending Verification'), 0)::bigint AS pending_amount,
            COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'Verified'), 0)::bigint AS total_amount,
            COALESCE(SUM(total_gitas) FILTER (WHERE payment_status = 'Verified'), 0)::int AS verified_gitas,
            COALESCE(SUM(total_gitas) FILTER (WHERE payment_status = 'Verified'), 0)::int AS total_gitas,
            COUNT(*) FILTER (WHERE payment_status = 'Pending Verification')::int AS pending_count,
            COUNT(*) FILTER (WHERE payment_status = 'Verified')::int AS verified_count,
            COUNT(*) FILTER (WHERE payment_status = 'Verified')::int AS active_donations_count
          FROM gita_daan_donations
        `),
        db.query(`
          SELECT items_json, custom_amount, payment_mode, payment_status
            FROM gita_daan_donations
           WHERE payment_status = 'Verified'
        `),
      ]);

      const byLanguage = {};
      const byMode = {};
      for (const row of allNonCancelledRes.rows) {
        const modeKey = row.payment_mode || 'Other';
        byMode[modeKey] = (byMode[modeKey] || 0) + 1;
        const arr = Array.isArray(row.items_json) ? row.items_json : [];
        for (const item of arr) {
          const langKey = item.language || item.title || 'Other';
          if (!byLanguage[langKey]) {
            byLanguage[langKey] = { language: langKey, copies: 0, amount: 0 };
          }
          byLanguage[langKey].copies += Number(item.total_copies || item.quantity || 0);
          byLanguage[langKey].amount += Number(item.line_total || 0);
        }
      }

      const languageBreakdown = Object.values(byLanguage).sort((a, b) => b.copies - a.copies);

      res.json({
        config,
        items: itemsRes.rows,
        donations: donationsRes.rows,
        summary: summaryRes.rows[0] || {},
        languageBreakdown,
        byMode,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/donations', requirePermission('gita_daan'), async (req, res, next) => {
    try {
      const config = await readGitaDaanConfig(db);
      const body = req.body || {};

      const donorName = cleanText(body.donor_name, 120);
      const donorPhone = normalizePhone(body.donor_phone);
      const donorEmail = cleanText(body.donor_email, 140);
      const donorCity = cleanText(body.donor_city, 100);
      const donorPan = cleanText(body.donor_pan, 20);
      const gotra = cleanText(body.gotra, 80);
      const preferredLanguage = cleanText(body.preferred_language, 60);
      const sankalpaPurpose = cleanText(body.sankalpa_purpose, 300);
      const notes = cleanText(body.notes, 300);
      const paymentMode = PAYMENT_MODES.includes(body.payment_mode) ? body.payment_mode : 'Cash';
      const transactionRef = cleanText(body.transaction_ref, 100);
      const devoteeIdRaw = Number(body.devotee_id);
      const devoteeId = Number.isInteger(devoteeIdRaw) && devoteeIdRaw > 0 ? devoteeIdRaw : null;

      if (!donorName || donorName.length < 2) {
        return res.status(400).json({ error: 'Donor name is required.' });
      }
      if (donorPhone.length < 10 || donorPhone.length > 15) {
        return res.status(400).json({ error: 'Valid 10-digit donor phone number is required.' });
      }
      if (donorPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(donorPan)) {
        return res.status(400).json({ error: 'Invalid PAN format (e.g. ABCDE1234F).' });
      }

      const requestedStatus = body.payment_status === 'Pending Verification'
        ? 'Pending Verification'
        : 'Verified';

      const { lineItems, customAmount, totalGitas, totalAmount } = await buildLineItemsAndTotals(
        db,
        body.items,
        body.custom_amount,
        { ...config, allowCustomAmount: true }
      );

      if (totalAmount <= 0) {
        return res.status(400).json({
          error: 'Select at least one Gita edition / pack or enter a custom donation amount.',
        });
      }

      const actorName = req.user?.name || req.user?.username || 'Staff';
      const isVerified = requestedStatus === 'Verified';

      const donation = await insertDonationWithReceipt(
        db,
        {
          devoteeId,
          donorName,
          donorPhone,
          donorEmail,
          donorCity,
          donorPan: donorPan ? donorPan.toUpperCase() : null,
          gotra,
          preferredLanguage,
          sankalpaPurpose,
          lineItems,
          customAmount,
          totalGitas,
          totalAmount,
          paymentMode,
          paymentStatus: requestedStatus,
          transactionRef,
          upiIdUsed: paymentMode === 'UPI' ? cleanText(config.upiId, 120) : null,
          source: 'cms',
          notes,
          collectedBy: req.user?.id || null,
          collectedByName: actorName,
          verifiedBy: isVerified ? req.user?.id || null : null,
          verifiedByName: isVerified ? actorName : null,
          verifiedAt: isVerified ? new Date() : null,
        },
        '*'
      );
      let whatsappNotification = null;
      if (isVerified) {
        const configNow = await readGitaDaanConfig(db);
        const msg = buildGitaDaanWhatsAppMessage(donation, configNow);
        whatsappNotification = await sendWhatsAppNotification(donation.donor_phone, msg);
        if (whatsappNotification?.autoSent) {
          await db.query(
            'UPDATE gita_daan_donations SET receipt_sent = TRUE, updated_at = NOW() WHERE id = $1',
            [donation.id]
          );
          donation.receipt_sent = true;
        }
      }

      await logAudit(
        db,
        req.user,
        'GITA_DAAN_CREATE',
        'gita_daan_donations',
        donation.id,
        `Recorded Gita Daan ${donation.receipt_no}: ₹${donation.total_amount} (${donation.total_gitas} Gitas) via ${donation.payment_mode}`
      );

      res.status(201).json({ ok: true, donation, whatsappNotification });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/donations/:id/status',
    requirePermission('gita_daan_manage', 'gita_daan'),
    async (req, res, next) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'Invalid donation id' });
        }

        const { payment_status, transaction_ref, notes } = req.body || {};
        if (!PAYMENT_STATUSES.includes(payment_status)) {
          return res.status(400).json({ error: 'Invalid payment status' });
        }

        const actorName = req.user?.name || req.user?.username || 'Staff';
        const isVerified = payment_status === 'Verified';

        const updated = await db.query(
          `UPDATE gita_daan_donations
              SET payment_status = $1,
                  transaction_ref = COALESCE($2, transaction_ref),
                  notes = COALESCE($3, notes),
                  verified_by = CASE WHEN $4 THEN $5::int ELSE verified_by END,
                  verified_by_name = CASE WHEN $4 THEN $6::text ELSE verified_by_name END,
                  verified_at = CASE WHEN $4 THEN NOW() ELSE verified_at END,
                  updated_at = NOW()
            WHERE id = $7
            RETURNING *`,
          [
            payment_status,
            cleanText(transaction_ref, 100),
            cleanText(notes, 300),
            isVerified,
            req.user?.id || null,
            actorName,
            id,
          ]
        );

        if (updated.rows.length === 0) {
          return res.status(404).json({ error: 'Donation record not found' });
        }

        const row = updated.rows[0];
        let whatsappNotification = null;
        if (isVerified) {
          const configNow = await readGitaDaanConfig(db);
          const msg = buildGitaDaanWhatsAppMessage(row, configNow);
          whatsappNotification = await sendWhatsAppNotification(row.donor_phone, msg);
          if (whatsappNotification?.autoSent) {
            await db.query(
              'UPDATE gita_daan_donations SET receipt_sent = TRUE, updated_at = NOW() WHERE id = $1',
              [row.id]
            );
            row.receipt_sent = true;
          }
        }

        await logAudit(
          db,
          req.user,
          'GITA_DAAN_STATUS',
          'gita_daan_donations',
          row.id,
          `Updated ${row.receipt_no} status to ${payment_status}`
        );

        res.json({ ok: true, donation: row, whatsappNotification });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch('/donations/:id/receipt', requirePermission('gita_daan'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid donation id' });
      }
      const updated = await db.query(
        `UPDATE gita_daan_donations
            SET receipt_sent = TRUE, updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [id]
      );
      if (updated.rows.length === 0) {
        return res.status(404).json({ error: 'Donation record not found' });
      }
      res.json({ ok: true, donation: updated.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/donations/:id/send-whatsapp', requirePermission('gita_daan'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid donation id' });
      }
      const r = await db.query('SELECT * FROM gita_daan_donations WHERE id = $1', [id]);
      if (r.rows.length === 0) {
        return res.status(404).json({ error: 'Donation record not found' });
      }
      const donation = r.rows[0];
      const configNow = await readGitaDaanConfig(db);
      const msg = buildGitaDaanWhatsAppMessage(donation, configNow);
      const whatsappNotification = await sendWhatsAppNotification(donation.donor_phone, msg);
      if (!whatsappNotification) {
        return res.status(400).json({ error: 'Donor does not have a valid WhatsApp number.' });
      }
      const updated = await db.query(
        'UPDATE gita_daan_donations SET receipt_sent = TRUE, updated_at = NOW() WHERE id = $1 RETURNING *',
        [id]
      );
      res.json({ ok: true, donation: updated.rows[0], whatsappNotification });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/donations/bulk-delete',
    requirePermission('gita_daan_manage'),
    async (req, res, next) => {
      try {
        const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
        const ids = Array.from(
          new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))
        ).slice(0, 500);

        if (ids.length === 0) {
          return res.status(400).json({ error: 'Select at least one valid donation record to delete.' });
        }

        const del = await db.query(
          'DELETE FROM gita_daan_donations WHERE id = ANY($1::int[]) RETURNING id, receipt_no',
          [ids]
        );

        const deletedReceipts = del.rows.map((r) => r.receipt_no).filter(Boolean);
        await logAudit(
          db,
          req.user,
          'GITA_DAAN_BULK_DELETE',
          'gita_daan_donations',
          null,
          `Bulk deleted ${del.rows.length} Gita Daan records (${deletedReceipts.slice(0, 10).join(', ')}${deletedReceipts.length > 10 ? '...' : ''})`
        );

        res.json({ ok: true, deletedCount: del.rows.length });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/donations/:id',
    requirePermission('gita_daan_manage'),
    async (req, res, next) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'Invalid donation id' });
        }
        const del = await db.query(
          'DELETE FROM gita_daan_donations WHERE id = $1 RETURNING id, receipt_no, donor_name, total_amount',
          [id]
        );
        if (del.rows.length === 0) {
          return res.status(404).json({ error: 'Donation record not found' });
        }
        const row = del.rows[0];
        await logAudit(
          db,
          req.user,
          'GITA_DAAN_DELETE',
          'gita_daan_donations',
          row.id,
          `Deleted donation ${row.receipt_no} (${row.donor_name}, ₹${row.total_amount})`
        );
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // ── Admin Settings & Catalog Management ───────────────────────────────────

  router.put(
    '/config',
    requirePermission('gita_daan_manage'),
    async (req, res, next) => {
      try {
        const current = await readGitaDaanConfig(db);
        const b = req.body || {};
        const nextConfig = {
          templeName: cleanText(b.templeName, 140) || current.templeName,
          campaignTitle: cleanText(b.campaignTitle, 160) || current.campaignTitle,
          campaignSubtitle: cleanText(b.campaignSubtitle, 320) || current.campaignSubtitle,
          eventDate: cleanText(b.eventDate, 80) || '',
          heroHighlight1: cleanText(b.heroHighlight1, 140) || '',
          heroHighlight2: cleanText(b.heroHighlight2, 160) || '',
          upiId: cleanText(b.upiId, 120) || '',
          upiPayeeName: cleanText(b.upiPayeeName, 100) || current.upiPayeeName,
          bankName: cleanText(b.bankName, 120) || '',
          bankAccountNo: cleanText(b.bankAccountNo, 60) || '',
          bankIfsc: cleanText(b.bankIfsc, 30) || '',
          urn80g: cleanText(b.urn80g, 80) || '',
          contactPhone: cleanText(b.contactPhone, 30) || '',
          contactWhatsApp: cleanText(b.contactWhatsApp, 30) || '',
          allowCustomAmount: b.allowCustomAmount !== undefined ? Boolean(b.allowCustomAmount) : current.allowCustomAmount,
          publicEnabled: b.publicEnabled !== undefined ? Boolean(b.publicEnabled) : current.publicEnabled,
        };

        const actorName = req.user?.name || req.user?.username || 'Admin';
        await db.query(
          `INSERT INTO portal_settings (key, value, updated_by, updated_at)
           VALUES ('gita_daan_config', $1, $2, NOW())
           ON CONFLICT (key) DO UPDATE SET
             value = EXCLUDED.value,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`,
          [JSON.stringify(nextConfig), actorName]
        );

        await logAudit(
          db,
          req.user,
          'GITA_DAAN_CONFIG_UPDATE',
          'portal_settings',
          null,
          `Updated Gita Daan campaign & payment configuration`
        );

        res.json({ ok: true, config: nextConfig });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/items',
    requirePermission('gita_daan_manage'),
    async (req, res, next) => {
      try {
        const b = req.body || {};
        const title = cleanText(b.title, 120);
        const category = b.category === 'pack' ? 'pack' : 'single';
        const amount = parseIntBounded(b.amount, 1, 1000000, 0);
        const gitaCount = parseIntBounded(b.gita_count, 1, 10000, 1);
        const sortOrder = parseIntBounded(b.sort_order, 1, 9999, 150);

        if (!title || amount <= 0) {
          return res.status(400).json({ error: 'Item title and positive amount are required.' });
        }

        const baseSlug = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 32);
        const code = cleanText(b.code, 50) || `${baseSlug || 'item'}-${Date.now().toString(36)}`;

        const inserted = await db.query(
          `INSERT INTO gita_daan_items
             (code, title, subtitle, category, language, gita_count, amount, badge, sort_order, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING *`,
          [
            code,
            title,
            cleanText(b.subtitle, 240),
            category,
            cleanText(b.language, 60),
            gitaCount,
            amount,
            cleanText(b.badge, 40),
            sortOrder,
            b.is_active !== false,
          ]
        );

        await logAudit(
          db,
          req.user,
          'GITA_DAAN_ITEM_CREATE',
          'gita_daan_items',
          inserted.rows[0].id,
          `Added Gita Daan item: ${title} (₹${amount})`
        );

        res.status(201).json({ ok: true, item: inserted.rows[0] });
      } catch (err) {
        if (err?.code === '23505') {
          return res.status(409).json({ error: 'An item with that code already exists.' });
        }
        next(err);
      }
    }
  );

  router.put(
    '/items/:id',
    requirePermission('gita_daan_manage'),
    async (req, res, next) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'Invalid item id' });
        }
        const b = req.body || {};
        const title = cleanText(b.title, 120);
        const category = b.category === 'pack' ? 'pack' : 'single';
        const amount = parseIntBounded(b.amount, 1, 1000000, 0);
        const gitaCount = parseIntBounded(b.gita_count, 1, 10000, 1);
        const sortOrder = parseIntBounded(b.sort_order, 1, 9999, 100);

        if (!title || amount <= 0) {
          return res.status(400).json({ error: 'Item title and positive amount are required.' });
        }

        const updated = await db.query(
          `UPDATE gita_daan_items
              SET title = $1,
                  subtitle = $2,
                  category = $3,
                  language = $4,
                  gita_count = $5,
                  amount = $6,
                  badge = $7,
                  sort_order = $8,
                  is_active = $9,
                  updated_at = NOW()
            WHERE id = $10
            RETURNING *`,
          [
            title,
            cleanText(b.subtitle, 240),
            category,
            cleanText(b.language, 60),
            gitaCount,
            amount,
            cleanText(b.badge, 40),
            sortOrder,
            b.is_active !== false,
            id,
          ]
        );

        if (updated.rows.length === 0) {
          return res.status(404).json({ error: 'Item not found' });
        }

        await logAudit(
          db,
          req.user,
          'GITA_DAAN_ITEM_UPDATE',
          'gita_daan_items',
          id,
          `Updated Gita Daan item: ${title} (₹${amount})`
        );

        res.json({ ok: true, item: updated.rows[0] });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/items/:id',
    requirePermission('gita_daan_manage'),
    async (req, res, next) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'Invalid item id' });
        }
        const del = await db.query(
          'DELETE FROM gita_daan_items WHERE id = $1 RETURNING id, title',
          [id]
        );
        if (del.rows.length === 0) {
          return res.status(404).json({ error: 'Item not found' });
        }
        await logAudit(
          db,
          req.user,
          'GITA_DAAN_ITEM_DELETE',
          'gita_daan_items',
          id,
          `Deleted Gita Daan item: ${del.rows[0].title}`
        );
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

module.exports = createGitaDaanRoutes;
