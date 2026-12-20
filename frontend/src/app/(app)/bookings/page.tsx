'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  Search,
  Calendar as CalendarIcon,
  List,
  Check,
  Play,
  XCircle,
  CalendarClock,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/lib/api';
import {
  formatDateTime,
  formatINR,
  formatTime,
  labelize,
  localInputToISO,
  toLocalDateTimeInput,
} from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import type { Booking, Equipment, Farmer, Field, Operator } from '@/types';
import {
  PageHeader,
  Card,
  Modal,
  ConfirmDialog,
  StatusBadge,
  LoadingState,
  ErrorState,
  EmptyState,
  InputField,
  inputCls,
  btnPrimary,
  btnSecondary,
} from '@/components/ui';

function defaultWindow() {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(9, 0, 0, 0);
  const end = new Date(start);
  end.setHours(13, 0, 0, 0);
  return { start: toLocalDateTimeInput(start), end: toLocalDateTimeInput(end) };
}

export default function BookingsPage() {
  const { isManager, isOffice, isOperator } = useAuth();
  const toast = useToast();

  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [farmers, setFarmers] = useState<Farmer[]>([]);
  const [fields, setFields] = useState<Field[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [operators, setOperators] = useState<Operator[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Calendar month cursor
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  // Create Booking Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [availMsg, setAvailMsg] = useState<{ equipment?: string; operator?: string; ok?: boolean } | null>(null);
  const [form, setForm] = useState(() => {
    const w = defaultWindow();
    return {
      farmer_id: '',
      field_id: '',
      equipment_id: '',
      operator_id: '',
      start_at: w.start,
      end_at: w.end,
      notes: '',
    };
  });

  // Confirm with operator modal
  const [confirmTarget, setConfirmTarget] = useState<Booking | null>(null);
  const [confirmForm, setConfirmForm] = useState({ equipment_id: '', operator_id: '' });

  // Reschedule modal
  const [reschedTarget, setReschedTarget] = useState<Booking | null>(null);
  const [reschedForm, setReschedForm] = useState({ start_at: '', end_at: '', equipment_id: '', operator_id: '' });

  // Cancel dialog
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('status', statusFilter);

      const reqs: Promise<unknown>[] = [
        apiRequest<Booking[]>(`/api/bookings?${qs.toString()}`),
        apiRequest<Equipment[]>('/api/equipment'),
      ];
      if (isOffice) {
        reqs.push(
          apiRequest<Farmer[]>('/api/farmers?limit=500'),
          apiRequest<Field[]>('/api/fields'),
          apiRequest<Operator[]>('/api/operators')
        );
      }
      const res = await Promise.all(reqs);
      setBookings(res[0] as Booking[]);
      // Small tools are rented out on the Tools page
      setEquipment((res[1] as Equipment[]).filter((eq) => eq.service_id && !eq.is_small_tool));
      if (isOffice) {
        setFarmers(res[2] as Farmer[]);
        setFields(res[3] as Field[]);
        setOperators(res[4] as Operator[]);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load bookings');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, isOffice]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  const checkAvailability = async () => {
    if (!form.equipment_id || !form.start_at || !form.end_at) return;
    setAvailMsg(null);
    try {
      const qs = new URLSearchParams({
        equipmentId: form.equipment_id,
        startTime: localInputToISO(form.start_at),
        endTime: localInputToISO(form.end_at),
      });
      if (form.operator_id) qs.set('operatorId', form.operator_id);
      type Slot = { available: boolean; issue: string | null };
      const res = await apiRequest<{ available: boolean; equipment: Slot; operator: Slot }>(
        `/api/scheduling/availability?${qs.toString()}`
      );
      setAvailMsg({
        ok: res.available,
        equipment: res.equipment.available
          ? 'Equipment is available for this slot'
          : res.equipment.issue || 'Equipment is already booked in this slot',
        operator: !form.operator_id
          ? 'No operator selected'
          : res.operator.available
          ? 'Operator is available'
          : res.operator.issue || 'Operator has a conflicting booking',
      });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Availability check failed');
    }
  };

  const openCreate = () => {
    const w = defaultWindow();
    const farmerId = farmers[0]?.id || '';
    setForm({
      farmer_id: farmerId,
      field_id: fields.find((fl) => fl.farmer_id === farmerId)?.id || '',
      equipment_id: equipment.find((x) => x.status === 'available')?.id || equipment[0]?.id || '',
      operator_id: '',
      start_at: w.start,
      end_at: w.end,
      notes: '',
    });
    setAvailMsg(null);
    setCreateOpen(true);
  };

  const onCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const minutes = (new Date(form.end_at).getTime() - new Date(form.start_at).getTime()) / 60000;
    if (minutes < 30 || minutes > 1440) {
      toast.error('A booking must be between 30 minutes and 24 hours long');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/bookings', {
        method: 'POST',
        body: {
          farmerId: form.farmer_id,
          fieldId: form.field_id,
          rentalServiceId: equipment.find((eq) => eq.id === form.equipment_id)?.service_id,
          requestedEquipmentId: form.equipment_id,
          preferredOperatorId: form.operator_id || null,
          requiredDate: form.start_at.slice(0, 10),
          preferredStartTime: localInputToISO(form.start_at),
          estimatedDurationMins: minutes,
          specialInstructions: form.notes.trim() || null,
        },
      });
      toast.success('Booking request created');
      setCreateOpen(false);
      load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to create booking');
    } finally {
      setSaving(false);
    }
  };

  const onConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmTarget) return;
    setSaving(true);
    try {
      await apiRequest('/api/scheduling/allocate', {
        method: 'POST',
        body: {
          bookingId: confirmTarget.id,
          equipmentId: confirmForm.equipment_id,
          operatorId: confirmForm.operator_id,
          scheduledStart: confirmTarget.start_at,
          scheduledEnd: confirmTarget.end_at,
        },
      });
      toast.success('Booking confirmed');
      setConfirmTarget(null);
      load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to confirm booking');
    } finally {
      setSaving(false);
    }
  };

  const onCancelBooking = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await apiRequest(`/api/bookings/${cancelTarget.id}/cancel`, {
        method: 'POST',
        body: { reason: 'Cancelled from the bookings page' },
      });
      toast.success('Booking cancelled');
      setCancelTarget(null);
      load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to cancel booking');
    } finally {
      setCancelling(false);
    }
  };

  const openReschedule = (bk: Booking) => {
    setReschedTarget(bk);
    setReschedForm({
      start_at: toLocalDateTimeInput(bk.start_at),
      end_at: toLocalDateTimeInput(bk.end_at),
      equipment_id: bk.needs_rescheduling ? '' : bk.equipment_id,
      operator_id: bk.operator_id || '',
    });
  };

  const onReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reschedTarget) return;
    setSaving(true);
    try {
      await apiRequest(`/api/scheduling/allocations/${reschedTarget.allocation_id}/reschedule`, {
        method: 'PATCH',
        body: {
          scheduledStart: localInputToISO(reschedForm.start_at),
          scheduledEnd: localInputToISO(reschedForm.end_at),
          equipmentId: reschedForm.equipment_id,
          operatorId: reschedForm.operator_id,
          reason: 'Rescheduled from the bookings page',
        },
      });
      toast.success('Booking rescheduled; agreed rate preserved!');
      setReschedTarget(null);
      load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to reschedule booking');
    } finally {
      setSaving(false);
    }
  };

  const farmerFields = fields.filter((fl) => fl.farmer_id === form.farmer_id);
  const alerts = bookings.filter((b) => b.needs_rescheduling && ['confirmed', 'in_progress'].includes(b.status));

  // Build calendar grid
  const calendarDays = useMemo(() => {
    const year = calMonth.getFullYear();
    const month = calMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: (Date | null)[] = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
    return cells;
  }, [calMonth]);

  const bookingsOnDate = (day: Date) => {
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, 0, 0).getTime();
    const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59).getTime();
    return bookings.filter((b) => {
      if (b.status === 'cancelled') return false;
      const s = new Date(b.start_at).getTime();
      const e = new Date(b.end_at).getTime();
      return s <= dayEnd && e >= dayStart;
    });
  };

  // Machines of the booked type that can work
  const machinesFor = (bk: Booking | null) =>
    equipment.filter((eq) => eq.status === 'available' && eq.category === bk?.equipment_category);

  return (
    <div className="space-y-5">
      <PageHeader
        title={isOperator ? 'My Assigned Schedule' : 'Bookings & Scheduling'}
        subtitle="Conflict-free machine and operator scheduling with locked agreed rates"
        actions={
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setView('list')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  view === 'list' ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                List
              </button>
              <button
                type="button"
                onClick={() => setView('calendar')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  view === 'calendar' ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5" />
                Calendar
              </button>
            </div>
            {isManager && (
              <Link href="/schedule" className={btnSecondary}>
                <CalendarClock className="w-4 h-4" />
                Schedule Board
              </Link>
            )}
            {isManager && (
              <button type="button" onClick={openCreate} className={btnPrimary}>
                <Plus className="w-4 h-4" />
                New Booking
              </button>
            )}
          </div>
        }
      />

      {alerts.length > 0 && isManager && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-rose-900">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">
                {alerts.length} confirmed booking{alerts.length === 1 ? '' : 's'} affected by equipment breakdown
              </p>
              <p className="text-xs text-rose-700 mt-0.5">
                Use the Reschedule action to reassign to compatible available equipment while preserving the agreed rate.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Filters */}
      <Card className="p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by farmer, village, machine or operator..."
            className={`${inputCls} pl-9`}
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputCls} sm:w-48`}>
          <option value="">All statuses</option>
          <option value="requested">Requested</option>
          <option value="confirmed">Confirmed</option>
          <option value="in_progress">In Progress</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </Card>

      {loading ? (
        <LoadingState label="Loading bookings..." />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : view === 'calendar' ? (
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-slate-900">
              {calMonth.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1))}
                className={`${btnSecondary} py-1.5 px-2`}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const d = new Date();
                  setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1));
                }}
                className={`${btnSecondary} py-1.5 px-3 text-xs`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1))}
                className={`${btnSecondary} py-1.5 px-2`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden text-xs">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
              <div key={day} className="bg-slate-50 px-2 py-2 text-center font-semibold text-slate-500">
                {day}
              </div>
            ))}
            {calendarDays.map((day, idx) => {
              if (!day) return <div key={`empty-${idx}`} className="bg-slate-50/50 min-h-[108px]" />;
              const items = bookingsOnDate(day);
              const isToday = day.toDateString() === new Date().toDateString();
              return (
                <div key={day.toISOString()} className="bg-white p-1.5 min-h-[108px] flex flex-col gap-1">
                  <span
                    className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-[11px] font-semibold ${
                      isToday ? 'bg-emerald-700 text-white' : 'text-slate-700'
                    }`}
                  >
                    {day.getDate()}
                  </span>
                  <div className="space-y-1 overflow-y-auto max-h-24">
                    {items.map((bk) => {
                      const chipCls = bk.needs_rescheduling
                        ? 'bg-rose-100 text-rose-800 border-rose-200'
                        : bk.status === 'confirmed'
                        ? 'bg-emerald-100 text-emerald-900 border-emerald-200'
                        : bk.status === 'in_progress'
                        ? 'bg-sky-100 text-sky-900 border-sky-200'
                        : bk.status === 'completed'
                        ? 'bg-teal-50 text-teal-800 border-teal-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200';
                      return (
                        <div
                          key={bk.id}
                          title={`${bk.equipment_name} — ${bk.farmer_name} (${formatTime(bk.start_at)}–${formatTime(bk.end_at)})`}
                          className={`rounded-md border px-1.5 py-1 text-[10px] leading-tight truncate ${chipCls}`}
                        >
                          <span className="font-semibold">{formatTime(bk.start_at)}</span> {bk.farmer_name}
                          <div className="truncate opacity-80">{bk.equipment_name}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : bookings.length === 0 ? (
        <Card>
          <EmptyState
            title="No bookings found"
            description="Create a booking request to reserve tractors, seed drills, or harvesters."
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50/80 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="px-5 py-3">Booking</th>
                  <th className="px-4 py-3">Farmer</th>
                  <th className="px-4 py-3">Equipment &amp; Operator</th>
                  <th className="px-4 py-3">Schedule Window</th>
                  <th className="px-4 py-3">Rate</th>
                  <th className="px-4 py-3">Status</th>
                  {isManager && <th className="px-5 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bookings.map((bk) => (
                  <tr key={bk.id} className={`hover:bg-emerald-50/30 ${bk.needs_rescheduling ? 'bg-rose-50/30' : ''}`}>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <p className="font-semibold text-slate-900">{bk.code}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-slate-900">{bk.farmer_name}</p>
                      <p className="text-xs text-slate-500">
                        {bk.farmer_village}
                        {bk.field_name ? ` · ${bk.field_name}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-slate-900">{bk.equipment_name}</p>
                      <p className="text-xs text-slate-500">Operator: {bk.operator_name || 'Unassigned'}</p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                      <p>{formatDateTime(bk.start_at)}</p>
                      <p className="text-slate-400">to {formatDateTime(bk.end_at)}</p>
                    </td>
                    <td className="px-4 py-3.5 text-xs tabular-nums whitespace-nowrap">
                      <span className="font-semibold text-emerald-800 inline-flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {formatINR(bk.agreed_rate_paise, true)}/{bk.agreed_billing_unit}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge status={bk.status} />
                        {bk.needs_rescheduling && <StatusBadge status="overdue" label="Needs Reschedule" />}
                      </div>
                    </td>
                    {isManager && (
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                          {bk.status === 'requested' && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmTarget(bk);
                                const machines = machinesFor(bk);
                                setConfirmForm({
                                  equipment_id: machines.find((eq) => eq.id === bk.equipment_id)?.id || '',
                                  operator_id: bk.operator_id || '',
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" /> Confirm
                            </button>
                          )}
                          {bk.status === 'confirmed' && (
                            <>
                              {!bk.needs_rescheduling && (
                                <Link
                                  href={`/jobs?start=${bk.job_id}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 cursor-pointer"
                                >
                                  <Play className="w-3 h-3" /> Start
                                </Link>
                              )}
                              <button
                                type="button"
                                onClick={() => openReschedule(bk)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 cursor-pointer"
                                title="Reschedule"
                              >
                                <CalendarClock className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {['requested', 'confirmed'].includes(bk.status) && (
                            <button
                              type="button"
                              onClick={() => setCancelTarget(bk)}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                              title="Cancel booking"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create Booking Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Booking Request"
        subtitle="Requests do not block equipment until confirmed by a manager"
        size="lg"
      >
        <form onSubmit={onCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField label="Farmer" required>
              <select
                required
                value={form.farmer_id}
                onChange={(e) =>
                  setForm({
                    ...form,
                    farmer_id: e.target.value,
                    field_id: fields.find((fl) => fl.farmer_id === e.target.value)?.id || '',
                  })
                }
                className={inputCls}
              >
                <option value="">Select farmer</option>
                {farmers.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.village})
                  </option>
                ))}
              </select>
            </InputField>
            <InputField label="Field" required>
              <select
                required
                value={form.field_id}
                onChange={(e) => setForm({ ...form, field_id: e.target.value })}
                className={inputCls}
              >
                <option value="">{farmerFields.length ? 'Select field' : 'Add a field for this farmer first'}</option>
                {farmerFields.map((fl) => (
                  <option key={fl.id} value={fl.id}>
                    {fl.name || fl.village} — {Number(fl.area_acres).toFixed(2)} ac ({labelize(fl.crop)})
                  </option>
                ))}
              </select>
            </InputField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField label="Equipment" required>
              <select
                required
                value={form.equipment_id}
                onChange={(e) => {
                  setForm({ ...form, equipment_id: e.target.value });
                  setAvailMsg(null);
                }}
                className={inputCls}
              >
                <option value="">Select equipment</option>
                {equipment.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.name} ({formatINR(eq.rate_paise, true)}/{eq.billing_unit}) [{eq.status}]
                  </option>
                ))}
              </select>
            </InputField>
            <InputField label="Operator (optional)">
              <select
                value={form.operator_id}
                onChange={(e) => {
                  setForm({ ...form, operator_id: e.target.value });
                  setAvailMsg(null);
                }}
                className={inputCls}
              >
                <option value="">Assign later</option>
                {operators
                  .filter((o) => o.active)
                  .map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.name} {op.phone ? `(${op.phone})` : ''}
                    </option>
                  ))}
              </select>
            </InputField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField label="Start Date & Time" required>
              <input
                required
                type="datetime-local"
                value={form.start_at}
                onChange={(e) => {
                  setForm({ ...form, start_at: e.target.value });
                  setAvailMsg(null);
                }}
                className={inputCls}
              />
            </InputField>
            <InputField label="End Date & Time" required>
              <input
                required
                type="datetime-local"
                value={form.end_at}
                onChange={(e) => {
                  setForm({ ...form, end_at: e.target.value });
                  setAvailMsg(null);
                }}
                className={inputCls}
              />
            </InputField>
          </div>

          <div className="flex items-center gap-3">
            <button type="button" onClick={checkAvailability} className={`${btnSecondary} text-xs py-1.5`}>
              Check Slot Availability
            </button>
            {availMsg && (
              <div className={`text-xs font-medium ${availMsg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                {availMsg.equipment} · {availMsg.operator}
              </div>
            )}
          </div>

          <InputField label="Notes">
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={inputCls}
              placeholder="Call/WhatsApp enquiry notes"
            />
          </InputField>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Create Request
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Booking Modal */}
      <Modal
        open={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title={`Confirm Booking ${confirmTarget?.code}`}
        subtitle="Confirming reserves the machine and operator for this slot"
      >
        <form onSubmit={onConfirm} className="space-y-4">
          {confirmTarget && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900 space-y-1">
              <p className="font-semibold">{confirmTarget.equipment_name}</p>
              <p>Farmer: {confirmTarget.farmer_name} ({confirmTarget.farmer_village})</p>
              <p>Slot: {formatDateTime(confirmTarget.start_at)} → {formatDateTime(confirmTarget.end_at)}</p>
              <p className="font-semibold">
                Agreed rate: {formatINR(confirmTarget.agreed_rate_paise, true)}/{confirmTarget.agreed_billing_unit}
              </p>
            </div>
          )}
          <InputField label="Machine" required>
            <select
              required
              value={confirmForm.equipment_id}
              onChange={(e) => setConfirmForm({ ...confirmForm, equipment_id: e.target.value })}
              className={inputCls}
            >
              <option value="">Select machine</option>
              {machinesFor(confirmTarget).map((eq) => (
                <option key={eq.id} value={eq.id}>
                  {eq.name}
                </option>
              ))}
            </select>
          </InputField>
          <InputField label="Operator" required>
            <select
              required
              value={confirmForm.operator_id}
              onChange={(e) => setConfirmForm({ ...confirmForm, operator_id: e.target.value })}
              className={inputCls}
            >
              <option value="">Select operator</option>
              {operators
                .filter((o) => o.active)
                .map((op) => (
                  <option key={op.id} value={op.id}>
                    {op.name}
                  </option>
                ))}
            </select>
          </InputField>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setConfirmTarget(null)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Confirm Booking
            </button>
          </div>
        </form>
      </Modal>

      {/* Reschedule Booking Modal */}
      <Modal
        open={Boolean(reschedTarget)}
        onClose={() => setReschedTarget(null)}
        title={`Reschedule Booking ${reschedTarget?.code}`}
        subtitle="Only compatible available equipment is listed; agreed rate stays preserved"
      >
        <form onSubmit={onReschedule} className="space-y-4">
          <InputField label="Replacement / Target Equipment" required>
            <select
              required
              value={reschedForm.equipment_id}
              onChange={(e) => setReschedForm({ ...reschedForm, equipment_id: e.target.value })}
              className={inputCls}
            >
              <option value="">Select machine</option>
              {machinesFor(reschedTarget).map((eq) => (
                <option key={eq.id} value={eq.id}>
                  {eq.name}
                </option>
              ))}
            </select>
          </InputField>
          <InputField label="Operator" required>
            <select
              required
              value={reschedForm.operator_id}
              onChange={(e) => setReschedForm({ ...reschedForm, operator_id: e.target.value })}
              className={inputCls}
            >
              <option value="">Select operator</option>
              {operators
                .filter((o) => o.active)
                .map((op) => (
                  <option key={op.id} value={op.id}>
                    {op.name}
                  </option>
                ))}
            </select>
          </InputField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField label="New Start Time" required>
              <input
                required
                type="datetime-local"
                value={reschedForm.start_at}
                onChange={(e) => setReschedForm({ ...reschedForm, start_at: e.target.value })}
                className={inputCls}
              />
            </InputField>
            <InputField label="New End Time" required>
              <input
                required
                type="datetime-local"
                value={reschedForm.end_at}
                onChange={(e) => setReschedForm({ ...reschedForm, end_at: e.target.value })}
                className={inputCls}
              />
            </InputField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setReschedTarget(null)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Save New Schedule
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={`Cancel Booking ${cancelTarget?.code}`}
        message={`Cancel booking for ${cancelTarget?.farmer_name} (${cancelTarget?.equipment_name})? This frees the time slot immediately.`}
        confirmLabel="Cancel Booking"
        loading={cancelling}
        onConfirm={onCancelBooking}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
