import { extractArea } from './area';
import { extractPinCode } from './pinCode';

// Resolve the effective Area / Sub-Area / PIN for a parcel.
// Newer records have explicit columns; older records still keep the location
// inside one free-text address, so we derive a best-effort fallback.
export function getParcelLocation(parcel = {}) {
  const area = String(
    parcel.area ||
      parcel.devotee_area ||
      extractArea(parcel.full_address, parcel.town_city) ||
      parcel.town_city ||
      ''
  ).trim();

  const subArea = String(parcel.sub_area || parcel.devotee_sub_area || '').trim();

  const explicitPin = String(
    parcel.pin_code || parcel.devotee_pin_code || ''
  ).replace(/\D/g, '');
  const pin = explicitPin.length === 6 ? explicitPin : extractPinCode(parcel.full_address);

  return { area, subArea, pin };
}

// Build an Area → Sub-Area → PIN hierarchy from parcel rows and the
// area_pin_codes mapping. The mapping is many-to-many by design: one area can
// own several PIN codes and the same PIN may be shared by several areas.
export function buildLocationIndex(parcels = [], mapping = []) {
  const areas = new Map();

  const ensureArea = (area) => {
    if (!area) return null;
    if (!areas.has(area)) {
      areas.set(area, {
        area,
        subAreas: new Set(),
        pins: new Set(),
        subAreaPins: new Map(),
      });
    }
    return areas.get(area);
  };

  const add = (area, subArea, pin) => {
    const entry = ensureArea(area);
    if (!entry) return;
    const cleanSub = String(subArea || '').trim();
    const cleanPin = String(pin || '').replace(/\D/g, '');
    if (cleanSub) entry.subAreas.add(cleanSub);
    if (cleanPin.length === 6) {
      entry.pins.add(cleanPin);
      if (cleanSub) {
        if (!entry.subAreaPins.has(cleanSub)) entry.subAreaPins.set(cleanSub, new Set());
        entry.subAreaPins.get(cleanSub).add(cleanPin);
      }
    }
  };

  for (const row of mapping) {
    add(
      String(row.area || row.Area || '').trim(),
      row.sub_area || row.subArea || '',
      row.pin_code || row.pinCode || row.pin || ''
    );
  }

  for (const parcel of parcels) {
    const { area, subArea, pin } = getParcelLocation(parcel);
    add(area, subArea, pin);
  }

  return Array.from(areas.values())
    .map((entry) => ({
      area: entry.area,
      subAreas: Array.from(entry.subAreas).sort((a, b) => a.localeCompare(b)),
      pins: Array.from(entry.pins).sort(),
      subAreaPins: entry.subAreaPins,
    }))
    .sort((a, b) => a.area.localeCompare(b.area));
}

export function pinsForSelection(locationIndex, area, subArea) {
  const pins = new Set();
  for (const entry of locationIndex) {
    if (area && entry.area !== area) continue;
    if (subArea) {
      const subPins = entry.subAreaPins.get(subArea);
      if (subPins) subPins.forEach((pin) => pins.add(pin));
      continue;
    }
    entry.pins.forEach((pin) => pins.add(pin));
  }
  return Array.from(pins).sort();
}

export function subAreasForSelection(locationIndex, area) {
  const subAreas = new Set();
  for (const entry of locationIndex) {
    if (area && entry.area !== area) continue;
    entry.subAreas.forEach((sub) => subAreas.add(sub));
  }
  return Array.from(subAreas).sort((a, b) => a.localeCompare(b));
}
