'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  MapPin,
  Tractor,
  HardHat,
  CalendarRange,
  ClipboardCheck,
  Fuel,
  Wrench,
  Hammer,
  Package,
  FileText,
  IndianRupee,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  Sprout,
  Bell,
  ExternalLink,
  Landmark,
  Wallet,
  Route,
  Gauge,
  Compass,
  CalendarClock,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import type { UserRole } from '@/types';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
  primary?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['owner', 'manager'], primary: true },
  { href: '/bookings', label: 'Bookings', icon: CalendarRange, roles: ['owner', 'manager', 'staff', 'operator'], primary: true },
  { href: '/invoices', label: 'Invoices', icon: FileText, roles: ['owner', 'manager', 'staff'], primary: true },
  { href: '/payments', label: 'Payments', icon: IndianRupee, roles: ['owner', 'manager', 'staff'], primary: true },
  { href: '/farmers', label: 'Farmers', icon: Users, roles: ['owner', 'manager', 'staff'], primary: true },
  { href: '/equipment', label: 'Fleet', icon: Tractor, roles: ['owner', 'manager', 'staff', 'operator'], primary: true },
  { href: '/schedule', label: 'Schedule Board', icon: CalendarClock, roles: ['owner', 'manager'] },
  { href: '/manager-dashboard', label: 'Manager Hub', icon: Compass, roles: ['owner', 'manager'] },
  { href: '/operator-dashboard', label: 'Operator Hub', icon: Gauge, roles: ['owner', 'manager', 'operator'] },
  { href: '/fields', label: 'Fields', icon: MapPin, roles: ['owner', 'manager', 'staff'] },
  { href: '/operators', label: 'Operators', icon: HardHat, roles: ['owner', 'manager', 'staff'] },
  { href: '/operator-pay', label: 'Operator Pay', icon: Wallet, roles: ['owner', 'manager', 'staff'] },
  { href: '/subsidies', label: 'Subsidies', icon: Landmark, roles: ['owner', 'staff'] },
  { href: '/rates-travel', label: 'Rates & Travel', icon: Route, roles: ['owner', 'manager'] },
  { href: '/jobs', label: 'Jobs', icon: ClipboardCheck, roles: ['owner', 'manager', 'staff', 'operator'] },
  { href: '/fuel', label: 'Fuel Logs', icon: Fuel, roles: ['owner', 'manager', 'staff', 'operator'] },
  { href: '/maintenance', label: 'Maintenance', icon: Wrench, roles: ['owner', 'manager', 'staff'] },
  { href: '/tools', label: 'Small Tools', icon: Hammer, roles: ['owner', 'manager', 'staff'] },
  { href: '/inventory', label: 'Spare Parts', icon: Package, roles: ['owner', 'manager', 'staff'] },
  { href: '/users', label: 'Users & Roles', icon: ShieldCheck, roles: ['owner'] },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, isManager, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [alertCount, setAlertCount] = useState(0);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isManager) return;
    let active = true;
    apiRequest<unknown[]>('/api/alerts/maintenance')
      .then((res) => {
        if (active) setAlertCount(Array.isArray(res) ? res.length : 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isManager, pathname]);

  const items = NAV_ITEMS.filter((item) => user && item.roles.includes(user.role));
  const primaryItems = items.filter((item) => item.primary);
  const secondaryItems = items.filter((item) => !item.primary);

  return (
    <div className="min-h-screen bg-[#0c1116] text-white">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 space-y-5">
        {/* Top Obsidian Bar with Floating White Pill Nav */}
        <header className="no-print flex items-center justify-between gap-3">
          {/* Left: Brand */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="xl:hidden w-9 h-9 rounded-full bg-[#181f26] border border-white/10 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <Link
              href={isManager ? '/dashboard' : '/bookings'}
              className="flex items-center gap-2.5"
            >
              <span className="w-9 h-9 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center">
                <Sprout className="w-5 h-5 text-[#a3e635]" />
              </span>
              <span className="font-semibold tracking-tight text-[15px] text-white hidden sm:inline">
                dharti agri
              </span>
            </Link>
          </div>

          {/* Center: Floating White Pill Primary Nav + Dark Icon Pills */}
          <nav
            aria-label="Primary navigation"
            className="hidden xl:flex flex-1 items-center justify-center gap-1.5 min-w-0 overflow-x-auto px-1"
          >
            <div className="flex items-center bg-white rounded-full p-1 shadow-lg shrink-0">
              {primaryItems.map((item) => {
                const active = pathname === item.href || pathname.startsWith(item.href + '/');
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-1.5 px-2.5 min-[88rem]:px-3.5 py-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap transition-all ${
                      active
                        ? 'bg-[#a3e635] text-[#0c1116] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {active && <span className="w-1.5 h-1.5 rounded-full bg-[#0c1116]" />}
                    {item.label}
                  </Link>
                );
              })}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {secondaryItems.map((item) => {
                const active = pathname === item.href || pathname.startsWith(item.href + '/');
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={item.label}
                    aria-label={item.label}
                    className={`relative w-8 h-8 rounded-full border shrink-0 flex items-center justify-center transition-all ${
                      active
                        ? 'bg-[#a3e635] border-[#a3e635] text-[#0c1116]'
                        : 'bg-[#181f26] border-white/10 text-slate-300 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.href === '/maintenance' && alertCount > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 border-2 border-[#0c1116]" />
                    )}
                  </Link>
                );
              })}
            </div>
          </nav>

          {/* Right: Customer Portal, Alerts, User & Sign out */}
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/customer"
              title="Open Customer Portal"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#181f26] border border-white/10 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#a3e635]" />
              <span className="xl:hidden min-[88rem]:inline">Customer</span>
            </Link>
            {isManager && (
              <Link
                href="/maintenance"
                title="Alerts"
                className="relative w-9 h-9 rounded-full bg-[#181f26] border border-white/10 flex items-center justify-center text-slate-300 hover:text-white"
              >
                <Bell className="w-4 h-4" />
                {alertCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#a3e635]" />
                )}
              </Link>
            )}
            <div
              title={`${user?.name} (${user?.role})`}
              className="w-9 h-9 rounded-full bg-[#a3e635] text-[#0c1116] text-xs font-bold flex items-center justify-center shrink-0"
            >
              {user?.name?.slice(0, 2).toUpperCase() || 'DA'}
            </div>
            <button
              type="button"
              onClick={logout}
              title="Sign out"
              aria-label="Sign out"
              className="w-9 h-9 rounded-full bg-[#181f26] border border-white/10 flex items-center justify-center text-slate-300 hover:text-rose-300 hover:border-rose-400/40 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Mobile / Tablet Slide-over Navigation */}
        {drawerOpen && (
          <div className="no-print fixed inset-0 z-50 xl:hidden flex">
            <div
              className="fixed inset-0 bg-black/70 backdrop-blur-xs"
              onClick={() => setDrawerOpen(false)}
            />
            <aside className="relative w-72 max-w-[84vw] h-full bg-[#0c1116] border-r border-white/10 p-4 flex flex-col">
              <div className="flex items-center justify-between pb-4 border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center">
                    <Sprout className="w-5 h-5 text-[#a3e635]" />
                  </span>
                  <div className="leading-tight">
                    <p className="font-semibold text-sm text-white">dharti agri</p>
                    <p className="text-[11px] text-slate-400 capitalize">{user?.role} workspace</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto py-4 space-y-1">
                {items.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(item.href + '/');
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[#a3e635] text-[#0c1116] font-semibold'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="flex-1 truncate">{item.label}</span>
                    </Link>
                  );
                })}
                <div className="pt-3 mt-3 border-t border-white/10">
                  <Link
                    href="/customer"
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm font-medium text-[#a3e635] hover:bg-white/10"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" />
                    Customer Portal
                  </Link>
                </div>
              </nav>
            </aside>
          </div>
        )}

        {/* High-Contrast Rounded White Bottom Sheet wrapping every page */}
        <main className="bg-white text-slate-900 rounded-[32px] p-4 sm:p-7 lg:p-8 shadow-2xl min-h-[calc(100vh-110px)]">
          {children}
        </main>
      </div>
    </div>
  );
}
