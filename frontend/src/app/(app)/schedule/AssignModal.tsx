'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Truck } from 'lucide-react';
import { apiRequest, ApiError } from '@/lib/api';
import { localInputToISO, toLocalDateTimeInput } from '@/lib/format';
import { useToast } from '@/context/ToastContext';
import type { QueuedBooking, SlotOptions } from '@/types';
import { InputField, Modal, btnPrimary, btnSecondary, inputCls } from '@/components/ui';

/** Gives a waiting request a machine and an operator that are really free, travel included */
export function AssignModal({
  booking,
  queue,
  onClose,
  onAssigned,
}: {
  booking: QueuedBooking;
  queue: QueuedBooking[];
  onClose: () => void;
  onAssigned: (startAt: string) => void;
}) {
  const toast = useToast();
  const [startAt, setStartAt] = useState(() => toLocalDateTimeInput(booking.start_at));
  const [endAt, setEndAt] = useState(() => toLocalDateTimeInput(booking.end_at));
  const [options, setOptions] = useState<SlotOptions | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [machineId, setMachineId] = useState('');
  const [operatorId, setOperatorId] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setOptions(null);
    if (!startAt || !endAt || endAt <= startAt) {
      setProblem('The end must be after the start');
      return;
    }
    setProblem(null);
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const qs = new URLSearchParams({
          bookingId: booking.id,
          startTime: localInputToISO(startAt),
          endTime: localInputToISO(endAt),
        });
        const res = await apiRequest<SlotOptions>(`/api/scheduling/options?${qs}`);
        if (active) setOptions(res);
      } catch (err) {
        if (active) setProblem(err instanceof ApiError ? err.message : 'Could not check who is free');
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [booking.id, startAt, endAt]);

  // Keep the chosen or requested machine if it is free, otherwise take the closest one
  useEffect(() => {
    if (!options) return;
    const free = options.machines
      .filter((m) => m.available && m.freeOperatorIds.length > 0)
      .sort((a, b) => a.travelBeforeMins - b.travelBeforeMins);
    setMachineId((chosen) => (free.find((m) => m.id === (chosen || booking.equipment_id)) ?? free[0])?.id ?? '');
  }, [options, booking.equipment_id]);

  const machine = options?.machines.find((m) => m.id === machineId);

  useEffect(() => {
    const free = machine?.freeOperatorIds ?? [];
    setOperatorId((chosen) => free.find((id) => id === (chosen || booking.operator_id)) ?? free[0] ?? '');
  }, [machine, booking.operator_id]);

  // Farmers ahead who want the same kind of machine that day, when there may not be enough for all of them
  const passedOver = useMemo(() => {
    const dayOf = (value: string) => new Date(value).toDateString();
    const ahead = queue
      .slice(0, Math.max(0, queue.findIndex((q) => q.id === booking.id)))
      .filter((q) => q.service_id === booking.service_id && dayOf(q.start_at) === dayOf(startAt));
    const free = options?.machines.filter((m) => m.available).length ?? 0;
    return free <= ahead.length ? ahead : [];
  }, [queue, booking, startAt, options]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const scheduledStart = localInputToISO(startAt);
      await apiRequest('/api/scheduling/allocate', {
        method: 'POST',
        body: {
          bookingId: booking.id,
          equipmentId: machineId,
          operatorId,
          scheduledStart,
          scheduledEnd: localInputToISO(endAt),
          overrideReason: passedOver.length ? reason.trim() : null,
        },
      });
      toast.success(`${booking.farmer_name} is scheduled`);
      onAssigned(scheduledStart);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not assign this booking');
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Assign ${booking.code}`}
      subtitle={`${booking.farmer_name} · ${booking.service_name} · ${booking.farmer_village}`}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <InputField label="Start" required>
            <input
              type="datetime-local"
              required
              value={startAt}
              onChange={(e) => setStartAt(e.target.value)}
              className={inputCls}
            />
          </InputField>
          <InputField label="End" required>
            <input
              type="datetime-local"
              required
              value={endAt}
              onChange={(e) => setEndAt(e.target.value)}
              className={inputCls}
            />
          </InputField>
        </div>

        {problem ? (
          <p className="text-sm text-rose-700">{problem}</p>
        ) : !options ? (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" /> Checking who is free...
          </p>
        ) : (
          <>
            <fieldset>
              <legend className="text-xs font-medium text-slate-700 mb-1.5">Machine</legend>
              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {options.machines.length === 0 && <p className="p-3 text-sm text-slate-500">No machines of this type.</p>}
                {options.machines.map((m) => {
                  const usable = m.available && m.freeOperatorIds.length > 0;
                  return (
                    <label
                      key={m.id}
                      className={`flex items-center gap-3 px-3 py-2 text-sm ${
                        usable ? 'text-slate-900 cursor-pointer hover:bg-slate-50' : 'text-slate-500'
                      }`}
                    >
                      <input
                        type="radio"
                        name="machine"
                        value={m.id}
                        checked={machineId === m.id}
                        disabled={!usable}
                        onChange={() => setMachineId(m.id)}
                        className="accent-emerald-700 [color-scheme:light]"
                      />
                      <span className="flex-1 min-w-0 truncate">{m.name}</span>
                      <span className="text-xs inline-flex items-center gap-1 shrink-0">
                        {usable ? (
                          <>
                            <Truck className="w-3.5 h-3.5" />
                            {m.travelBeforeMins ? `${m.travelBeforeMins} min travel` : 'No travel'}
                          </>
                        ) : (
                          m.reason ?? 'No operator free'
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <InputField label="Operator" required>
              <select
                required
                value={operatorId}
                onChange={(e) => setOperatorId(e.target.value)}
                disabled={!machine}
                className={inputCls}
              >
                {!operatorId && <option value="">No machine is free in this slot</option>}
                {options.operators.map((o) => {
                  const free = machine?.freeOperatorIds.includes(o.id);
                  return (
                    <option key={o.id} value={o.id} disabled={!free}>
                      {free ? o.name : `${o.name} (busy)`}
                    </option>
                  );
                })}
              </select>
            </InputField>

            {passedOver.length > 0 && machine && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-2">
                <p className="text-xs text-amber-900">
                  <strong>{passedOver.map((q) => q.farmer_name).join(', ')}</strong>{' '}
                  {passedOver.length === 1 ? 'is' : 'are'} ahead in the queue for the same machine type that day, and there
                  may not be enough machines. Say why this farmer goes first. The reason is saved with the booking.
                </p>
                <input
                  type="text"
                  required
                  minLength={5}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="For example: crop at risk from rain"
                  aria-label="Reason for going ahead of the queue"
                  className={inputCls}
                />
              </div>
            )}
          </>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={btnSecondary}>
            Cancel
          </button>
          <button type="submit" disabled={saving || !options || !machineId || !operatorId} className={btnPrimary}>
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Assign
          </button>
        </div>
      </form>
    </Modal>
  );
}
