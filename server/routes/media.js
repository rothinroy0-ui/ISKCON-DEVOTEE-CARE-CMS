const express = require('express');
const { DRIVE_ID } = require('../utils/photo');

const SIZES = new Set(['w200', 'w1000']);
const MAX_BYTES = 2 * 1024 * 1024;
const MEMORY_TTL_MS = 6 * 60 * 60 * 1000;
const MEMORY_LIMIT = 400;
const CACHE_CONTROL = 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400';

/**
 * Same-origin, CDN-cached avatar proxy for Google Drive photos.
 *
 * The public Drive thumbnail URL answers with a 302 to lh3.googleusercontent.com,
 * so every avatar costs two cross-origin round trips and arrivals under slow
 * mobile networks push Largest Contentful Paint above 5 s. Serving the image
 * from our own origin removes that redirect chain (and the third-party cookie),
 * and the response is safe for the Vercel edge cache.
 *
 * The endpoint is intentionally unauthenticated because <img> cannot send the
 * bearer token. It only accepts a validated Drive file id, only returns image
 * bytes, and exposes exactly the same picture the public Drive link already does.
 */
function createMediaRoutes() {
  const router = express.Router();
  const memory = new Map();

  function remember(id, entry) {
    memory.set(id, entry);
    while (memory.size > MEMORY_LIMIT) {
      const oldest = memory.keys().next().value;
      memory.delete(oldest);
    }
  }

  router.get('/avatar/:id', async (req, res) => {
    const id = String(req.params.id || '');
    if (!DRIVE_ID.test(id)) {
      return res.status(400).json({ error: 'Invalid avatar id' });
    }
    const size = SIZES.has(String(req.query.sz || '')) ? String(req.query.sz) : 'w200';
    const key = `${id}:${size}`;

    const cached = memory.get(key);
    if (cached && Date.now() - cached.at < MEMORY_TTL_MS) {
      res.set('Content-Type', cached.type);
      res.set('Cache-Control', CACHE_CONTROL);
      return res.send(cached.body);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const upstream = await fetch(
        `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=${size}`,
        {
          signal: controller.signal,
          redirect: 'follow',
          headers: { 'User-Agent': 'DevoteeCareCMS/1.0 (+avatar-proxy)' },
        }
      );
      if (!upstream.ok) {
        return res.status(502).json({ error: 'Avatar unavailable' });
      }
      const type = String(upstream.headers.get('content-type') || '');
      if (!/^image\//i.test(type)) {
        return res.status(502).json({ error: 'Avatar unavailable' });
      }
      const body = Buffer.from(await upstream.arrayBuffer());
      if (!body.length || body.length > MAX_BYTES) {
        return res.status(502).json({ error: 'Avatar unavailable' });
      }
      remember(key, { body, type, at: Date.now() });
      res.set('Content-Type', type);
      res.set('Cache-Control', CACHE_CONTROL);
      return res.send(body);
    } catch {
      return res.status(502).json({ error: 'Avatar unavailable' });
    } finally {
      clearTimeout(timer);
    }
  });

  return router;
}

module.exports = createMediaRoutes;
