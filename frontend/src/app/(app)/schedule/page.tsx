'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock, Tractor, Users, Wrench } from 'lucide-react';
import { apiRequest, ApiError } from '@/lib/api';
import { formatDateTime, formatTime, toLocalDateTimeInput } from '@/lib/format';
import { useLiveRefresh } from '@/lib/useLiveRefresh';
import { useAuth } from '@/context/AuthContext';
import type { Equipment, QueuedBooking, ScheduledSlot } from '@/types';
import {
  PageHeader,
  Card,
  StatCard,
  LoadingState,
  ErrorState,
  EmptyState,
  inputCls,
  btnSecondary,
} from '@/components/ui';
import { AssignModal } from './AssignModal';

const HOUR = 3600000;
// Working day shown on the board; it grows when a job falls outside it
const FIRST_HOUR = 6;
const LAST_HOUR = 20;

const JOB_STYLES: Record<ScheduledSlot['status'], string> = {
  confirmed: 'bg-emerald-700 text-white',
  in_progress: 'bg-sky-700 text-white',
  completed: 'bg-slate-300 text-slate-800',
};
const TRAVEL_STYLE = 'bg-amber-300';
const SERVICE_STYLE = 'bg-rose-100 text-rose-800';

const LEGEND = [
  ['Confirmed', JOB_STYLES.confirmed],
  ['Working now', JOB_STYLES.in_progress],
  ['Finished', JOB_STYLES.completed],
  ['Travel', TRAVEL_STYLE],
  ['In service', SERVICE_STYLE],
  ['Free', 'bg-white border border-slate-300'],
];

const time = (iso: string) => new Date(iso).getTime();

function startOfDay(value: string | Date) {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d;
}

function moveDays(day: Date, days: number) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);
}

function hourLabel(hour: number) {
  return `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** Why a request stands where it does in the queue */
function queueReasons(bk: QueuedBooking): string[] {
  if (bk.override_reason) return [`Set by manager: ${bk.override_reason}`];
  const { waiting, small_farm, group } = bk.points;
  return [
    bk.waiting_days > 0 ? `Waiting ${bk.waiting_days} day${bk.waiting_days === 1 ? '' : 's'} +${waiting}` : 'New today',
    ...(small_farm ? [`Small farm +${small_farm}`] : []),
    ...(group ? [`${bk.group_name ?? 'Group'} +${group}`] : []),
  ];
}

export default function SchedulePage() {
  const { isManager } = useAuth();
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [machines, setMachines] = useState<Equipment[]>([]);
  const [slots, setSlots] = useState<ScheduledSlot[]>([]);
  const [queue, setQueue] = useState<QueuedBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<QueuedBooking | null>(null);
  const latestLoad = useRef(0);

  const load = useCallback(
    async (silent = false) => {
      // Quick clicks through the days must not end on an older answer
      const current = ++latestLoad.current;
      if (!silent) setLoading(true);
      try {
        const range = new URLSearchParams({
          startDate: day.toISOString(),
          endDate: new Date(moveDays(day, 1).getTime() - 1).toISOString(),
        });
        const [eq, sl, q] = await Promise.all([
          apiRequest<Equipment[]>('/api/equipment'),
          apiRequest<ScheduledSlot[]>(`/api/scheduling/calendar?${range}`),
          apiRequest<QueuedBooking[]>('/api/bookings/pending'),
        ]);
        if (current !== latestLoad.current) return;
        setMachines(eq.filter((m) => m.service_id && !m.is_small_tool));
        setSlots(sl);
        setQueue(q);
        setError(null);
      } catch (err) {
        if (current !== latestLoad.current || silent) return;
        setError(err instanceof ApiError ? err.message : 'Failed to load the schedule');
      } finally {
        if (current === latestLoad.current) setLoading(false);
      }
    },
    [day]
  );

  useEffect(() => {
    if (isManager) load();
  }, [isManager, load]);
  useLiveRefresh(() => load(true), { intervalMs: 60000, enabled: isManager });

  const closeAssign = useCallback(() => setAssigning(null), []);

  if (!isManager) {
    return <EmptyState title="Manager access required" description="Only managers can plan machines and operators." />;
  }

  const working = machines.filter((m) => m.status === 'available');
  const busy = new Set(slots.map((s) => s.equipment_id));
  const isToday = day.getTime() === startOfDay(new Date()).getTime();
  // Machines with work that day first, then the ones in service, then the free ones
  const rank = (m: Equipment) => (busy.has(m.id) ? 0 : m.status !== 'available' ? 1 : 2);
  const rows = [...machines].sort((a, b) => rank(a) - rank(b));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Schedule Board"
        subtitle="Every machine's day at a glance, and who should get the next one"
        actions={
          <>
            <button type="button" onClick={() => setDay(moveDays(day, -1))} className={btnSecondary} aria-label="Previous day">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              type="date"
              aria-label="Day"
              value={toLocalDateTimeInput(day).slice(0, 10)}
              onChange={(e) => e.target.value && setDay(startOfDay(`${e.target.value}T00:00`))}
              className={inputCls}
              style={{ width: 'auto' }}
            />
            <button type="button" onClick={() => setDay(moveDays(day, 1))} className={btnSecondary} aria-label="Next day">
              <ChevronRight className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => setDay(startOfDay(new Date()))} disabled={isToday} className={btnSecondary}>
              Today
            </button>
          </>
        }
      />

      {loading ? (
        <LoadingState label="Loading schedule..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => load()} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label="Jobs" value={slots.length} icon={Tractor} tone="green" hint="On this day" />
            <StatCard
              label="Free all day"
              value={working.filter((m) => !busy.has(m.id)).length}
              icon={Clock}
              tone="blue"
              hint={`Of ${machines.length} machines`}
            />
            <StatCard
              label="In service"
              value={machines.length - working.length}
              icon={Wrench}
              tone={working.length < machines.length ? 'red' : 'slate'}
              hint="Machines right now"
            />
            <StatCard label="Waiting" value={queue.length} icon={Users} tone="amber" hint="Farmers without a machine" />
          </div>

          <div className="grid xl:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
            <Board day={day} isToday={isToday} machines={rows} slots={slots} />
            <Queue queue={queue} day={day} onShowDay={(iso) => setDay(startOfDay(iso))} onAssign={setAssigning} />
          </div>
        </>
      )}

      {assigning && (
        <AssignModal
          key={assigning.id}
          booking={assigning}
          queue={queue}
          onClose={closeAssign}
          onAssigned={(startAt) => {
            setAssigning(null);
            setDay(startOfDay(startAt));
          }}
        />
      )}
    </div>
  );
}

function Board({
  day,
  isToday,
  machines,
  slots,
}: {
  day: Date;
  isToday: boolean;
  machines: Equipment[];
  slots: ScheduledSlot[];
}) {
  const hourOf = (t: number) => Math.min(24, Math.max(0, (t - day.getTime()) / HOUR));
  const first = Math.min(FIRST_HOUR, ...slots.map((s) => Math.floor(hourOf(time(s.blocked_from)))));
  const last = Math.max(LAST_HOUR, ...slots.map((s) => Math.ceil(hourOf(time(s.blocked_to)))));
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const position = (t: number) => ((hourOf(t) - first) / (last - first)) * 100;
  const span = (from: number, to: number) => ({ left: `${position(from)}%`, width: `${position(to) - position(from)}%` });

  const now = Date.now();
  const showNow = isToday && hourOf(now) >= first && hourOf(now) < last;

  if (machines.length === 0) {
    return <EmptyState title="No machines yet" description="Add machines on the Fleet page to plan their day." />;
  }

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 border-b border-slate-100 text-xs text-slate-600">
        {LEGEND.map(([label, cls]) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <span className={`w-3 h-3 rounded-sm ${cls}`} />
            {label}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[860px]">
          <div className="flex border-b border-slate-100 bg-slate-50 text-[11px] font-medium text-slate-500">
            <div className="w-44 shrink-0 px-4 py-2 sticky left-0 z-20 bg-slate-50">Machine</div>
            <div className="flex-1 flex">
              {hours.map((h) => (
                <div key={h} className="flex-1 py-2 pl-1 border-l border-slate-200 whitespace-nowrap">
                  {hourLabel(h)}
                </div>
              ))}
            </div>
          </div>
          {machines.map((m) => {
            const jobs = slots.filter((s) => s.equipment_id === m.id);
            const inService = m.status !== 'available';
            return (
              <div key={m.id} className="flex border-b border-slate-100 last:border-0">
                <div className="w-44 shrink-0 px-4 py-2 sticky left-0 z-20 bg-white">
                  <p className="text-xs font-semibold text-slate-900 truncate" title={m.name}>
                    {m.name}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">{m.category}</p>
                </div>
                <div className={`relative flex-1 h-14 ${inService ? SERVICE_STYLE : ''}`}>
                  <div className="absolute inset-0 flex" aria-hidden>
                    {hours.map((h) => (
                      <div key={h} className="flex-1 border-l border-slate-100" />
                    ))}
                  </div>
                  {jobs.length === 0 && (
                    <span
                      className={`absolute inset-0 flex items-center pl-3 text-xs ${inService ? 'font-medium' : 'text-slate-500'}`}
                    >
                      {inService ? 'In service' : 'Free all day'}
                    </span>
                  )}
                  {jobs.map((s) => {
                    const drives = [
                      [time(s.blocked_from), time(s.start_at)],
                      [time(s.end_at), time(s.blocked_to)],
                    ].filter(([from, to]) => to > from);
                    const stuck = inService && s.status !== 'completed';
                    const details = [
                      `${s.booking_code} · ${s.farmer_name}, ${s.farmer_village}`,
                      `${formatTime(s.start_at)} – ${formatTime(s.end_at)} · ${s.operator_name}`,
                      ...(stuck ? ['Machine is in service: move this job'] : []),
                    ];
                    return (
                      <React.Fragment key={s.id}>
                        {drives.map(([from, to]) => (
                          <div
                            key={from}
                            title={`Travel: ${Math.round((to - from) / 60000)} min`}
                            className={`absolute inset-y-2 ${TRAVEL_STYLE}`}
                            style={span(from, to)}
                          />
                        ))}
                        <div
                          title={details.join('\n')}
                          className={`absolute inset-y-2 z-10 rounded-md px-2 flex flex-col justify-center overflow-hidden ${
                            stuck ? 'bg-rose-700 text-white' : JOB_STYLES[s.status]
                          }`}
                          style={span(time(s.start_at), time(s.end_at))}
                        >
                          <span className="text-xs font-semibold truncate">{s.farmer_name}</span>
                          <span className="text-[11px] truncate">
                            {stuck ? 'Needs another machine' : `${s.farmer_village} · ${s.operator_name}`}
                          </span>
                        </div>
                      </React.Fragment>
                    );
                  })}
                  {showNow && (
                    <div
                      className="absolute inset-y-0 z-10 w-0.5 bg-slate-900/70 pointer-events-none"
                      style={{ left: `${position(now)}%` }}
                      aria-hidden
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}

function Queue({
  queue,
  day,
  onShowDay,
  onAssign,
}: {
  queue: QueuedBooking[];
  day: Date;
  onShowDay: (iso: string) => void;
  onAssign: (bk: QueuedBooking) => void;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100">
        <h2 className="text-sm font-semibold text-slate-900">Waiting farmers ({queue.length})</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Highest points first. Longer waits, small farms and groups earn points.
        </p>
      </div>
      {queue.length === 0 ? (
        <p className="p-5 text-sm text-slate-500">Nobody is waiting for a machine.</p>
      ) : (
        <ol className="divide-y divide-slate-100 max-h-[70vh] overflow-y-auto">
          {queue.map((bk, i) => (
            <li
              key={bk.id}
              className={`px-5 py-3.5 ${startOfDay(bk.start_at).getTime() === day.getTime() ? 'bg-emerald-50' : ''}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {i + 1}. {bk.farmer_name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {bk.service_name} · {bk.farmer_village} · {bk.area_acres} acres
                  </p>
                  <button
                    type="button"
                    onClick={() => onShowDay(bk.start_at)}
                    title="Show this day on the board"
                    className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                  >
                    {formatDateTime(bk.start_at)}
                  </button>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-lg font-bold tabular-nums text-slate-900 leading-none">{bk.score}</p>
                  <p className="text-[11px] text-slate-500">points</p>
                </div>
              </div>
              <div className="mt-2 flex items-end justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {queueReasons(bk).map((reason) => (
                    <span key={reason} className="px-2 py-0.5 rounded-full bg-slate-100 text-[11px] text-slate-700">
                      {reason}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onAssign(bk)}
                  className="shrink-0 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 cursor-pointer"
                >
                  Assign
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
