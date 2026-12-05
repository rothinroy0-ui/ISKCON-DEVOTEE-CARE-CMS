import React, { useEffect, useMemo, useState } from 'react';
import {
  Cake,
  Landmark,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  User,
  Calendar,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmModal';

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

function formatDob(raw) {
  if (!raw) return '—';
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dt = iso
    ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    : new Date(s);
  if (Number.isNaN(dt.getTime())) return s;
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getBirthMonth(raw) {
  if (!raw) return null;
  const iso = String(raw).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return Number(iso[2]);
  const dt = new Date(raw);
  return Number.isNaN(dt.getTime()) ? null : dt.getMonth() + 1;
}

export default function TempleDevotees() {
  const toast = useToast();
  const confirm = useConfirm();

  const [devotees, setDevotees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');
  const [phone, setPhone] = useState('');
  const [editingId, setEditingId] = useState(null);

  const [search, setSearch] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('all');

  const loadDevotees = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/temple-devotees', { cache: false });
      setDevotees(res.devotees || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load temple devotees');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDevotees();
  }, []);

  const resetForm = () => {
    setFullName('');
    setDob('');
    setPhone('');
    setEditingId(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!fullName.trim() || !dob.trim() || !phone.trim()) {
      toast.error('Please enter Name, Date of Birth, and Phone Number');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        const res = await apiRequest(`/api/temple-devotees/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({
            full_name: fullName.trim(),
            dob: dob.trim(),
            phone: phone.trim(),
          }),
        });
        setDevotees((prev) =>
          prev.map((d) => (d.id === editingId ? res.devotee : d))
        );
        toast.success('Temple devotee updated');
      } else {
        const res = await apiRequest('/api/temple-devotees', {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName.trim(),
            dob: dob.trim(),
            phone: phone.trim(),
          }),
        });
        setDevotees((prev) => [res.devotee, ...prev]);
        toast.success('Temple devotee registered');
      }
      resetForm();
    } catch (err) {
      toast.error(err.message || 'Failed to save temple devotee');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (d) => {
    setEditingId(d.id);
    setFullName(d.full_name || '');
    setDob(d.dob ? String(d.dob).slice(0, 10) : '');
    setPhone(d.phone || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (d) => {
    const ok = await confirm({
      title: 'Delete Temple Devotee?',
      message: `Remove "${d.full_name}" from Temple Devotees?`,
      confirmText: 'Yes, Delete',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await apiRequest(`/api/temple-devotees/${d.id}`, { method: 'DELETE' });
      setDevotees((prev) => prev.filter((item) => item.id !== d.id));
      if (editingId === d.id) resetForm();
      toast.success('Deleted successfully');
    } catch (err) {
      toast.error(err.message || 'Failed to delete record');
    }
  };

  const filtered = useMemo(() => {
    let list = devotees;
    if (selectedMonth !== 'all') {
      const target = Number(selectedMonth);
      list = list.filter((d) => getBirthMonth(d.dob) === target);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (d) =>
          (d.full_name && d.full_name.toLowerCase().includes(q)) ||
          (d.phone && d.phone.toLowerCase().includes(q))
      );
    }
    return list;
  }, [devotees, selectedMonth, search]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 p-5 text-white shadow-md">
        <div className="flex items-center gap-3.5">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-sm">
            <Landmark className="h-6 w-6" />
          </span>
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">
              Temple Devotees — Birthday Registration
            </h2>
            <p className="text-xs text-amber-100">
              Standalone section for Temple Management &amp; Temple Devotees only (not linked to Devotee Care, Parcels, or Calling)
            </p>
          </div>
        </div>
        <div className="rounded-xl bg-white/15 px-4 py-2 text-right backdrop-blur-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-100">
            Total Registered
          </div>
          <div className="text-xl font-extrabold">{devotees.length}</div>
        </div>
      </div>

      {/* Registration Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cake className="h-4 w-4 text-amber-600" />
            <h3 className="text-sm font-bold text-slate-900">
              {editingId ? 'Edit Temple Devotee' : 'New Temple Devotee Registration'}
            </h3>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" />
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <User className="h-3.5 w-3.5 text-slate-400" />
              Name *
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Enter devotee full name"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              Date of Birth *
            </label>
            <input
              type="date"
              required
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Phone className="h-3.5 w-3.5 text-slate-400" />
              Phone Number *
            </label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Enter 10-digit phone number"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-amber-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {saving
              ? 'Saving...'
              : editingId
              ? 'Update Temple Devotee'
              : 'Register Temple Devotee'}
          </button>
        </div>
      </form>

      {/* Registered Temple Devotees Table */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900">
            Temple Devotees List ({filtered.length})
          </h3>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name or phone..."
                className="w-56 rounded-xl border border-slate-300 py-1.5 pr-3 pl-9 text-sm focus:border-amber-500 focus:outline-none"
              />
            </div>

            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-700 focus:border-amber-500 focus:outline-none"
            >
              <option value="all">All Months</option>
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={String(idx + 1)}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">
            Loading temple devotees...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl bg-slate-50 py-12 text-center text-sm text-slate-500">
            No temple devotees registered yet. Use the form above to add one.
          </div>
        ) : (
          <div className="max-h-[600px] overflow-auto rounded-xl border border-slate-200/80">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-16 px-3 py-3 text-center">SL NO.</th>
                  <th className="px-3 py-3">NAME</th>
                  <th className="px-3 py-3">DATE OF BIRTH</th>
                  <th className="px-3 py-3">PHONE NUMBER</th>
                  <th className="px-3 py-3">REGISTERED ON</th>
                  <th className="px-3 py-3 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((d, idx) => (
                  <tr key={d.id} className="hover:bg-slate-50/80">
                    <td className="px-3 py-3 text-center font-mono text-xs text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-3 font-semibold text-slate-900">
                      {d.full_name}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-700">
                      {formatDob(d.dob)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-slate-700">
                      {d.phone}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-500">
                      {formatDob(d.created_at)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleEdit(d)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(d)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
