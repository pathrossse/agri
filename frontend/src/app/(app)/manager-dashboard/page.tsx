'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CalendarRange,
  ClipboardCheck,
  AlertTriangle,
  PhoneMissed,
  Bell,
  Tractor,
  RefreshCw,
  ArrowRight,
  Phone,
  Users,
  MapPin,
  HardHat,
  Wallet,
  Route,
  Fuel,
  Wrench,
  Hammer,
  Package,
  FileText,
  IndianRupee,
  Landmark,
  Radio,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/lib/api';
import { useLiveRefresh } from '@/lib/useLiveRefresh';
import { formatDateTime } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import type { Booking, Equipment, Job } from '@/types';
import {
  PageHeader,
  Card,
  StatCard,
  StatusBadge,
  LoadingState,
  ErrorState,
  btnSecondary,
  btnPrimary,
} from '@/components/ui';

interface OverdueSummary {
  count: number;
  totalOverdue: number;
}

interface MissedCallItem {
  id: string;
  phone: string;
  callerName: string;
  farmerName: string | null;
  status: string;
  createdAt: string;
}

const HUB_LINKS = [
  { href: '/bookings', label: 'Bookings', icon: CalendarRange },
  { href: '/jobs', label: 'Jobs', icon: ClipboardCheck },
  { href: '/farmers', label: 'Farmers', icon: Users },
  { href: '/fields', label: 'Fields', icon: MapPin },
  { href: '/equipment', label: 'Fleet', icon: Tractor },
  { href: '/operators', label: 'Operators', icon: HardHat },
  { href: '/operator-pay', label: 'Operator Pay', icon: Wallet },
  { href: '/rates-travel', label: 'Rates & Travel', icon: Route },
  { href: '/fuel', label: 'Fuel Logs', icon: Fuel },
  { href: '/maintenance', label: 'Maintenance', icon: Wrench },
  { href: '/tools', label: 'Small Tools', icon: Hammer },
  { href: '/inventory', label: 'Spare Parts', icon: Package },
  { href: '/invoices', label: 'Invoices', icon: FileText },
  { href: '/payments', label: 'Payments', icon: IndianRupee },
  { href: '/subsidies', label: 'Subsidies', icon: Landmark },
];

export default function ManagerDashboardPage() {
  const { isManager } = useAuth();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [alerts, setAlerts] = useState<Booking[]>([]);
  const [overdue, setOverdue] = useState<OverdueSummary>({ count: 0, totalOverdue: 0 });
  const [missedCalls, setMissedCalls] = useState<MissedCallItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [bk, jb, eq, al, ov, mc] = await Promise.all([
        apiRequest<Booking[]>('/api/bookings'),
        apiRequest<Job[]>('/api/jobs'),
        apiRequest<Equipment[]>('/api/equipment'),
        apiRequest<Booking[]>('/api/alerts/maintenance').catch(() => []),
        apiRequest<OverdueSummary>('/api/payments/overdue').catch(() => ({ count: 0, totalOverdue: 0 })),
        apiRequest<MissedCallItem[]>('/api/notifications/missed-calls').catch(() => []),
      ]);
      setBookings(Array.isArray(bk) ? bk : []);
      setJobs(Array.isArray(jb) ? jb : []);
      setEquipment(Array.isArray(eq) ? eq : []);
      setAlerts(Array.isArray(al) ? al : []);
      setOverdue({ count: Number(ov?.count ?? 0), totalOverdue: Number(ov?.totalOverdue ?? 0) });
      setMissedCalls(Array.isArray(mc) ? mc : []);
    } catch (err) {
      if (!silent) setError(err instanceof ApiError ? err.message : 'Failed to load manager dashboard');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isManager) load(false);
    else setLoading(false);
  }, [isManager, load]);

  const { lastUpdated } = useLiveRefresh(() => load(true), { intervalMs: 15000, enabled: isManager });

  if (!isManager) {
    return (
      <Card className="p-8 text-center">
        <h2 className="text-lg font-semibold text-slate-900">Manager Access Required</h2>
        <p className="text-sm text-slate-500 mt-1">This operational hub is for owners and managers.</p>
        <Link href="/operator-dashboard" className={`${btnPrimary} mt-4`}>
          Go to Operator Dashboard
        </Link>
      </Card>
    );
  }

  if (loading) return <LoadingState label="Loading live operations hub..." />;
  if (error) return <ErrorState message={error} onRetry={() => load(false)} />;

  const pendingBookings = bookings.filter((b) => b.status === 'requested');
  const activeJobs = jobs.filter((j) => ['assigned', 'in_progress'].includes(j.status));
  const pendingCalls = missedCalls.filter((c) => c.status !== 'READ');
  const availableEq = equipment.filter((e) => e.status === 'available').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manager Operations Hub"
        subtitle="Live queues, breakdown alerts, pending callbacks and direct access to every module"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-medium text-emerald-800">
              <Radio className="w-3.5 h-3.5 animate-pulse text-emerald-600" />
              Live {lastUpdated ? `· ${lastUpdated.toLocaleTimeString()}` : ''}
            </span>
            <Link href="/dashboard" className={btnSecondary}>
              Owner Analytics
            </Link>
            <button type="button" onClick={() => load(false)} className={btnSecondary}>
              <RefreshCw className="w-4 h-4" /> Refresh
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <Link href="/bookings" className="block hover:opacity-95 transition">
          <StatCard label="Pending Bookings" value={pendingBookings.length} icon={CalendarRange} tone="amber" hint="Needs confirmation" />
        </Link>
        <Link href="/jobs" className="block hover:opacity-95 transition">
          <StatCard label="Active Jobs" value={activeJobs.length} icon={ClipboardCheck} tone="blue" hint="Assigned / running" />
        </Link>
        <Link href="/maintenance" className="block hover:opacity-95 transition">
          <StatCard label="Breakdowns" value={alerts.length} icon={AlertTriangle} tone={alerts.length > 0 ? 'red' : 'green'} hint="Waiting farmers" />
        </Link>
        <Link href="/payments" className="block hover:opacity-95 transition">
          <StatCard label="Missed Calls" value={pendingCalls.length} icon={PhoneMissed} tone={pendingCalls.length > 0 ? 'red' : 'green'} hint="Pending callback" />
        </Link>
        <Link href="/payments" className="block hover:opacity-95 transition">
          <StatCard label="Overdue Bills" value={overdue.count} icon={Bell} tone="amber" hint={`₹${overdue.totalOverdue.toFixed(0)} due`} />
        </Link>
        <Link href="/equipment" className="block hover:opacity-95 transition">
          <StatCard label="Fleet Ready" value={`${availableEq}/${equipment.length}`} icon={Tractor} tone="green" hint="Available now" />
        </Link>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        {/* Pending Bookings Queue */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">Pending Booking Queue ({pendingBookings.length})</h2>
            <Link href="/schedule" className="text-xs font-medium text-emerald-700 hover:underline inline-flex items-center gap-1">
              Open queue <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {pendingBookings.length === 0 ? (
            <p className="p-5 text-sm text-slate-500">All incoming bookings have been confirmed or scheduled.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingBookings.slice(0, 6).map((bk) => (
                <div key={bk.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-medium text-slate-900">{bk.farmer_name} — {bk.equipment_name}</p>
                    <p className="text-xs text-slate-500">{bk.farmer_village} · {formatDateTime(bk.start_at)}</p>
                  </div>
                  <StatusBadge status="requested" />
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Breakdown Alerts */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100">
            <h2 className="text-sm font-semibold text-slate-900">Breakdown Alerts ({alerts.length})</h2>
            <Link href="/maintenance" className="text-xs font-medium text-rose-700 hover:underline inline-flex items-center gap-1">
              Open Maintenance <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {alerts.length === 0 ? (
            <p className="p-5 text-sm text-slate-500">No active bookings are currently blocked by a breakdown.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {alerts.slice(0, 6).map((bk) => (
                <div key={bk.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-medium text-slate-900">{bk.equipment_name} — {bk.farmer_name}</p>
                    <p className="text-xs text-slate-500">{bk.farmer_village} · {bk.code}</p>
                  </div>
                  {bk.farmer_phone && (
                    <a
                      href={`tel:+91${String(bk.farmer_phone).replace(/\D/g, '').slice(-10)}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Phone className="w-3.5 h-3.5" /> Call
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Connected Modules Hub */}
      <Card className="p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">All Connected Modules</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
          {HUB_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-emerald-50 hover:border-emerald-200 px-3 py-2.5 text-xs font-medium text-slate-800 transition-colors"
              >
                <Icon className="w-4 h-4 text-emerald-700 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
