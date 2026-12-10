const express = require('express');
const { logAudit } = require('../db');
const { ensureParcelLotSchema } = require('../parcelLotMigration');
const { syncParcelCallingForStatus } = require('../callingMigration');

const LOT_TYPES = ['Courier', 'Local Delivery', 'Departmental'];
const LOT_STATUSES = [
  'Draft',
  'Open',
  'Partially Dispatched',
  'Fully Dispatched',
  'Completed',
  'Cancelled',
];
const PERMISSIONS = [
  'parcels_lots',
  'parcels',
  'parcels_manage',
  'parcels_durgapur',
  'parcels_courier',
  'parcels_seva',
  'devotees_edit',
];

function toId(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function cleanText(raw, max = 2000) {
  return String(raw || '').trim().slice(0, max);
}

function isoDate(raw) {
  const s = String(raw || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function derivedStatus(lot, stats) {
  if (!lot) return 'Draft';
  if (lot.status === 'Cancelled') return 'Cancelled';
  if (lot.status === 'Completed') return 'Completed';
  const total = Number(stats?.total_parcels || 0);
  const dispatched = Number(stats?.dispatched_count || 0);
  const delivered = Number(stats?.delivered_count || 0);
  if (total === 0) return 'Draft';
  if (dispatched === 0) return 'Open';
  if (dispatched < total) return 'Partially Dispatched';
  if (delivered >= total) return 'Completed';
  return 'Fully Dispatched';
}

const STATS_SQL = `
  SELECT l.id AS lot_id,
         COUNT(DISTINCT li.parcel_id)::int AS total_parcels,
         COUNT(DISTINCT di.parcel_id)::int AS dispatched_count,
         COUNT(DISTINCT di.parcel_id) FILTER (
           WHERE p.workflow_status = 'Delivered' OR p.gift_status = 'delivered'
         )::int AS delivered_count,
         COUNT(DISTINCT di.parcel_id) FILTER (
           WHERE p.workflow_status IN ('Returned', 'Rejected', 'Failed')
         )::int AS returned_count,
         COUNT(DISTINCT li.parcel_id) FILTER (
           WHERE di.parcel_id IS NULL
             AND p.workflow_status NOT IN ('Delivered', 'Returned', 'Rejected', 'Failed')
             AND COALESCE(p.gift_status, '') <> 'delivered'
         )::int AS pending_count
    FROM parcel_lots l
    LEFT JOIN parcel_lot_items li ON li.lot_id = l.id
    LEFT JOIN parcels p ON p.id = li.parcel_id
    LEFT JOIN parcel_dispatch_items di ON di.parcel_id = li.parcel_id
   GROUP BY l.id
`;

async function fetchStats(db, lotId = null) {
  const res = await db.query(
    lotId ? `${STATS_SQL} HAVING l.id = $1` : STATS_SQL,
    lotId ? [lotId] : []
  );
  const map = {};
  for (const row of res.rows) map[row.lot_id] = row;
  return map;
}

function createParcelLotRoutes(db, { requireAuth, requirePermission } = {}) {
  const router = express.Router();
  router.use(requireAuth);
  router.use(requirePermission(...PERMISSIONS));

  let schemaPromise = null;
  router.use(async (_req, _res, next) => {
    try {
      if (!schemaPromise) {
        schemaPromise = ensureParcelLotSchema(db).catch((err) => {
          schemaPromise = null;
          console.error('Parcel lot schema warning:', err?.message);
        });
      }
      await schemaPromise;
      next();
    } catch (err) {
      next(err);
    }
  });

  // ---------- Summary cards ----------
  router.get('/summary', async (_req, res, next) => {
    try {
      const map = await fetchStats(db);
      const lots = await db.query('SELECT id, status FROM parcel_lots');
      const sum = { total_lots: lots.rows.length, total_parcels: 0, pending: 0, dispatched: 0, delivered: 0, returned: 0 };
      for (const lot of lots.rows) {
        const s = map[lot.id] || {};
        sum.total_parcels += Number(s.total_parcels || 0);
        sum.pending += Number(s.pending_count || 0);
        sum.dispatched += Number(s.dispatched_count || 0);
        sum.delivered += Number(s.delivered_count || 0);
        sum.returned += Number(s.returned_count || 0);
      }
      res.json(sum);
    } catch (err) {
      next(err);
    }
  });

  // ---------- Parcels available for adding to a lot ----------
  router.get('/available-parcels', async (req, res, next) => {
    try {
      const lotId = toId(req.query.lotId);
      const q = cleanText(req.query.q, 100).toLowerCase();
      const params = [];
      const where = ['p.is_archived = FALSE'];
      if (lotId) {
        params.push(lotId);
        where.push(`NOT EXISTS (SELECT 1 FROM parcel_lot_items li WHERE li.lot_id = $${params.length} AND li.parcel_id = p.id)`);
      }
      if (q) {
        params.push(`%${q}%`);
        const i = params.length;
        where.push(`(p.parcel_code ILIKE $${i} OR p.full_name ILIKE $${i} OR COALESCE(p.contact_no,'') ILIKE $${i} OR COALESCE(p.awb_number,'') ILIKE $${i})`);
      }
      const result = await db.query(
        `SELECT p.id, p.parcel_code, p.full_name, p.contact_no, p.town_city,
                p.parcel_category, p.delivery_method, p.workflow_status, p.gift_status,
                p.awb_number, p.courier_partner, p.area, p.pin_code, p.created_at
           FROM parcels p
          WHERE ${where.join(' AND ')}
          ORDER BY p.id DESC LIMIT 100`,
        params
      );
      res.json({ parcels: result.rows });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Lot list ----------
  router.get('/', async (req, res, next) => {
    try {
      const q = cleanText(req.query.q, 100).toLowerCase();
      const type = LOT_TYPES.includes(req.query.type) ? req.query.type : '';
      const status = LOT_STATUSES.includes(req.query.status) ? req.query.status : '';
      const dateFrom = isoDate(req.query.dateFrom);
      const dateTo = isoDate(req.query.dateTo);
      const params = [];
      const where = [];
      if (q) {
        params.push(`%${q}%`);
        const i = params.length;
        where.push(`(l.lot_number ILIKE $${i} OR l.lot_name ILIKE $${i} OR COALESCE(l.created_by_name,'') ILIKE $${i} OR COALESCE(l.remarks,'') ILIKE $${i})`);
      }
      if (type) {
        params.push(type);
        where.push(`l.parcel_type = $${params.length}`);
      }
      if (dateFrom) {
        params.push(dateFrom);
        where.push(`l.created_date >= $${params.length}`);
      }
      if (dateTo) {
        params.push(dateTo);
        where.push(`l.created_date <= $${params.length}`);
      }
      const result = await db.query(
        `SELECT l.* FROM parcel_lots l
          ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
          ORDER BY l.created_date DESC, l.id DESC LIMIT 500`,
        params
      );
      const stats = await fetchStats(db);
      let lots = result.rows.map((lot) => ({
        ...lot,
        ...(stats[lot.id] || {}),
        lot_status: derivedStatus(lot, stats[lot.id]),
      }));
      if (status) lots = lots.filter((l) => l.lot_status === status);
      res.json({ lots });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Lot details ----------
  router.get('/:id', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid lot id' });
      const lotRes = await db.query('SELECT * FROM parcel_lots WHERE id = $1', [id]);
      const lot = lotRes.rows[0];
      if (!lot) return res.status(404).json({ error: 'Lot not found' });

      const stats = (await fetchStats(db, id))[id] || {};
      const itemsRes = await db.query(
        `SELECT li.id AS lot_item_id, li.added_at, li.added_by_name,
                p.id AS parcel_id, p.parcel_code, p.full_name, p.contact_no,
                p.town_city, p.area, p.pin_code, p.parcel_category, p.delivery_method,
                p.workflow_status, p.gift_status, p.awb_number, p.courier_partner,
                p.tracking_url, p.dispatch_date, p.delivery_date, p.is_archived,
                di.id AS dispatch_item_id, dr.id AS round_id,
                dr.round_number, dr.dispatch_date AS round_date,
                di.awb_number AS round_awb, di.tracking_url AS round_tracking
           FROM parcel_lot_items li
           JOIN parcels p ON p.id = li.parcel_id
           LEFT JOIN parcel_dispatch_items di ON di.parcel_id = p.id
           LEFT JOIN parcel_dispatch_rounds dr ON dr.id = di.round_id
          WHERE li.lot_id = $1
          ORDER BY li.id ASC`,
        [id]
      );
      const roundsRes = await db.query(
        `SELECT dr.*,
                COALESCE(
                  json_agg(json_build_object(
                    'parcel_id', di.parcel_id,
                    'parcel_code', p.parcel_code,
                    'full_name', p.full_name,
                    'awb_number', di.awb_number,
                    'tracking_url', di.tracking_url,
                    'workflow_status', p.workflow_status
                  )) FILTER (WHERE di.id IS NOT NULL), '[]'::json
                ) AS items
           FROM parcel_dispatch_rounds dr
           LEFT JOIN parcel_dispatch_items di ON di.round_id = dr.id
           LEFT JOIN parcels p ON p.id = di.parcel_id
          WHERE dr.lot_id = $1
          GROUP BY dr.id
          ORDER BY dr.round_number ASC`,
        [id]
      );
      res.json({
        lot: { ...lot, ...stats, lot_status: derivedStatus(lot, stats) },
        items: itemsRes.rows,
        rounds: roundsRes.rows,
      });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Create lot ----------
  router.post('/', async (req, res, next) => {
    const client = await db.connect();
    try {
      const body = req.body || {};
      const lotName = cleanText(body.lot_name, 200);
      const parcelType = LOT_TYPES.includes(body.parcel_type) ? body.parcel_type : null;
      const createdDate = isoDate(body.created_date) || new Date().toISOString().slice(0, 10);
      const courierPartner = cleanText(body.courier_partner, 200);
      const remarks = cleanText(body.remarks);
      if (!lotName) return res.status(400).json({ error: 'Lot Name is required' });
      if (!parcelType) return res.status(400).json({ error: 'Choose a valid Parcel Type' });
      if (parcelType === 'Courier' && !courierPartner) {
        return res.status(400).json({ error: 'Courier Partner is required for Courier lots' });
      }

      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('parcel_lots'))");
      const year = createdDate.slice(0, 4);
      const prefix = `LOT-${year}-`;
      const maxRes = await client.query(
        `SELECT lot_number FROM parcel_lots WHERE lot_number LIKE $1 ORDER BY lot_number DESC LIMIT 1`,
        [`${prefix}%`]
      );
      const last = Number(String(maxRes.rows[0]?.lot_number || '').slice(prefix.length)) || 0;
      const lotNumber = `${prefix}${String(last + 1).padStart(3, '0')}`;
      const ins = await client.query(
        `INSERT INTO parcel_lots
           (lot_number, lot_name, created_date, parcel_type, courier_partner, remarks,
            status, created_by, created_by_name)
         VALUES ($1,$2,$3,$4,$5,$6,'Draft',$7,$8)
         RETURNING *`,
        [lotNumber, lotName, createdDate, parcelType, courierPartner || null, remarks || null, req.user?.id || null, req.user?.name || req.user?.username || 'System']
      );
      await client.query('COMMIT');
      for (const item of itemsRes.rows) {
        await syncParcelCallingForStatus(db, {
          parcelId: item.parcel_id,
          deliveryMethod: item.delivery_method,
          workflowStatus: 'Dispatched',
          userId: req.user?.id || null,
        });
      }
      await logAudit(db, req.user, 'PARCEL_LOT_CREATE', 'parcel_lots', ins.rows[0].id, `Created lot ${lotNumber} — ${lotName} (${parcelType})`);
      res.status(201).json({ lot: { ...ins.rows[0], lot_status: 'Draft', total_parcels: 0, dispatched_count: 0, delivered_count: 0, returned_count: 0, pending_count: 0 } });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      next(err);
    } finally {
      client.release();
    }
  });

  // ---------- Edit lot / change manual status ----------
  router.patch('/:id', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      const existingRes = await db.query('SELECT * FROM parcel_lots WHERE id = $1', [id]);
      const lot = existingRes.rows[0];
      if (!lot) return res.status(404).json({ error: 'Lot not found' });
      const body = req.body || {};
      const lotName = body.lot_name !== undefined ? cleanText(body.lot_name, 200) : lot.lot_name;
      const parcelType = body.parcel_type !== undefined && LOT_TYPES.includes(body.parcel_type) ? body.parcel_type : lot.parcel_type;
      const createdDate = body.created_date !== undefined ? isoDate(body.created_date) || lot.created_date : lot.created_date;
      const courierPartner = body.courier_partner !== undefined ? cleanText(body.courier_partner, 200) : lot.courier_partner;
      const remarks = body.remarks !== undefined ? cleanText(body.remarks) : lot.remarks;
      let status = lot.status;
      if (body.status !== undefined && LOT_STATUSES.includes(body.status)) {
        // Automatic stages are derived from records; only these may be set directly.
        if (['Draft', 'Open', 'Completed', 'Cancelled'].includes(body.status)) status = body.status;
      }
      if (!lotName) return res.status(400).json({ error: 'Lot Name is required' });
      if (parcelType === 'Courier' && !courierPartner) {
        return res.status(400).json({ error: 'Courier Partner is required for Courier lots' });
      }
      const upd = await db.query(
        `UPDATE parcel_lots
            SET lot_name=$2, parcel_type=$3, created_date=$4, courier_partner=$5,
                remarks=$6, status=$7, updated_at=NOW()
          WHERE id=$1 RETURNING *`,
        [id, lotName, parcelType, createdDate, courierPartner || null, remarks || null, status]
      );
      await logAudit(db, req.user, 'PARCEL_LOT_UPDATE', 'parcel_lots', id, `Updated lot ${lot.lot_number}`);
      const stats = (await fetchStats(db, id))[id] || {};
      res.json({ lot: { ...upd.rows[0], ...stats, lot_status: derivedStatus(upd.rows[0], stats) } });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Add existing parcels to a lot ----------
  router.post('/:id/items', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      const lotRes = await db.query('SELECT * FROM parcel_lots WHERE id = $1', [id]);
      const lot = lotRes.rows[0];
      if (!lot) return res.status(404).json({ error: 'Lot not found' });
      if (['Cancelled', 'Completed'].includes(derivedStatus(lot, (await fetchStats(db, id))[id]))) {
        return res.status(400).json({ error: 'This lot is closed. Reopen it before adding parcels.' });
      }
      const rawIds = Array.isArray(req.body?.parcel_ids) ? req.body.parcel_ids : [req.body?.parcel_id];
      const ids = [...new Set(rawIds.map(toId).filter(Boolean))];
      if (!ids.length) return res.status(400).json({ error: 'Select at least one parcel' });

      const parcelsRes = await db.query(
        `SELECT id, parcel_code, full_name FROM parcels WHERE id = ANY($1::int[]) AND is_archived = FALSE`,
        [ids]
      );
      const found = new Map(parcelsRes.rows.map((p) => [p.id, p]));
      const dispatchedRes = await db.query(
        'SELECT parcel_id FROM parcel_dispatch_items WHERE parcel_id = ANY($1::int[])',
        [ids]
      );
      const dispatched = new Set(dispatchedRes.rows.map((r) => r.parcel_id));

      const added = [];
      const skipped = [];
      for (const parcelId of ids) {
        if (!found.has(parcelId) || dispatched.has(parcelId)) {
          skipped.push({ parcel_id: parcelId, reason: found.has(parcelId) ? 'Already dispatched' : 'Parcel not found or archived' });
          continue;
        }
        const ins = await db.query(
          `INSERT INTO parcel_lot_items (lot_id, parcel_id, added_by, added_by_name)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (lot_id, parcel_id) DO NOTHING
           RETURNING id`,
          [id, parcelId, req.user?.id || null, req.user?.name || req.user?.username || 'System']
        );
        if (ins.rows.length) added.push({ parcel_id: parcelId, ...found.get(parcelId) });
        else skipped.push({ parcel_id: parcelId, reason: 'Already in this lot' });
      }
      await logAudit(db, req.user, 'PARCEL_LOT_ADD_ITEMS', 'parcel_lots', id, `${lot.lot_number}: added ${added.length} parcel(s), skipped ${skipped.length}`);
      res.status(added.length ? 201 : 200).json({ selected: ids.length, added, skipped });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Remove a parcel from a lot (never deletes the parcel) ----------
  router.delete('/:id/items/:parcelId', async (req, res, next) => {
    try {
      const id = toId(req.params.id);
      const parcelId = toId(req.params.parcelId);
      if (!id || !parcelId) return res.status(400).json({ error: 'Invalid lot or parcel id' });
      const dispatched = await db.query(
        'SELECT 1 FROM parcel_dispatch_items WHERE parcel_id = $1 LIMIT 1',
        [parcelId]
      );
      if (dispatched.rows.length) {
        return res.status(400).json({ error: 'Dispatched parcels cannot be removed from a lot' });
      }
      const del = await db.query(
        'DELETE FROM parcel_lot_items WHERE lot_id = $1 AND parcel_id = $2',
        [id, parcelId]
      );
      await logAudit(db, req.user, 'PARCEL_LOT_REMOVE_ITEM', 'parcel_lots', id, `Removed parcel #${parcelId} from lot #${id}`);
      res.json({ removed: del.rowCount || 0 });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Dispatch a round ----------
  router.post('/:id/dispatch', async (req, res, next) => {
    const client = await db.connect();
    try {
      const id = toId(req.params.id);
      const lotRes = await client.query('SELECT * FROM parcel_lots WHERE id = $1', [id]);
      const lot = lotRes.rows[0];
      if (!lot) return res.status(404).json({ error: 'Lot not found' });
      if (['Cancelled', 'Completed'].includes(lot.status)) {
        return res.status(400).json({ error: 'This lot is closed for dispatch' });
      }
      const rawIds = Array.isArray(req.body?.parcel_ids) ? req.body.parcel_ids : [];
      const ids = [...new Set(rawIds.map(toId).filter(Boolean))];
      if (!ids.length) return res.status(400).json({ error: 'Select at least one parcel for dispatch' });
      const dispatchDate = isoDate(req.body?.dispatch_date) || new Date().toISOString().slice(0, 10);
      const courierPartner = cleanText(req.body?.courier_partner, 200) || lot.courier_partner || null;
      const remarks = cleanText(req.body?.remarks);
      const awbByParcel = req.body?.awb_by_parcel && typeof req.body.awb_by_parcel === 'object' ? req.body.awb_by_parcel : {};
      const trackingByParcel = req.body?.tracking_by_parcel && typeof req.body.tracking_by_parcel === 'object' ? req.body.tracking_by_parcel : {};

      await client.query('BEGIN');
      const itemsRes = await client.query(
        `SELECT li.id AS lot_item_id, li.parcel_id, p.parcel_code, p.full_name,
                p.workflow_status, p.delivery_method, p.awb_number, p.courier_partner, p.tracking_url
           FROM parcel_lot_items li
           JOIN parcels p ON p.id = li.parcel_id
          WHERE li.lot_id = $1 AND li.parcel_id = ANY($2::int[])`,
        [id, ids]
      );
      if (itemsRes.rows.length !== ids.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Some selected parcels are not in this lot' });
      }
      const alreadyRes = await client.query(
        'SELECT parcel_id FROM parcel_dispatch_items WHERE parcel_id = ANY($1::int[])',
        [ids]
      );
      if (alreadyRes.rows.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'One or more parcels were already dispatched' });
      }

      await client.query("SELECT pg_advisory_xact_lock(hashtext('parcel_dispatch_rounds'))");
      const maxRound = await client.query(
        'SELECT COALESCE(MAX(round_number), 0)::int AS n FROM parcel_dispatch_rounds WHERE lot_id = $1',
        [id]
      );
      const roundNumber = maxRound.rows[0].n + 1;
      const roundRes = await client.query(
        `INSERT INTO parcel_dispatch_rounds
           (lot_id, round_number, dispatch_date, parcel_count, courier_partner, dispatched_by, dispatched_by_name, remarks)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [id, roundNumber, dispatchDate, itemsRes.rows.length, courierPartner, req.user?.id || null, req.user?.name || req.user?.username || 'System', remarks || null]
      );
      const round = roundRes.rows[0];

      const dispatchItems = [];
      for (const item of itemsRes.rows) {
        const awb = cleanText(awbByParcel[item.parcel_id], 100) || item.awb_number || null;
        const tracking = cleanText(trackingByParcel[item.parcel_id], 500) || item.tracking_url || null;
        const di = await client.query(
          `INSERT INTO parcel_dispatch_items
             (round_id, lot_item_id, parcel_id, awb_number, tracking_url)
           VALUES ($1,$2,$3,$4,$5) RETURNING *`,
          [round.id, item.lot_item_id, item.parcel_id, awb, tracking]
        );
        await client.query(
          `UPDATE parcels
              SET workflow_status = 'Dispatched',
                  gift_status = 'in_transit',
                  awb_number = COALESCE($2, awb_number),
                  courier_partner = COALESCE($3, courier_partner),
                  tracking_url = COALESCE($4, tracking_url),
                  dispatch_date = $5,
                  updated_by = $6,
                  updated_by_name = $7,
                  updated_at = NOW()
            WHERE id = $1`,
          [item.parcel_id, awb, courierPartner, tracking, dispatchDate, req.user?.id || null, req.user?.name || req.user?.username || 'System']
        );
        await client.query(
          `INSERT INTO parcel_history
             (parcel_id, action, from_status, to_status, delivery_method, details, changed_by, changed_by_name)
           VALUES ($1,'LOT_DISPATCH',$2,'Dispatched',$3,$4,$5,$6)`,
          [item.parcel_id, item.workflow_status, null, `Lot ${lot.lot_number}, round ${roundNumber}`, req.user?.id || null, req.user?.name || req.user?.username || 'System']
        );
        dispatchItems.push({ ...di.rows[0], parcel_code: item.parcel_code, full_name: item.full_name });
      }
      await client.query('COMMIT');
      for (const item of itemsRes.rows) {
        await syncParcelCallingForStatus(db, {
          parcelId: item.parcel_id,
          deliveryMethod: item.delivery_method,
          workflowStatus: 'Dispatched',
          userId: req.user?.id || null,
        });
      }
      await logAudit(db, req.user, 'PARCEL_LOT_DISPATCH', 'parcel_dispatch_rounds', round.id, `${lot.lot_number} round ${roundNumber}: ${dispatchItems.length} parcel(s) dispatched`);
      res.status(201).json({ round: { ...round, items: dispatchItems } });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      if (err.code === '23505') {
        return res.status(409).json({ error: 'A parcel in this selection was already dispatched' });
      }
      next(err);
    } finally {
      client.release();
    }
  });

  return router;
}

module.exports = createParcelLotRoutes;
module.exports.LOT_TYPES = LOT_TYPES;
module.exports.LOT_STATUSES = LOT_STATUSES;
