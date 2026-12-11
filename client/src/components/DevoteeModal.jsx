import React, { useEffect, useRef, useState } from 'react';
import { X, Camera, Trash2, MapPin, Navigation, Loader2 } from 'lucide-react';
import { apiRequest } from '../api';
import VerifiedBadge from './VerifiedBadge';
import { useImagePreview } from './ImagePreviewModal';
import {
  TEMPLE,
  haversineKm,
  getDevoteeDistanceKm,
  buildGoogleMapsDirectionsUrl,
} from '../utils/geo';

const SPIRITUAL_MASTERS = [
  'H.H. Jayapataka Swami Guru Maharaj',
  'H.H. Bhakti Charu Swami Guru Maharaj',
  'H.H. Subhag Swami Guru Maharaj',
];

const EMPTY_FORM = {
  devotee_id: '',
  full_name: '',
  fathers_name: '',
  spouses_name: '',
  dob: '',
  gender: 'Male',
  marital_status: 'Not Specified',
  spouse_photo: '',
  contact_no: '',
  whatsapp_no: '',
  blood_group: '',
  town_city: '',
  full_address: '',
  area: '',
  sub_area: '',
  pin_code: '',
  teacher_name: '',
  spiritual_master: '',
  initiated_name: '',
  first_initiation_date: '',
  second_initiation_date: '',
  anniversary_date: '',
  photo_url: '',
  is_verified: false,
  status: 'active',
};

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];

function resizePhotoToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 420;
        const maxH = 520;
        let { width, height } = img;
        const ratio = Math.min(maxW / width, maxH / height, 1);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export default function DevoteeModal({
  isOpen,
  onClose,
  onSave,
  devotee,
  t,
  readOnly = false,
  addressOnly = false,
}) {
  const profileLocked = readOnly || addressOnly;
  const { openImage } = useImagePreview();
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [geoInfo, setGeoInfo] = useState(null);
  const [checkingDist, setCheckingDist] = useState(false);
  const [mentors, setMentors] = useState([]);
  const fileRef = useRef(null);
  const spouseFileRef = useRef(null);

  useEffect(() => {
    if (devotee) {
      setForm({
        devotee_id: devotee.devotee_id || '',
        full_name: devotee.full_name || '',
        fathers_name: devotee.fathers_name || '',
        spouses_name: devotee.spouses_name || '',
        dob: devotee.dob_iso || devotee.dob || '',
        gender: devotee.gender || 'Male',
        marital_status: devotee.marital_status || 'Not Specified',
        spouse_photo: devotee.spouse_photo || '',
        contact_no: devotee.contact_no || devotee.phone || '',
        whatsapp_no: devotee.whatsapp_no || '',
        blood_group: devotee.blood_group || '',
        town_city: devotee.town_city || devotee.city || '',
        full_address: devotee.full_address || devotee.address || '',
        area: devotee.area || '',
        sub_area: devotee.sub_area || '',
        pin_code: devotee.pin_code || '',
        teacher_name: devotee.teacher_name || '',
        spiritual_master: devotee.spiritual_master || '',
        initiated_name: devotee.initiated_name || devotee.spiritual_name || '',
        first_initiation_date: devotee.first_initiation_iso || devotee.first_initiation_date || '',
        second_initiation_date: devotee.second_initiation_date || '',
        anniversary_date: devotee.anniversary_iso || devotee.anniversary_date || '',
        photo_url: devotee.photo_url || devotee.upload_your_passport_size_photo || '',
        is_verified: addressOnly ? true : Boolean(devotee.is_verified),
        status: devotee.status || 'active',
      });
    } else {
      setForm(EMPTY_FORM);
    }
    setGeoInfo(null);
    setError('');
  }, [devotee, isOpen, addressOnly]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    apiRequest('/api/devotees/mentors', { cache: true })
      .then((res) => {
        if (cancelled) return;
        setMentors(
          (res?.mentors || [])
            .map((m) => m.name || m.mentor_name)
            .filter(Boolean)
        );
      })
      .catch(() => {
        if (!cancelled) setMentors([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const resolvedDevotee = geoInfo
    ? { ...devotee, latitude: geoInfo.latitude, longitude: geoInfo.longitude, distance_km: geoInfo.distance_km }
    : devotee;
  const distanceKm = devotee ? getDevoteeDistanceKm(resolvedDevotee) : null;
  const directionsUrl = devotee ? buildGoogleMapsDirectionsUrl(resolvedDevotee) : null;

  const handleCheckDistance = async () => {
    if (!devotee?.id) return;
    setCheckingDist(true);
    try {
      const res = await apiRequest('/api/devotees/visit-planner/locations', {
        method: 'POST',
        body: JSON.stringify({ ids: [devotee.id] }),
      });
      const loc = (res?.locations || []).find((l) => l.devotee_id === devotee.id);
      if (loc && Number.isFinite(Number(loc.latitude)) && Number.isFinite(Number(loc.longitude))) {
        const lat = Number(loc.latitude);
        const lng = Number(loc.longitude);
        setGeoInfo({
          latitude: lat,
          longitude: lng,
          distance_km: Number(haversineKm(TEMPLE, { lat, lng }).toFixed(1)),
        });
      } else {
        setError('Could not locate this address on the map. Please verify Town/City or Full Address.');
      }
    } catch (err) {
      setError(err.message || 'Failed to calculate distance');
    } finally {
      setCheckingDist(false);
    }
  };

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizePhotoToDataUrl(file);
      setForm((prev) => ({ ...prev, photo_url: dataUrl }));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSpousePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizePhotoToDataUrl(file);
      setForm((prev) => ({ ...prev, spouse_photo: dataUrl }));
    } catch (err) {
      setError(err.message);
    }
  };

  const saveAndVerifyAddress = async () => {
    if (readOnly || saving) return;
    setSaving(true);
    setError('');
    try {
      const nextForm = { ...form, is_verified: true };
      setForm(nextForm);
      await onSave(nextForm, devotee?.id);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (readOnly) return;
    setSaving(true);
    setError('');
    try {
      await onSave(form, devotee?.id);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-6 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900">
              {readOnly
                ? 'Devotee Profile (Read-Only)'
                : addressOnly
                ? 'Update & Verify Address'
                : devotee
                ? t.editDevotee
                : t.registerDevotee}
            </h2>
            {readOnly && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-slate-600 ring-1 ring-slate-200">
                Read-Only
              </span>
            )}
            {addressOnly && !readOnly && (
              <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-sky-800 ring-1 ring-sky-200">
                Address Edit Only
              </span>
            )}
            <VerifiedBadge
              verified={form.is_verified}
              verifiedBy={form.is_verified ? devotee?.verified_by_name : null}
              verifiedAt={form.is_verified ? devotee?.verified_at : null}
              showUnverified={Boolean(devotee)}
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {readOnly && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
              View-only access. Only an Admin can edit or update devotee profile information.
            </div>
          )}
          {addressOnly && !readOnly && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-medium text-sky-900">
              All existing profile details from the database are prefilled and locked. Only the Address section (Full Address, PIN Code, City / Area) is editable and marked Verified on save.
            </div>
          )}
          {error && (
            <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700 ring-1 ring-rose-200">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200/70">
            {form.photo_url ? (
              <div className="relative">
                <img
                  src={form.photo_url}
                  alt="Photo"
                  onClick={() =>
                    openImage(form.photo_url, form.full_name, form.devotee_id)
                  }
                  title="Click to enlarge photo"
                  className="h-20 w-16 cursor-zoom-in rounded-lg object-cover ring-1 ring-slate-300 transition hover:ring-2 hover:ring-indigo-400"
                />
                {!profileLocked && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, photo_url: '' })}
                    className="absolute -top-1.5 -right-1.5 rounded-full bg-rose-600 p-1 text-white"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ) : !profileLocked ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex h-20 w-16 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-slate-400 hover:border-indigo-400 hover:text-indigo-600"
              >
                <Camera className="h-5 w-5" />
                <span className="mt-1 text-[10px]">Photo</span>
              </button>
            ) : (
              <div className="flex h-20 w-16 items-center justify-center rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-400">
                No Photo
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              disabled={profileLocked}
              onChange={handlePhotoChange}
              className="hidden"
            />
            <div className="flex-1">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Devotee ID
              </label>
              <input
                type="text"
                readOnly={profileLocked}
                disabled={profileLocked}
                placeholder="e.g. ISK-DGP-0011"
                value={form.devotee_id}
                onChange={(e) => setForm({ ...form, devotee_id: e.target.value.toUpperCase() })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm font-semibold focus:border-indigo-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>
          </div>

          <fieldset disabled={profileLocked} className="space-y-4 disabled:opacity-90">

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Full Name {!profileLocked && '*'}
              </label>
              <input
                required={!profileLocked}
                type="text"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Spouse&apos;s Name
              </label>
              <input
                type="text"
                value={form.spouses_name}
                onChange={(e) => setForm({ ...form, spouses_name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Date of Birth {!profileLocked && '*'}
              </label>
              <input
                required={!profileLocked}
                type={profileLocked ? 'text' : 'date'}
                value={profileLocked ? form.dob || devotee?.dob || '—' : form.dob}
                onChange={(e) => setForm({ ...form, dob: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Gender
                </label>
                <select
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Blood Group
                </label>
                <select
                  value={form.blood_group}
                  onChange={(e) => setForm({ ...form, blood_group: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">Select</option>
                  {BLOOD_GROUPS.map((bg) => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Marital Status
                </label>
                <select
                  value={form.marital_status}
                  onChange={(e) =>
                    setForm({ ...form, marital_status: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                >
                  <option value="Married">Married</option>
                  <option value="Unmarried">Unmarried</option>
                  <option value="Widow">Widow</option>
                  <option value="Not Specified">Not Specified</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Contact No {!profileLocked && '*'}
              </label>
              <input
                required={!profileLocked}
                type="text"
                value={form.contact_no}
                onChange={(e) => setForm({ ...form, contact_no: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                WhatsApp No
              </label>
              <input
                type="text"
                value={form.whatsapp_no}
                onChange={(e) => setForm({ ...form, whatsapp_no: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="active">{t.active}</option>
                <option value="inactive">{t.inactive}</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Teacher Name
              </label>
              <input
                type="text"
                list="mentor-suggestions"
                value={form.teacher_name}
                onChange={(e) => setForm({ ...form, teacher_name: e.target.value })}
                placeholder="Type to search mentors..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
              <datalist id="mentor-suggestions">
                {mentors.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <p className="mt-1 text-[10px] text-slate-400">
                Choose from the mentor list or type a custom name.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Spiritual Master
              </label>
              <select
                value={form.spiritual_master}
                onChange={(e) => setForm({ ...form, spiritual_master: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="">-- Select Spiritual Master --</option>
                {SPIRITUAL_MASTERS.map((sm) => (
                  <option key={sm} value={sm}>
                    {sm}
                  </option>
                ))}
                {form.spiritual_master &&
                  !SPIRITUAL_MASTERS.includes(form.spiritual_master) && (
                    <option value={form.spiritual_master}>
                      {form.spiritual_master}
                    </option>
                  )}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Initiated Name
              </label>
              <input
                type="text"
                value={form.initiated_name}
                onChange={(e) => setForm({ ...form, initiated_name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                First Initiation Date
              </label>
              <input
                type={profileLocked ? 'text' : 'date'}
                value={
                  profileLocked
                    ? form.first_initiation_date || devotee?.first_initiation_date || '—'
                    : form.first_initiation_date
                }
                onChange={(e) => setForm({ ...form, first_initiation_date: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Anniversary Date
              </label>
              <input
                type={profileLocked ? 'text' : 'date'}
                value={
                  profileLocked
                    ? form.anniversary_date || devotee?.anniversary_date || '—'
                    : form.anniversary_date
                }
                onChange={(e) => setForm({ ...form, anniversary_date: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>
          </div>
          </fieldset>

          {/* Address & Verification Section (editable in both full-edit and addressOnly modes) */}
          <fieldset
            disabled={readOnly}
            className={`space-y-4 ${
              addressOnly && !readOnly
                ? 'rounded-2xl border-2 border-sky-300 bg-sky-50/50 p-4'
                : ''
            }`}
          >
            {addressOnly && !readOnly && (
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-sky-900">
                  Address &amp; Verification (Editable)
                </span>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                  Verified Address Update
                </span>
              </div>
            )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Town / City
              </label>
              <input
                type="text"
                value={form.town_city}
                onChange={(e) => setForm({ ...form, town_city: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Area / Locality
              </label>
              <input
                type="text"
                value={form.area}
                onChange={(e) => setForm({ ...form, area: e.target.value })}
                placeholder="e.g. Bidhannagar"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Sub-Area
              </label>
              <input
                type="text"
                value={form.sub_area}
                onChange={(e) => setForm({ ...form, sub_area: e.target.value })}
                placeholder="e.g. Sector 2"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                PIN Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={form.pin_code}
                onChange={(e) =>
                  setForm({
                    ...form,
                    pin_code: e.target.value.replace(/\D/g, '').slice(0, 6),
                  })
                }
                placeholder="713212"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Full Address
              </label>
              <input
                type="text"
                value={form.full_address}
                onChange={(e) => setForm({ ...form, full_address: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {devotee && (
              <div className="flex flex-col justify-end gap-2">
                {addressOnly && !readOnly ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={saveAndVerifyAddress}
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                  >
                    ✓ {saving ? 'Saving...' : 'Verified & Save'}
                  </button>
                ) : (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Verification Status
                    </label>
                    <select
                      value={form.is_verified ? 'verified' : 'unverified'}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          is_verified: e.target.value === 'verified',
                        })
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="verified">Verified</option>
                      <option value="unverified">Unverified</option>
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>
          </fieldset>

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {readOnly ? 'Close' : t.cancel}
            </button>
            {!readOnly && (
              <button
                type="submit"
                disabled={saving}
                className={`rounded-xl px-5 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-50 ${
                  addressOnly
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {saving
                  ? '...'
                  : addressOnly
                  ? 'Verify & Save Address'
                  : t.save}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
