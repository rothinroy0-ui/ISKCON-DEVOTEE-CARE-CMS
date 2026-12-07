/**
 * Real road-routing, geocoding, and TSP route optimization engine.
 *
 * Provider priority:
 * 1. Google Maps Platform (Geocoding + Distance Matrix + Directions APIs) when GOOGLE_MAPS_API_KEY is set.
 * 2. Open-source real road routing via OSRM (Table + Route APIs) and Nominatim/Photon geocoding (zero API key required).
 * 3. Resilient road-factor Haversine fallback when external routing providers are unreachable.
 */

const DEFAULT_ORIGIN = {
  lat: 23.5784335,
  lng: 87.296964,
  label: 'ISKCON Durgapur Temple',
};

const ROAD_DETOUR_FACTOR = 1.32;
const FALLBACK_SPEED_MPS = 28000 / 3600; // ~28 km/h urban driving average

function getGoogleMapsKey() {
  return String(
    process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_API_KEY_MAPS || ''
  ).trim();
}

function getOsrmBaseUrl() {
  return String(
    process.env.OSRM_BASE_URL || 'https://router.project-osrm.org'
  ).replace(/\/+$/, '');
}

function haversineMeters(a, b) {
  const R = 6371000;
  const dLat = ((Number(b.lat) - Number(a.lat)) * Math.PI) / 180;
  const dLng = ((Number(b.lng) - Number(a.lng)) * Math.PI) / 180;
  const lat1 = (Number(a.lat) * Math.PI) / 180;
  const lat2 = (Number(b.lat) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function estimateRoadSegment(a, b) {
  const straightM = haversineMeters(a, b);
  const distanceM = Math.round(straightM * ROAD_DETOUR_FACTOR);
  const durationS = Math.max(60, Math.round(distanceM / FALLBACK_SPEED_MPS));
  return { distanceM, durationS };
}

function hasValidCoords(pt) {
  const lat = Number(pt?.lat ?? pt?.latitude);
  const lng = Number(pt?.lng ?? pt?.longitude);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

function normalizePoint(pt) {
  return {
    lat: Number(pt.lat ?? pt.latitude),
    lng: Number(pt.lng ?? pt.longitude),
  };
}

/**
 * Decode a Google Maps encoded polyline string into [[lat, lng], ...].
 */
function decodePolyline(encoded) {
  if (!encoded || typeof encoded !== 'string') return [];
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const dLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

/**
 * Geocode a street address into { latitude, longitude, formattedAddress, provider }.
 */
async function geocodeAddress(address, city = '') {
  const cleanAddr = String(address || '').trim();
  const cleanCity = String(city || '').trim();
  if (!cleanAddr && !cleanCity) return null;

  const fullQuery = [cleanAddr, cleanCity].filter(Boolean).join(', ');
  const apiKey = getGoogleMapsKey();

  if (apiKey) {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
        fullQuery
      )}&key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (resp.ok) {
        const data = await resp.json();
        const hit = data?.results?.[0];
        if (data?.status === 'OK' && hit?.geometry?.location) {
          return {
            latitude: Number(hit.geometry.location.lat),
            longitude: Number(hit.geometry.location.lng),
            formattedAddress: hit.formatted_address || fullQuery,
            provider: 'google',
          };
        }
      }
    } catch {
      // Fall through to open geocoders
    }
  }

  // Try Nominatim first, then Photon
  const queryCandidates = [
    fullQuery,
    cleanCity && !fullQuery.toLowerCase().includes('india')
      ? `${fullQuery}, India`
      : null,
  ].filter(Boolean);

  for (const q of queryCandidates) {
    try {
      const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=2&q=${encodeURIComponent(q)}`;
      const resp = await fetch(nomUrl, {
        headers: { 'User-Agent': 'ISKCON-DevoteeCare-Delivery/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        const rows = await resp.json();
        const hit = Array.isArray(rows) ? rows[0] : null;
        if (hit && Number.isFinite(Number(hit.lat)) && Number.isFinite(Number(hit.lon))) {
          return {
            latitude: Number(hit.lat),
            longitude: Number(hit.lon),
            formattedAddress: hit.display_name || q,
            provider: 'nominatim',
          };
        }
      }
    } catch {
      // continue to Photon
    }

    try {
      const photonUrl = `https://photon.komoot.io/api/?limit=2&q=${encodeURIComponent(q)}`;
      const resp = await fetch(photonUrl, {
        headers: { 'User-Agent': 'ISKCON-DevoteeCare-Delivery/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (resp.ok) {
        const data = await resp.json();
        const feat = data?.features?.[0];
        const coords = feat?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length >= 2) {
          const p = feat.properties || {};
          const label = [p.name, p.street, p.city, p.state, p.country]
            .filter(Boolean)
            .join(', ');
          return {
            latitude: Number(coords[1]),
            longitude: Number(coords[0]),
            formattedAddress: label || q,
            provider: 'photon',
          };
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Reverse geocode coordinates into a readable address string.
 */
async function reverseGeocode(lat, lng) {
  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return null;
  const apiKey = getGoogleMapsKey();

  if (apiKey) {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(
        apiKey
      )}`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (resp.ok) {
        const data = await resp.json();
        const hit = data?.results?.[0];
        if (data?.status === 'OK' && hit?.formatted_address) {
          return { formattedAddress: hit.formatted_address, provider: 'google' };
        }
      }
    } catch {
      // fallback
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'ISKCON-DevoteeCare-Delivery/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data?.display_name) {
        return { formattedAddress: data.display_name, provider: 'nominatim' };
      }
    }
  } catch {
    // ignore
  }
  return {
    formattedAddress: `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`,
    provider: 'coords',
  };
}

/**
 * Build NxN road distance (meters) and duration (seconds) matrices.
 * Uses Google Distance Matrix API if key configured, else OSRM Table API,
 * else road-factor Haversine fallback.
 */
async function computeRoadMatrix(points, { requireRoadRouting = false } = {}) {
  const n = points.length;
  const distances = Array.from({ length: n }, () => Array(n).fill(0));
  const durations = Array.from({ length: n }, () => Array(n).fill(0));

  if (n <= 1) {
    return { ok: true, distances, durations, provider: 'none', routingError: null };
  }

  const providerErrors = [];
  const apiKey = getGoogleMapsKey();
  // Google Distance Matrix allows max 100 elements per request (e.g. 10x10)
  if (apiKey && n <= 10) {
    try {
      const coordsParam = points.map((p) => `${p.lat},${p.lng}`).join('|');
      const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${encodeURIComponent(
        coordsParam
      )}&destinations=${encodeURIComponent(
        coordsParam
      )}&mode=driving&key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.status === 'OK' && Array.isArray(data.rows) && data.rows.length === n) {
          let valid = true;
          for (let i = 0; i < n; i += 1) {
            const elems = data.rows[i]?.elements || [];
            if (elems.length !== n) {
              valid = false;
              break;
            }
            for (let j = 0; j < n; j += 1) {
              if (i === j) {
                distances[i][j] = 0;
                durations[i][j] = 0;
              } else if (elems[j]?.status === 'OK') {
                distances[i][j] = Number(elems[j].distance.value) || 0;
                durations[i][j] = Number(elems[j].duration.value) || 0;
              } else {
                const est = estimateRoadSegment(points[i], points[j]);
                distances[i][j] = est.distanceM;
                durations[i][j] = est.durationS;
              }
            }
          }
          if (valid) {
            return { ok: true, distances, durations, provider: 'google', routingError: null };
          }
          providerErrors.push('Google Distance Matrix returned incomplete rows');
        } else {
          providerErrors.push(
            `Google Distance Matrix error: ${data?.status || 'UNKNOWN'} ${data?.error_message || ''}`.trim()
          );
        }
      } else {
        providerErrors.push(`Google Distance Matrix HTTP ${resp.status}`);
      }
    } catch (err) {
      providerErrors.push(`Google Distance Matrix unreachable: ${err?.message || err}`);
    }
  }

  // OSRM Table API supports up to ~100 coordinates in a single call
  if (n <= 80) {
    try {
      const coordStr = points.map((p) => `${p.lng},${p.lat}`).join(';');
      const url = `${getOsrmBaseUrl()}/table/v1/driving/${coordStr}?annotations=distance,duration`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'ISKCON-DevoteeCare-Delivery/1.0' },
        signal: AbortSignal.timeout(12000),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (
          data?.code === 'Ok' &&
          Array.isArray(data.distances) &&
          Array.isArray(data.durations) &&
          data.distances.length === n
        ) {
          for (let i = 0; i < n; i += 1) {
            for (let j = 0; j < n; j += 1) {
              if (i === j) {
                distances[i][j] = 0;
                durations[i][j] = 0;
              } else {
                const d = data.distances[i]?.[j];
                const t = data.durations[i]?.[j];
                if (Number.isFinite(d) && Number.isFinite(t)) {
                  distances[i][j] = Math.round(d);
                  durations[i][j] = Math.round(t);
                } else {
                  const est = estimateRoadSegment(points[i], points[j]);
                  distances[i][j] = est.distanceM;
                  durations[i][j] = est.durationS;
                }
              }
            }
          }
          return { ok: true, distances, durations, provider: 'osrm', routingError: null };
        }
        providerErrors.push(`OSRM Table error: ${data?.code || 'Invalid response'}`);
      } else {
        providerErrors.push(`OSRM Table HTTP ${resp.status}`);
      }
    } catch (err) {
      providerErrors.push(`OSRM Table unreachable: ${err?.message || err}`);
    }
  } else {
    providerErrors.push(`Too many coordinates (${n}) for single road matrix call`);
  }

  const routingError =
    providerErrors.join(' | ') || 'Road routing service unavailable to calculate driving distances';

  if (requireRoadRouting) {
    return {
      ok: false,
      distances,
      durations,
      provider: 'error',
      routingError,
    };
  }

  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const est = estimateRoadSegment(points[i], points[j]);
      distances[i][j] = est.distanceM;
      durations[i][j] = est.durationS;
    }
  }
  return {
    ok: true,
    distances,
    durations,
    provider: 'fallback-estimate',
    routingError,
  };
}

/**
 * Exact Held-Karp open-path TSP solver for up to 12 stops.
 * Index 0 is the fixed origin; stops correspond to matrix indices 1..N.
 * Minimizes total road distance (with small duration tie-breaker).
 */
function solveHeldKarpOpenPath(distances, durations, count) {
  const totalStates = 1 << count;
  const INF = Number.MAX_SAFE_INTEGER / 4;
  // dp[mask * count + last] = minimum cost to visit `mask` (0-indexed stops) ending at `last`
  const dp = new Float64Array(totalStates * count);
  const parent = new Int16Array(totalStates * count);
  dp.fill(INF);
  parent.fill(-1);

  const cost = (fromIdx, toIdx) =>
    distances[fromIdx][toIdx] + durations[fromIdx][toIdx] * 0.05;

  for (let j = 0; j < count; j += 1) {
    const mask = 1 << j;
    dp[mask * count + j] = cost(0, j + 1);
  }

  for (let mask = 1; mask < totalStates; mask += 1) {
    for (let last = 0; last < count; last += 1) {
      if (!(mask & (1 << last))) continue;
      const curCost = dp[mask * count + last];
      if (curCost >= INF) continue;

      for (let next = 0; next < count; next += 1) {
        if (mask & (1 << next)) continue;
        const nextMask = mask | (1 << next);
        const cand = curCost + cost(last + 1, next + 1);
        const pos = nextMask * count + next;
        if (cand < dp[pos]) {
          dp[pos] = cand;
          parent[pos] = last;
        }
      }
    }
  }

  const fullMask = totalStates - 1;
  let bestLast = 0;
  let bestCost = INF;
  for (let j = 0; j < count; j += 1) {
    const c = dp[fullMask * count + j];
    if (c < bestCost) {
      bestCost = c;
      bestLast = j;
    }
  }

  const order = [];
  let mask = fullMask;
  let curr = bestLast;
  while (curr !== -1) {
    order.push(curr);
    const prev = parent[mask * count + curr];
    mask ^= 1 << curr;
    curr = prev;
  }
  order.reverse();
  return order;
}

/**
 * Nearest-neighbor + 2-Opt open-path TSP heuristic for >12 stops.
 */
function solveNearestNeighbor2Opt(distances, count) {
  const unvisited = new Set(Array.from({ length: count }, (_, i) => i));
  const route = [];
  let currentMatrixIdx = 0;

  while (unvisited.size > 0) {
    let bestStop = -1;
    let bestDist = Infinity;
    for (const s of unvisited) {
      const d = distances[currentMatrixIdx][s + 1];
      if (d < bestDist) {
        bestDist = d;
        bestStop = s;
      }
    }
    route.push(bestStop);
    unvisited.delete(bestStop);
    currentMatrixIdx = bestStop + 1;
  }

  // 2-Opt open path refinement (index 0 in matrix is fixed origin before route[0])
  const routeDistance = (arr) => {
    let sum = distances[0][arr[0] + 1];
    for (let i = 0; i < arr.length - 1; i += 1) {
      sum += distances[arr[i] + 1][arr[i + 1] + 1];
    }
    return sum;
  };

  let improved = true;
  let bestDist = routeDistance(route);
  let iterations = 0;
  while (improved && iterations < 50) {
    improved = false;
    iterations += 1;
    for (let i = 0; i < route.length - 1; i += 1) {
      for (let j = i + 1; j < route.length; j += 1) {
        const candidate = [
          ...route.slice(0, i),
          ...route.slice(i, j + 1).reverse(),
          ...route.slice(j + 1),
        ];
        const candDist = routeDistance(candidate);
        if (candDist + 5 < bestDist) {
          route.splice(0, route.length, ...candidate);
          bestDist = candDist;
          improved = true;
        }
      }
    }
  }

  return route;
}

/**
 * Fetch real road geometry and exact leg metrics along a fixed ordered sequence
 * starting at `origin` -> `orderedStops[0]` -> ... -> `orderedStops[k-1]`.
 */
async function fetchOrderedRouteGeometry(origin, orderedStops, { requireRoadRouting = false } = {}) {
  const validStops = orderedStops.filter(hasValidCoords);
  if (validStops.length === 0) {
    return {
      ok: true,
      geometry: [],
      legs: [],
      totalDistanceM: 0,
      totalDurationS: 0,
      provider: 'none',
      routingError: null,
    };
  }

  const providerErrors = [];
  const normOrigin = hasValidCoords(origin) ? normalizePoint(origin) : DEFAULT_ORIGIN;
  const pts = [normOrigin, ...validStops.map(normalizePoint)];
  const apiKey = getGoogleMapsKey();

  if (apiKey && validStops.length <= 25) {
    try {
      const originStr = `${normOrigin.lat},${normOrigin.lng}`;
      const last = pts[pts.length - 1];
      const destStr = `${last.lat},${last.lng}`;
      const waypoints = pts
        .slice(1, -1)
        .map((p) => `${p.lat},${p.lng}`)
        .join('|');
      let url = `https://maps.googleapis.com/maps/api/directions/json?origin=${encodeURIComponent(
        originStr
      )}&destination=${encodeURIComponent(destStr)}&mode=driving&key=${encodeURIComponent(
        apiKey
      )}`;
      if (waypoints) url += `&waypoints=${encodeURIComponent(waypoints)}`;

      const resp = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (resp.ok) {
        const data = await resp.json();
        const route = data?.routes?.[0];
        if (data?.status === 'OK' && route) {
          const geometry = decodePolyline(route.overview_polyline?.points || '');
          const legs = (route.legs || []).map((leg) => ({
            distanceM: Number(leg.distance?.value) || 0,
            durationS: Number(leg.duration?.value) || 0,
          }));
          const totalDistanceM = legs.reduce((s, l) => s + l.distanceM, 0);
          const totalDurationS = legs.reduce((s, l) => s + l.durationS, 0);
          return {
            ok: true,
            geometry: geometry.length > 1 ? geometry : pts.map((p) => [p.lat, p.lng]),
            legs,
            totalDistanceM,
            totalDurationS,
            provider: 'google',
            routingError: null,
          };
        }
        providerErrors.push(
          `Google Directions error: ${data?.status || 'UNKNOWN'} ${data?.error_message || ''}`.trim()
        );
      } else {
        providerErrors.push(`Google Directions HTTP ${resp.status}`);
      }
    } catch (err) {
      providerErrors.push(`Google Directions unreachable: ${err?.message || err}`);
    }
  }

  // OSRM Route API
  if (pts.length <= 80) {
    try {
      const coordStr = pts.map((p) => `${p.lng},${p.lat}`).join(';');
      const url = `${getOsrmBaseUrl()}/route/v1/driving/${coordStr}?overview=full&geometries=geojson&steps=false`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'ISKCON-DevoteeCare-Delivery/1.0' },
        signal: AbortSignal.timeout(12000),
      });
      if (resp.ok) {
        const data = await resp.json();
        const route = data?.routes?.[0];
        if (data?.code === 'Ok' && route) {
          const coords = Array.isArray(route.geometry?.coordinates)
            ? route.geometry.coordinates.map(([lng, lat]) => [lat, lng])
            : pts.map((p) => [p.lat, p.lng]);
          const legs = (route.legs || []).map((leg) => ({
            distanceM: Math.round(Number(leg.distance) || 0),
            durationS: Math.round(Number(leg.duration) || 0),
          }));
          return {
            ok: true,
            geometry: coords,
            legs,
            totalDistanceM: Math.round(Number(route.distance) || 0),
            totalDurationS: Math.round(Number(route.duration) || 0),
            provider: 'osrm',
            routingError: null,
          };
        }
        providerErrors.push(`OSRM Route error: ${data?.code || 'Invalid response'}`);
      } else {
        providerErrors.push(`OSRM Route HTTP ${resp.status}`);
      }
    } catch (err) {
      providerErrors.push(`OSRM Route unreachable: ${err?.message || err}`);
    }
  } else {
    providerErrors.push(`Too many coordinates (${pts.length}) for single road route call`);
  }

  const routingError =
    providerErrors.join(' | ') || 'Road routing service unavailable to compute road route';

  if (requireRoadRouting) {
    return {
      ok: false,
      geometry: [],
      legs: [],
      totalDistanceM: 0,
      totalDurationS: 0,
      provider: 'error',
      routingError,
    };
  }

  // Fallback straight-segment polyline with road-factor distances
  const legs = [];
  let totalDistanceM = 0;
  let totalDurationS = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const est = estimateRoadSegment(pts[i], pts[i + 1]);
    legs.push(est);
    totalDistanceM += est.distanceM;
    totalDurationS += est.durationS;
  }
  return {
    ok: true,
    geometry: pts.map((p) => [p.lat, p.lng]),
    legs,
    totalDistanceM,
    totalDurationS,
    provider: 'fallback-estimate',
    routingError,
  };
}

/**
 * Compute cumulative distance, duration, and estimated arrival timestamps along an ordered sequence.
 */
function computeArrivalEstimates(
  orderedStops,
  { startDateStr = null, scheduledTimeStr = null, baseTimestamp = null } = {}
) {
  let baseMs = Number.isFinite(baseTimestamp) ? baseTimestamp : null;
  if (!baseMs) {
    const datePart =
      typeof startDateStr === 'string' && /^\d{4}-\d{2}-\d{2}/.test(startDateStr)
        ? startDateStr.slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    const timePart =
      typeof scheduledTimeStr === 'string' && /^\d{2}:\d{2}/.test(scheduledTimeStr)
        ? scheduledTimeStr.slice(0, 5)
        : '09:00';
    const parsed = new Date(`${datePart}T${timePart}:00`);
    baseMs = Number.isNaN(parsed.getTime()) ? Date.now() : parsed.getTime();
  }

  let cumulativeDistanceM = 0;
  let cumulativeDurationS = 0;

  return orderedStops.map((stop) => {
    const legDist = Number(stop.distance_from_prev_m) || 0;
    const legDur = Number(stop.duration_from_prev_s) || 0;
    cumulativeDistanceM += legDist;
    cumulativeDurationS += legDur;
    const etaIso = hasValidCoords(stop)
      ? new Date(baseMs + cumulativeDurationS * 1000).toISOString()
      : null;

    return {
      ...stop,
      cumulative_distance_m: cumulativeDistanceM,
      cumulative_duration_s: cumulativeDurationS,
      estimated_arrival_at: etaIso,
    };
  });
}

/**
 * Optimize delivery order for `stops` starting from `origin` using real road
 * distances and TSP optimization, or evaluate a fixed manual order.
 */
async function computeOptimalOrEvaluatedRoute(
  origin,
  stops,
  { preserveOrder = false, pinnedFirstId = null, requireRoadRouting = false } = {}
) {
  const normOrigin = hasValidCoords(origin) ? normalizePoint(origin) : DEFAULT_ORIGIN;
  const withCoords = stops.filter(hasValidCoords);
  const withoutCoords = stops.filter((s) => !hasValidCoords(s));
  const warnings = [];

  if (withoutCoords.length > 0) {
    warnings.push(
      `${withoutCoords.length} stop(s) do not have valid coordinates and cannot be routed.`
    );
  }

  if (withCoords.length === 0) {
    return {
      ok: true,
      orderedStops: withoutCoords,
      legs: [],
      geometry: [],
      totalDistanceM: 0,
      totalDurationS: 0,
      provider: 'none',
      algorithm: preserveOrder ? 'manual' : 'none',
      routingError: null,
      warnings,
    };
  }

  let orderedWithCoords = [...withCoords];
  let algorithm = preserveOrder ? 'manual' : 'held-karp';
  let matrixProvider = 'osrm';
  let matrixError = null;

  if (!preserveOrder) {
    let effectiveOrigin = normOrigin;
    let remaining = [...withCoords];
    let pinnedStop = null;

    if (pinnedFirstId !== null && pinnedFirstId !== undefined) {
      const idx = remaining.findIndex((s) => Number(s.id) === Number(pinnedFirstId));
      if (idx !== -1) {
        pinnedStop = remaining[idx];
        remaining.splice(idx, 1);
        effectiveOrigin = normalizePoint(pinnedStop);
      }
    }

    if (remaining.length === 1) {
      orderedWithCoords = pinnedStop ? [pinnedStop, remaining[0]] : remaining;
      algorithm = 'direct';
    } else if (remaining.length > 1) {
      const points = [effectiveOrigin, ...remaining.map(normalizePoint)];
      const matrix = await computeRoadMatrix(points, { requireRoadRouting });
      if (!matrix.ok) {
        return {
          ok: false,
          orderedStops: [],
          legs: [],
          geometry: [],
          totalDistanceM: 0,
          totalDurationS: 0,
          provider: matrix.provider || 'error',
          algorithm,
          routingError: matrix.routingError || 'Road distance matrix calculation failed',
          warnings,
        };
      }
      matrixProvider = matrix.provider;
      matrixError = matrix.routingError;

      const orderIndices =
        remaining.length <= 12
          ? solveHeldKarpOpenPath(matrix.distances, matrix.durations, remaining.length)
          : solveNearestNeighbor2Opt(matrix.distances, remaining.length);

      algorithm = remaining.length <= 12 ? 'held-karp' : 'nearest-neighbor-2opt';
      const sortedRest = orderIndices.map((i) => remaining[i]);
      orderedWithCoords = pinnedStop ? [pinnedStop, ...sortedRest] : sortedRest;
    } else if (pinnedStop) {
      orderedWithCoords = [pinnedStop];
    }
  }

  const routeInfo = await fetchOrderedRouteGeometry(normOrigin, orderedWithCoords, {
    requireRoadRouting,
  });

  if (!routeInfo.ok) {
    return {
      ok: false,
      orderedStops: [],
      legs: [],
      geometry: [],
      totalDistanceM: 0,
      totalDurationS: 0,
      provider: routeInfo.provider || 'error',
      algorithm,
      routingError: routeInfo.routingError || 'Road directions calculation failed',
      warnings,
    };
  }

  const enrichedWithCoords = orderedWithCoords.map((stop, idx) => ({
    ...stop,
    distance_from_prev_m: routeInfo.legs[idx]?.distanceM ?? 0,
    duration_from_prev_s: routeInfo.legs[idx]?.durationS ?? 0,
  }));

  const enrichedWithoutCoords = withoutCoords.map((stop) => ({
    ...stop,
    distance_from_prev_m: 0,
    duration_from_prev_s: 0,
  }));

  const finalProvider = routeInfo.provider !== 'none' ? routeInfo.provider : matrixProvider;
  if (finalProvider === 'fallback-estimate') {
    warnings.push('Estimated road distances used because live road routing was unavailable.');
  }

  return {
    ok: true,
    orderedStops: [...enrichedWithCoords, ...enrichedWithoutCoords],
    legs: routeInfo.legs,
    geometry: routeInfo.geometry,
    totalDistanceM: routeInfo.totalDistanceM,
    totalDurationS: routeInfo.totalDurationS,
    provider: finalProvider,
    algorithm,
    routingError: routeInfo.routingError || matrixError || null,
    warnings,
  };
}

module.exports = {
  DEFAULT_ORIGIN,
  getGoogleMapsKey,
  hasValidCoords,
  haversineMeters,
  decodePolyline,
  geocodeAddress,
  reverseGeocode,
  computeRoadMatrix,
  fetchOrderedRouteGeometry,
  computeArrivalEstimates,
  computeOptimalOrEvaluatedRoute,
};
