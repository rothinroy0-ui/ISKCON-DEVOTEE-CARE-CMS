export const TEMPLE = {
  lat: 23.5784335,
  lng: 87.296964,
  label: 'ISKCON Durgapur (Start)',
};

export function haversineKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function getDevoteeDistanceKm(devotee) {
  if (
    devotee?.distance_km !== null &&
    devotee?.distance_km !== undefined &&
    Number.isFinite(Number(devotee.distance_km))
  ) {
    return Number(devotee.distance_km);
  }
  const lat = Number(devotee?.latitude);
  const lng = Number(devotee?.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0) {
    return Number(haversineKm(TEMPLE, { lat, lng }).toFixed(1));
  }
  return null;
}

export function buildGoogleMapsDirectionsUrl(devotee) {
  const origin = `${TEMPLE.lat},${TEMPLE.lng}`;
  const lat = Number(devotee?.latitude);
  const lng = Number(devotee?.longitude);
  const hasValidCoords =
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat !== 0 &&
    lng !== 0 &&
    !(Math.abs(lat - TEMPLE.lat) < 0.0008 && Math.abs(lng - TEMPLE.lng) < 0.0008);

  const textAddress = [
    devotee?.full_address || devotee?.address,
    devotee?.town_city || devotee?.city,
    'India',
  ]
    .filter(Boolean)
    .join(', ');

  const destination = hasValidCoords
    ? `${lat},${lng}`
    : textAddress
    ? encodeURIComponent(textAddress)
    : '';
  if (!destination) return null;
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=driving`;
}

export function buildGoogleMapsNavigationUrl(devotee) {
  const lat = Number(devotee?.latitude);
  const lng = Number(devotee?.longitude);
  const hasValidCoords =
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat !== 0 &&
    lng !== 0 &&
    !(Math.abs(lat - TEMPLE.lat) < 0.0008 && Math.abs(lng - TEMPLE.lng) < 0.0008);

  const textAddress = [
    devotee?.full_address || devotee?.address,
    devotee?.town_city || devotee?.city,
    'India',
  ]
    .filter(Boolean)
    .join(', ');

  const destination = hasValidCoords
    ? `${lat},${lng}`
    : textAddress
    ? encodeURIComponent(textAddress)
    : '';
  if (!destination) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`;
}

export function buildGoogleMapsRouteUrl(stops) {
  const valid = (stops || []).filter(
    (s) => Number.isFinite(Number(s?.lat)) && Number.isFinite(Number(s?.lng))
  );
  if (valid.length === 0) return null;
  const limited = valid.slice(0, 9);
  const origin = `${TEMPLE.lat},${TEMPLE.lng}`;
  const last = limited[limited.length - 1];
  const destination = `${last.lat},${last.lng}`;
  const waypoints = limited
    .slice(0, -1)
    .map((s) => `${s.lat},${s.lng}`)
    .join('|');
  let url = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=driving`;
  if (waypoints) url += `&waypoints=${encodeURIComponent(waypoints)}`;
  return url;
}
