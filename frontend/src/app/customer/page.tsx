'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Sprout,
  Tractor,
  CalendarPlus,
  ClipboardList,
  ReceiptText,
  Phone,
  LogOut,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  Plus,
  Search,
  Bell,
  UserPlus,
  MapPin,
  Clock,
  Sparkles,
} from 'lucide-react';
import { ChatAssistant } from '@/components/ChatAssistant';
import { API_BASE_URL } from '@/lib/api';

type Tab = 'catalog' | 'book' | 'bookings' | 'bills';

interface ServiceItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  billingUnit: string;
  rateAmount: number | string;
  depositAmount: number | string;
}

interface EquipmentItem {
  id: string;
  equipmentCode: string;
  name: string;
  brand: string | null;
  modelName: string | null;
  status: string;
  categoryName: string;
  isSmallTool: boolean;
}

interface VillageItem {
  id: string;
  name: string;
  district: string;
  state: string;
  bighaToAcreFactor: number | string;
}

interface CustomerFarmer {
  id: string;
  farmerCode: string;
  fullName: string;
  mobileNumber: string;
  preferredLanguage: string;
  outstandingBalance: number | string;
  villageId: string;
  villageName: string;
  district: string;
}

interface CustomerField {
  id: string;
  fieldCode: string;
  name: string;
  areaAcres: number | string;
  cropType: string;
  villageId: string;
}

interface CustomerBooking {
  id: string;
  bookingCode: string;
  requiredDate: string;
  preferredStartTime: string;
  preferredEndTime: string;
  fieldAreaAcres: number | string;
  cropType: string;
  billingUnit: string;
  agreedRate: number | string;
  status: string;
  fieldName: string;
  serviceName: string;
  equipmentName: string | null;
}

interface CustomerInvoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  sourceType: string;
  status: string;
  totalAmount: number | string;
  amountPaid: number | string;
  outstandingBalance: number | string;
}

const STORAGE_MOBILE = 'agritech_customer_mobile';

function fmtRupees(val: number | string | null | undefined) {
  const n = Number(val ?? 0);
  return `₹${(Number.isFinite(n) ? n : 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function fmtDate(val: string | null | undefined) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
}

async function customerFetch<T>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts?.headers || {}) },
    cache: 'no-store',
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(json?.message || json?.error || `Request failed (${res.status})`);
  }
  return json.data as T;
}

export default function CustomerPortalPage() {
  const [tab, setTab] = useState<Tab>('catalog');
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [equipment, setEquipment] = useState<EquipmentItem[]>([]);
  const [villages, setVillages] = useState<VillageItem[]>([]);
  const [catalogError, setCatalogError] = useState('');
  const [search, setSearch] = useState('');

  // Selected items for Obsidian split-view detail cards
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');

  // Customer session (lookup by mobile)
  const [mobileInput, setMobileInput] = useState('');
  const [farmer, setFarmer] = useState<CustomerFarmer | null>(null);
  const [fields, setFields] = useState<CustomerField[]>([]);
  const [bookings, setBookings] = useState<CustomerBooking[]>([]);
  const [invoices, setInvoices] = useState<CustomerInvoice[]>([]);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [showRegister, setShowRegister] = useState(false);

  // Registration form
  const [regName, setRegName] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regVillageId, setRegVillageId] = useState('');
  const [regFieldName, setRegFieldName] = useState('');
  const [regArea, setRegArea] = useState('');
  const [regUnit, setRegUnit] = useState<'ACRE' | 'BIGHA'>('ACRE');
  const [regSaving, setRegSaving] = useState(false);

  // Booking request form
  const [bkServiceId, setBkServiceId] = useState('');
  const [bkFieldId, setBkFieldId] = useState('');
  const [bkEquipmentId, setBkEquipmentId] = useState('');
  const [bkDate, setBkDate] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [bkTime, setBkTime] = useState('09:00');
  const [bkDuration, setBkDuration] = useState('120');
  const [bkMachinery, setBkMachinery] = useState('Tractor');
  const [bkNotes, setBkNotes] = useState('');
  const [bkSaving, setBkSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add field inline form
  const [showAddField, setShowAddField] = useState(false);
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldArea, setNewFieldArea] = useState('2');
  const [newFieldUnit, setNewFieldUnit] = useState<'ACRE' | 'BIGHA'>('ACRE');
  const [newFieldSaving, setNewFieldSaving] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError('');
    try {
      const data = await customerFetch<{
        services: ServiceItem[];
        equipment: EquipmentItem[];
        villages: VillageItem[];
      }>('/api/customer/catalog');
      setServices(data.services || []);
      setEquipment(data.equipment || []);
      setVillages(data.villages || []);
      if (data.services?.[0]) {
        setBkServiceId((prev) => prev || data.services[0].id);
        setSelectedServiceId((prev) => prev || data.services[0].id);
      }
      if (data.villages?.[0]) setRegVillageId((prev) => prev || data.villages[0].id);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Unable to load equipment catalog');
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  const lookupByMobile = useCallback(async (mobile: string, silent = false) => {
    const clean = mobile.trim();
    if (!clean) return;
    setLookupLoading(true);
    if (!silent) setAuthError('');
    try {
      const data = await customerFetch<{
        farmer: CustomerFarmer;
        fields: CustomerField[];
        bookings: CustomerBooking[];
        invoices: CustomerInvoice[];
      }>('/api/customer/lookup', {
        method: 'POST',
        body: JSON.stringify({ mobileNumber: clean }),
      });
      setFarmer(data.farmer);
      setFields(data.fields || []);
      setBookings(data.bookings || []);
      setInvoices(data.invoices || []);
      setBkFieldId(data.fields?.[0]?.id || '');
      if (data.bookings?.[0]) setSelectedBookingId(data.bookings[0].id);
      if (data.invoices?.[0]) setSelectedInvoiceId(data.invoices[0].id);
      setShowRegister(false);
      window.localStorage.setItem(STORAGE_MOBILE, clean);
    } catch (err) {
      if (!silent) {
        setAuthError(err instanceof Error ? err.message : 'Farmer lookup failed');
        setRegMobile(clean);
      }
    } finally {
      setLookupLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_MOBILE) : null;
    if (saved) {
      setMobileInput(saved);
      lookupByMobile(saved, true);
    }
  }, [loadCatalog, lookupByMobile]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setRegSaving(true);
    try {
      await customerFetch('/api/customer/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: regName.trim(),
          mobileNumber: regMobile.trim(),
          villageId: regVillageId,
          fieldName: regFieldName.trim() || undefined,
          areaValue: regArea ? Number(regArea) : undefined,
          areaUnit: regUnit,
          cropType: 'WHEAT',
        }),
      });
      setBanner({ type: 'success', text: 'Farmer account registered! Loading your portal...' });
      await lookupByMobile(regMobile.trim());
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setRegSaving(false);
    }
  };

  const handleAddField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!farmer) return;
    if (!newFieldName.trim() || Number(newFieldArea) <= 0) {
      setBanner({ type: 'error', text: 'Enter a valid field name and area.' });
      return;
    }
    setBanner(null);
    setNewFieldSaving(true);
    try {
      const created = await customerFetch<{ id: string; name: string }>('/api/customer/fields', {
        method: 'POST',
        body: JSON.stringify({
          farmerId: farmer.id,
          villageId: farmer.villageId,
          name: newFieldName.trim(),
          areaValue: Number(newFieldArea),
          areaUnit: newFieldUnit,
        }),
      });
      await lookupByMobile(farmer.mobileNumber, true);
      setBkFieldId(created.id);
      setNewFieldName('');
      setNewFieldArea('2');
      setShowAddField(false);
      setBanner({ type: 'success', text: `Field "${created.name}" registered and selected.` });
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Failed to register field' });
    } finally {
      setNewFieldSaving(false);
    }
  };

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!farmer) {
      setBanner({ type: 'error', text: 'Enter your mobile number or register first to submit a booking.' });
      setTab('bookings');
      return;
    }
    if (!bkFieldId) {
      setBanner({ type: 'error', text: 'Add a registered field via our office before booking.' });
      return;
    }
    setBanner(null);
    setBkSaving(true);
    try {
      const selectedField = fields.find((f) => f.id === bkFieldId);
      const notesWithMachinery = [
        bkMachinery ? `Machinery: ${bkMachinery}` : '',
        bkNotes.trim(),
      ]
        .filter(Boolean)
        .join(' | ');
      const created = await customerFetch<{ bookingCode: string }>('/api/customer/bookings', {
        method: 'POST',
        body: JSON.stringify({
          farmerId: farmer.id,
          fieldId: bkFieldId,
          rentalServiceId: bkServiceId,
          requestedEquipmentId: bkEquipmentId || undefined,
          requiredDate: bkDate,
          preferredStartTime: bkTime,
          estimatedDurationMins: Number(bkDuration) || 120,
          cropType: selectedField?.cropType || 'OTHERS',
          specialInstructions: notesWithMachinery || undefined,
        }),
      });
      setBkNotes('');
      setBanner({
        type: 'success',
        text: `Booking ${created.bookingCode} submitted! Our team will confirm it shortly.`,
      });
      await lookupByMobile(farmer.mobileNumber, true);
      setTab('bookings');
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Failed to submit booking' });
    } finally {
      setBkSaving(false);
    }
  };

  const handleSignOut = () => {
    setFarmer(null);
    setFields([]);
    setBookings([]);
    setInvoices([]);
    setMobileInput('');
    window.localStorage.removeItem(STORAGE_MOBILE);
  };

  const totalDue = invoices.reduce((sum, i) => sum + Number(i.outstandingBalance || 0), 0);
  const availableEq = equipment.filter((e) => e.status.toUpperCase() === 'AVAILABLE').length;
  const pendingBookings = bookings.filter((b) => b.status.toUpperCase() === 'PENDING').length;

  const filteredServices = services.filter((s) =>
    `${s.name} ${s.code} ${s.billingUnit}`.toLowerCase().includes(search.toLowerCase()),
  );
  const selectedService =
    filteredServices.find((s) => s.id === selectedServiceId) || filteredServices[0] || services[0];

  const filteredBookings = bookings.filter((b) =>
    `${b.bookingCode} ${b.serviceName} ${b.fieldName} ${b.status}`.toLowerCase().includes(search.toLowerCase()),
  );
  const selectedBooking =
    filteredBookings.find((b) => b.id === selectedBookingId) || filteredBookings[0] || bookings[0];

  const filteredInvoices = invoices.filter((i) =>
    `${i.invoiceNumber} ${i.status}`.toLowerCase().includes(search.toLowerCase()),
  );
  const selectedInvoice =
    filteredInvoices.find((i) => i.id === selectedInvoiceId) || filteredInvoices[0] || invoices[0];

  const pageTitle =
    tab === 'catalog'
      ? 'Equipment & Rates'
      : tab === 'book'
        ? 'Book Equipment'
        : tab === 'bookings'
          ? 'My Bookings'
          : 'Invoices & Khata';

  return (
    <div className="min-h-screen bg-[#0c1116] text-white font-sans antialiased">
      <div className="max-w-[1380px] mx-auto px-4 sm:px-6 pt-4 pb-24 space-y-5">
        {/* Top Obsidian Bar with Floating White Pill Navigation */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center">
              <Sprout className="w-5 h-5 text-[#a3e635]" />
            </div>
            <span className="font-semibold tracking-tight text-[15px] text-white hidden sm:inline">
              dharti agri
            </span>
          </div>

          <nav
            aria-label="Customer portal navigation"
            className="flex items-center bg-white rounded-full p-1 shadow-lg overflow-x-auto max-w-full"
          >
            {(
              [
                { id: 'catalog', label: 'Catalog' },
                { id: 'book', label: 'Book Now' },
                { id: 'bookings', label: 'Bookings' },
                { id: 'bills', label: 'Invoices' },
              ] as const
            ).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs sm:text-[13px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    active
                      ? 'bg-[#a3e635] text-[#0c1116] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {active ? <span className="w-1.5 h-1.5 rounded-full bg-[#0c1116]" /> : null}
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTab('bookings')}
              className="hidden sm:flex w-9 h-9 rounded-full bg-[#181f26] border border-white/10 items-center justify-center text-slate-300 hover:text-white cursor-pointer"
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
            </button>
            <Link
              href="/login"
              className="px-3.5 py-2 rounded-full bg-[#181f26] border border-white/10 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              Staff
            </Link>
            {farmer ? (
              <button
                type="button"
                onClick={handleSignOut}
                title={`${farmer.fullName} · Switch account`}
                className="w-9 h-9 rounded-full bg-[#a3e635] text-[#0c1116] text-xs font-bold flex items-center justify-center cursor-pointer"
              >
                {getInitials(farmer.fullName)}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setTab('bookings')}
                title="Sign in with mobile"
                className="w-9 h-9 rounded-full bg-white text-[#0c1116] text-xs font-bold flex items-center justify-center cursor-pointer"
              >
                <Phone className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Page Title Row */}
        <div className="flex items-center justify-between gap-4 pt-1">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-full bg-[#181f26] border border-white/10 flex items-center justify-center text-slate-300">
              <Sparkles className="w-4 h-4 text-[#a3e635]" />
            </span>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {pageTitle}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setTab('book')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-white/15 bg-[#181f26] hover:bg-white/10 text-xs sm:text-sm font-medium text-white transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Request booking</span>
          </button>
        </div>

        {/* Toast / Status Banner */}
        {banner ? (
          <div
            className={`rounded-2xl px-4 py-3 text-sm flex items-center justify-between gap-3 border ${
              banner.type === 'success'
                ? 'bg-[#a3e635]/15 border-[#a3e635]/40 text-[#d9f99d]'
                : 'bg-rose-500/15 border-rose-500/30 text-rose-200'
            }`}
          >
            <span className="flex items-center gap-2">
              {banner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-[#a3e635] shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              {banner.text}
            </span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-xs underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {/* Dark Hero Bento Row */}
        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 bg-[#151b22] border border-white/[0.06] rounded-[28px] p-5 sm:p-6 flex flex-col justify-between gap-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div>
                <p className="text-xs text-slate-400">Outstanding dues</p>
                <p className="text-2xl sm:text-3xl font-semibold tabular-nums mt-1 tracking-tight">
                  {farmer ? fmtRupees(totalDue || farmer.outstandingBalance) : '₹0'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Active bookings</p>
                <p className="text-2xl sm:text-3xl font-semibold tabular-nums mt-1 tracking-tight">
                  {farmer ? bookings.length : 0}{' '}
                  <span className="text-sm font-normal text-slate-400">requests</span>
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Registered fields</p>
                <p className="text-2xl sm:text-3xl font-semibold tabular-nums mt-1 tracking-tight">
                  {farmer ? fields.length : 0}{' '}
                  <span className="text-sm font-normal text-slate-400">plots</span>
                </p>
              </div>
            </div>

            {/* Lime Striped Progress Timeline */}
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: 'Available Fleet', ratio: equipment.length ? Math.round((availableEq / equipment.length) * 100) : 70 },
                { label: 'Pending Confirm', ratio: bookings.length ? Math.min(100, Math.round((pendingBookings / bookings.length) * 100)) : 25 },
                { label: 'Ready Services', ratio: services.length ? 92 : 40 },
              ].map((seg) => (
                <div key={seg.label} className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="truncate">{seg.label}</span>
                    <span className="text-slate-300 font-medium">{seg.ratio}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-white/[0.06] overflow-hidden p-0.5">
                    <div
                      className="h-full rounded-full bg-[#a3e635] transition-all"
                      style={{ width: `${Math.max(10, seg.ratio)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-4 bg-[#151b22] border border-white/[0.06] rounded-[28px] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-slate-400">Fleet Ready Now</p>
                <div className="flex items-center gap-2.5 mt-1">
                  <p className="text-3xl font-semibold tabular-nums">
                    {availableEq}
                    <span className="text-sm font-normal text-slate-400"> / {equipment.length}</span>
                  </p>
                  <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] text-slate-300">
                    Live
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTab('catalog')}
                className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
                aria-label="Open catalog"
              >
                <ArrowUpRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-[#1d252e] p-3 flex flex-col justify-between min-h-[76px]">
                <span className="text-[11px] text-slate-400">{services.length} types</span>
                <span className="text-xs font-semibold">Services</span>
              </div>
              <div className="rounded-2xl bg-[#a3e635] text-[#0c1116] p-3 flex flex-col justify-between min-h-[76px]">
                <span className="text-[11px] font-medium opacity-80">{availableEq} free</span>
                <span className="text-xs font-bold">Tractors</span>
              </div>
              <div className="rounded-2xl bg-[#1d252e] p-3 flex flex-col justify-between min-h-[76px]">
                <span className="text-[11px] text-slate-400">{villages.length} areas</span>
                <span className="text-xs font-semibold">Villages</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setTab('book')}
              className="w-full py-2.5 rounded-full bg-white hover:bg-slate-100 text-[#0c1116] text-xs font-semibold transition-colors cursor-pointer"
            >
              Book now
            </button>
          </div>
        </div>

        {/* Sleek Dark Active Filters Bar */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-400 mr-1">
            <span>Quick search</span>
            <span className="w-5 h-5 rounded-full bg-white text-[#0c1116] font-bold text-[10px] flex items-center justify-center">
              {tab === 'catalog' ? services.length : tab === 'bookings' ? bookings.length : invoices.length}
            </span>
          </div>
          <label className="relative flex-1 min-w-[200px] max-w-sm">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search machine, booking #, or invoice..."
              className="w-full rounded-full bg-[#181f26] border border-white/10 pl-4 pr-9 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#a3e635]"
            />
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          </label>
          {farmer ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#181f26] border border-white/10 text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              {farmer.fullName}
            </button>
          ) : null}
        </div>

        {/* High-Contrast Rounded White Bottom Sheet */}
        <section className="relative bg-white text-slate-900 rounded-[32px] pt-7 px-4 sm:px-7 pb-7 shadow-2xl">

          {/* CATALOG SPLIT VIEW */}
          {tab === 'catalog' ? (
            loadingCatalog ? (
              <div className="py-12 flex items-center justify-center gap-2 text-slate-500 text-sm">
                <Loader2 className="w-5 h-5 animate-spin text-[#0c1116]" />
                Loading live catalog from Neon Postgres...
              </div>
            ) : catalogError ? (
              <div className="p-6 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
                {catalogError}
              </div>
            ) : (
              <div className="grid lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5 space-y-2">
                  <h2 className="text-base font-semibold text-slate-900 mb-3">
                    Available Services
                  </h2>
                  {filteredServices.map((s) => {
                    const isSel = selectedService?.id === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedServiceId(s.id)}
                        className={`w-full flex items-center gap-3 px-4 py-3 rounded-full text-left transition-all cursor-pointer ${
                          isSel
                            ? 'bg-[#0c1116] text-white shadow-md'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-900'
                        }`}
                      >
                        <span
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                            isSel ? 'bg-[#a3e635] text-[#0c1116]' : 'bg-white text-slate-700 border border-slate-200'
                          }`}
                        >
                          <Tractor className="w-4 h-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <strong className="block text-sm font-semibold truncate">{s.name}</strong>
                          <small className={`text-xs ${isSel ? 'text-slate-400' : 'text-slate-500'}`}>
                            Per {s.billingUnit.toLowerCase()}
                          </small>
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${isSel ? 'bg-white text-[#0c1116]' : 'bg-white border border-slate-200 text-slate-600'}`}>
                          {s.billingUnit}
                        </span>
                        <span className="text-sm font-semibold tabular-nums">
                          {fmtRupees(s.rateAmount)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedService ? (
                  <div className="lg:col-span-7 bg-[#151b22] text-white rounded-[26px] p-5 sm:p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="text-xs text-slate-400">Service details</p>
                        <div className="flex items-center gap-2.5 mt-1">
                          <h3 className="text-xl font-semibold">{selectedService.name}</h3>
                          <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-xs text-slate-300">
                            {selectedService.code}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-400">Standard rate</p>
                        <p className="text-2xl font-semibold tabular-nums text-[#a3e635]">
                          {fmtRupees(selectedService.rateAmount)}
                          <span className="text-xs font-normal text-slate-400">
                            /{selectedService.billingUnit.toLowerCase()}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <div className="rounded-2xl bg-[#1d252e] p-4">
                        <p className="text-lg font-semibold">{selectedService.billingUnit}</p>
                        <p className="text-[11px] text-slate-400 mt-1">Billing Unit</p>
                      </div>
                      <div className="rounded-2xl bg-[#1d252e] p-4">
                        <p className="text-lg font-semibold">{fmtRupees(selectedService.depositAmount)}</p>
                        <p className="text-[11px] text-slate-400 mt-1">Deposit</p>
                      </div>
                      <div className="rounded-2xl bg-[#1d252e] p-4 col-span-2 sm:col-span-1">
                        <p className="text-lg font-semibold">{availableEq} units</p>
                        <p className="text-[11px] text-slate-400 mt-1">Fleet Free</p>
                      </div>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">
                      {selectedService.description ||
                        'Book directly with verified operators, meter-based billing, and transparent digital invoices.'}
                    </p>

                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10">
                      <div className="text-xs text-slate-400">
                        <span className="block">Rate locked on confirmation</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setBkServiceId(selectedService.id);
                          setTab('book');
                        }}
                        className="px-5 py-2.5 rounded-full bg-[#a3e635] hover:bg-[#bef264] text-[#0c1116] text-xs font-bold transition-colors cursor-pointer"
                      >
                        Request booking
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            )
          ) : null}

          {/* AUTH CARD (for Book / Bookings / Bills when not signed in) */}
          {tab !== 'catalog' && !farmer ? (
            <div className="max-w-lg mx-auto bg-[#151b22] text-white rounded-[26px] p-6 sm:p-7 space-y-5">
              <div>
                <h2 className="text-xl font-semibold">
                  {showRegister ? 'New Farmer Registration' : 'Enter Your Mobile Number'}
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  {showRegister
                    ? 'Create your profile in Neon Postgres to book machines & track bills.'
                    : 'Access your registered fields, bookings, and invoice khata.'}
                </p>
              </div>
              {authError ? (
                <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-200">
                  {authError}
                </div>
              ) : null}
              {!showRegister ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    lookupByMobile(mobileInput);
                  }}
                  className="space-y-4"
                >
                  <input
                    type="tel"
                    required
                    value={mobileInput}
                    onChange={(e) => setMobileInput(e.target.value)}
                    placeholder="Mobile number (e.g. 9876543210)"
                    className="w-full rounded-full bg-[#1d252e] border border-white/10 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#a3e635]"
                  />
                  <div className="flex gap-2.5">
                    <button
                      type="submit"
                      disabled={lookupLoading}
                      className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-full bg-[#a3e635] text-[#0c1116] text-sm font-bold cursor-pointer"
                    >
                      {lookupLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                      Continue
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowRegister(true);
                        setAuthError('');
                        setRegMobile(mobileInput);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white/10 text-white text-sm font-medium cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" /> Register
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleRegister} className="space-y-3">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="Full Name"
                      className="rounded-xl bg-[#1d252e] border border-white/10 px-3.5 py-2.5 text-sm text-white"
                    />
                    <input
                      required
                      type="tel"
                      minLength={10}
                      value={regMobile}
                      onChange={(e) => setRegMobile(e.target.value)}
                      placeholder="Mobile Number"
                      className="rounded-xl bg-[#1d252e] border border-white/10 px-3.5 py-2.5 text-sm text-white"
                    />
                    <select
                      required
                      value={regVillageId}
                      onChange={(e) => setRegVillageId(e.target.value)}
                      className="sm:col-span-2 rounded-xl bg-[#1d252e] border border-white/10 px-3.5 py-2.5 text-sm text-white"
                    >
                      {villages.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.district})
                        </option>
                      ))}
                    </select>
                    <input
                      value={regFieldName}
                      onChange={(e) => setRegFieldName(e.target.value)}
                      placeholder="First Field Name"
                      className="rounded-xl bg-[#1d252e] border border-white/10 px-3.5 py-2.5 text-sm text-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="0.1"
                        step="0.1"
                        value={regArea}
                        onChange={(e) => setRegArea(e.target.value)}
                        placeholder="Area"
                        className="rounded-xl bg-[#1d252e] border border-white/10 px-3 py-2.5 text-sm text-white"
                      />
                      <select
                        value={regUnit}
                        onChange={(e) => setRegUnit(e.target.value as 'ACRE' | 'BIGHA')}
                        className="rounded-xl bg-[#1d252e] border border-white/10 px-2 py-2.5 text-sm text-white"
                      >
                        <option value="ACRE">Acre</option>
                        <option value="BIGHA">Bigha</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex gap-2.5 pt-2">
                    <button
                      type="submit"
                      disabled={regSaving}
                      className="flex-1 py-2.5 rounded-full bg-[#a3e635] text-[#0c1116] text-sm font-bold cursor-pointer"
                    >
                      {regSaving ? 'Saving...' : 'Create Account'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRegister(false)}
                      className="px-4 py-2.5 rounded-full bg-white/10 text-sm cursor-pointer"
                    >
                      Back
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : null}

          {/* BOOK NOW */}
          {tab === 'book' && farmer ? (
            <div className="max-w-2xl mx-auto bg-[#151b22] text-white rounded-[26px] p-6 sm:p-7">
              <h2 className="text-xl font-semibold">Request Equipment</h2>
              <p className="text-xs text-slate-400 mt-1 mb-5">
                {farmer.fullName} · {farmer.villageName} ({farmer.mobileNumber})
              </p>
              <form onSubmit={handleBook} className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-3.5">
                  <select
                    required
                    value={bkServiceId}
                    onChange={(e) => setBkServiceId(e.target.value)}
                    className="rounded-xl bg-[#1d252e] border border-white/10 px-3.5 py-2.5 text-sm text-white"
                  >
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({fmtRupees(s.rateAmount)}/{s.billingUnit.toLowerCase()})
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-col gap-1.5">
                    <select
                      required
                      value={bkFieldId}
                      onChange={(e) => setBkFieldId(e.target.value)}
                      className="rounded-xl bg-[#1d252e] border border-white/10 px-3.5 py-2.5 text-sm text-white"
                    >
                      {fields.length === 0 ? (
                        <option value="">No fields registered yet</option>
                      ) : (
                        fields.map((fld) => (
                          <option key={fld.id} value={fld.id}>
                            {fld.name} ({fld.areaAcres} ac)
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowAddField((v) => !v)}
                      className="inline-flex items-center gap-1 self-start text-xs font-medium text-[#a3e635] hover:text-[#bef264] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {showAddField ? 'Cancel' : 'Add Field'}
                    </button>
                  </div>
                  {showAddField && (
                    <div className="sm:col-span-2 rounded-2xl bg-[#1d252e] border border-[#a3e635]/30 p-4 space-y-3">
                      <p className="text-xs font-semibold text-[#a3e635]">Register a New Field</p>
                      <div className="grid sm:grid-cols-3 gap-2.5">
                        <input
                          value={newFieldName}
                          onChange={(e) => setNewFieldName(e.target.value)}
                          placeholder="Field Name (e.g. North Plot)"
                          className="rounded-xl bg-[#151b22] border border-white/10 px-3 py-2 text-sm text-white placeholder:text-slate-500"
                        />
                        <input
                          type="number"
                          min="0.1"
                          step="0.1"
                          value={newFieldArea}
                          onChange={(e) => setNewFieldArea(e.target.value)}
                          placeholder="Area"
                          className="rounded-xl bg-[#151b22] border border-white/10 px-3 py-2 text-sm text-white"
                        />
                        <select
                          value={newFieldUnit}
                          onChange={(e) => setNewFieldUnit(e.target.value as 'ACRE' | 'BIGHA')}
                          className="rounded-xl bg-[#151b22] border border-white/10 px-3 py-2 text-sm text-white"
                        >
                          <option value="ACRE">Acre</option>
                          <option value="BIGHA">Bigha</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddField}
                        disabled={newFieldSaving}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#a3e635] hover:bg-[#bef264] text-[#0c1116] text-xs font-bold cursor-pointer"
                      >
                        {newFieldSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                        {newFieldSaving ? 'Saving...' : 'Save Field'}
                      </button>
                    </div>
                  )}
                  <select
                    value={bkEquipmentId}
                    onChange={(e) => setBkEquipmentId(e.target.value)}
                    className="rounded-xl bg-[#1d252e] border border-white/10 px-3.5 py-2.5 text-sm text-white"
                  >
                    <option value="">Any available machine</option>
                    {equipment.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.name} ({eq.categoryName})
                      </option>
                    ))}
                  </select>
                  <select
                    value={bkMachinery}
                    onChange={(e) => setBkMachinery(e.target.value)}
                    className="rounded-xl bg-[#1d252e] border border-white/10 px-3.5 py-2.5 text-sm text-white"
                  >
                    <option value="Tractor">Tractor</option>
                    <option value="Rotavator">Rotavator</option>
                    <option value="Cultivator">Cultivator</option>
                    <option value="Plough">Plough</option>
                    <option value="Seed Drill">Seed Drill</option>
                    <option value="Combine Harvester">Combine Harvester</option>
                    <option value="Thresher">Thresher</option>
                    <option value="Power Sprayer">Power Sprayer</option>
                    <option value="Laser Land Leveler">Laser Land Leveler</option>
                    <option value="Baler">Baler</option>
                    <option value="Trailer / Trolley">Trailer / Trolley</option>
                    <option value="Others">Others</option>
                  </select>
                  <input
                    required
                    type="date"
                    value={bkDate}
                    onChange={(e) => setBkDate(e.target.value)}
                    className="rounded-xl bg-[#1d252e] border border-white/10 px-3.5 py-2.5 text-sm text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      type="time"
                      value={bkTime}
                      onChange={(e) => setBkTime(e.target.value)}
                      className="rounded-xl bg-[#1d252e] border border-white/10 px-2.5 py-2.5 text-sm text-white"
                    />
                    <input
                      required
                      type="number"
                      min="30"
                      max="1440"
                      step="30"
                      value={bkDuration}
                      onChange={(e) => setBkDuration(e.target.value)}
                      className="rounded-xl bg-[#1d252e] border border-white/10 px-2.5 py-2.5 text-sm text-white"
                    />
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={bkNotes}
                  onChange={(e) => setBkNotes(e.target.value)}
                  placeholder="Optional instructions for the operator..."
                  className="w-full rounded-xl bg-[#1d252e] border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  disabled={bkSaving}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#a3e635] hover:bg-[#bef264] text-[#0c1116] text-sm font-bold cursor-pointer"
                >
                  {bkSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarPlus className="w-4 h-4" />}
                  Submit Booking Request
                </button>
              </form>
            </div>
          ) : null}

          {/* BOOKINGS SPLIT VIEW */}
          {tab === 'bookings' && farmer ? (
            bookings.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No bookings yet. Tap <strong>Book</strong> above to request equipment.
              </div>
            ) : (
              <div className="grid lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5 space-y-2">
                  <h2 className="text-base font-semibold text-slate-900 mb-3">
                    My Bookings ({filteredBookings.length})
                  </h2>
                  {filteredBookings.map((b) => {
                    const isSel = selectedBooking?.id === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setSelectedBookingId(b.id)}
                        className={`w-full flex items-center gap-3 px-4 py-3 rounded-full text-left transition-all cursor-pointer ${
                          isSel ? 'bg-[#0c1116] text-white shadow-md' : 'bg-slate-50 hover:bg-slate-100'
                        }`}
                      >
                        <span
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${
                            isSel ? 'bg-[#a3e635] text-[#0c1116]' : 'bg-white border border-slate-200 text-slate-700'
                          }`}
                        >
                          <ClipboardList className="w-4 h-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <strong className="block text-sm truncate">{b.bookingCode}</strong>
                          <small className={`text-xs ${isSel ? 'text-slate-400' : 'text-slate-500'}`}>
                            {fmtDate(b.requiredDate)} · {b.serviceName}
                          </small>
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                            isSel ? 'bg-white text-[#0c1116]' : 'bg-white border border-slate-200 text-slate-600'
                          }`}
                        >
                          {b.status}
                        </span>
                        <span className="text-sm font-semibold tabular-nums">{fmtRupees(b.agreedRate)}</span>
                      </button>
                    );
                  })}
                </div>

                {selectedBooking ? (
                  <div className="lg:col-span-7 bg-[#151b22] text-white rounded-[26px] p-5 sm:p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="text-xs text-slate-400">Booking details</p>
                        <div className="flex items-center gap-2.5 mt-1">
                          <h3 className="text-xl font-semibold"># {selectedBooking.bookingCode}</h3>
                          <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-xs text-slate-300">
                            {selectedBooking.status}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-400">Farmer</p>
                        <p className="text-sm font-semibold">{farmer.fullName}</p>
                        <p className="text-xs text-slate-400">{farmer.villageName}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <div className="rounded-2xl bg-[#1d252e] p-4">
                        <p className="text-sm font-semibold truncate">{selectedBooking.fieldName}</p>
                        <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> {selectedBooking.fieldAreaAcres} ac
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#1d252e] p-4">
                        <p className="text-sm font-semibold">{fmtDate(selectedBooking.requiredDate)}</p>
                        <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Date
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#1d252e] p-4">
                        <p className="text-sm font-semibold">{selectedBooking.cropType}</p>
                        <p className="text-[11px] text-slate-400 mt-1">Crop</p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-white/10">
                      <div>
                        <p className="text-xs text-slate-400">Agreed rate</p>
                        <p className="text-xl font-semibold text-[#a3e635]">
                          {fmtRupees(selectedBooking.agreedRate)}
                          <span className="text-xs text-slate-400 font-normal">
                            /{selectedBooking.billingUnit.toLowerCase()}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTab('book')}
                        className="px-5 py-2.5 rounded-full bg-[#a3e635] text-[#0c1116] text-xs font-bold cursor-pointer"
                      >
                        Book another
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            )
          ) : null}

          {/* INVOICES SPLIT VIEW */}
          {tab === 'bills' && farmer ? (
            invoices.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No invoices generated yet.
              </div>
            ) : (
              <div className="grid lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5 space-y-2">
                  <h2 className="text-base font-semibold text-slate-900 mb-3">
                    Invoices ({filteredInvoices.length})
                  </h2>
                  {filteredInvoices.map((inv) => {
                    const isSel = selectedInvoice?.id === inv.id;
                    return (
                      <button
                        key={inv.id}
                        type="button"
                        onClick={() => setSelectedInvoiceId(inv.id)}
                        className={`w-full flex items-center gap-3 px-4 py-3 rounded-full text-left transition-all cursor-pointer ${
                          isSel ? 'bg-[#0c1116] text-white shadow-md' : 'bg-slate-50 hover:bg-slate-100'
                        }`}
                      >
                        <span
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                            isSel ? 'bg-[#a3e635] text-[#0c1116]' : 'bg-white border border-slate-200 text-slate-700'
                          }`}
                        >
                          <ReceiptText className="w-4 h-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <strong className="block text-sm truncate"># {inv.invoiceNumber}</strong>
                          <small className={`text-xs ${isSel ? 'text-slate-400' : 'text-slate-500'}`}>
                            {fmtDate(inv.invoiceDate)}
                          </small>
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                            isSel ? 'bg-white text-[#0c1116]' : 'bg-white border border-slate-200 text-slate-600'
                          }`}
                        >
                          {inv.status}
                        </span>
                        <span className="text-sm font-semibold tabular-nums">
                          {fmtRupees(inv.totalAmount)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedInvoice ? (
                  <div className="lg:col-span-7 bg-[#151b22] text-white rounded-[26px] p-5 sm:p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="text-xs text-slate-400">Invoice details</p>
                        <div className="flex items-center gap-2.5 mt-1">
                          <h3 className="text-xl font-semibold"># {selectedInvoice.invoiceNumber}</h3>
                          <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-xs text-slate-300">
                            {selectedInvoice.status}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-400">Customer</p>
                        <p className="text-sm font-semibold">{farmer.fullName}</p>
                        <p className="text-xs text-slate-400">{farmer.farmerCode}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <div className="rounded-2xl bg-[#1d252e] p-4">
                        <p className="text-lg font-semibold tabular-nums">{fmtRupees(selectedInvoice.totalAmount)}</p>
                        <p className="text-[11px] text-slate-400 mt-1">Total</p>
                      </div>
                      <div className="rounded-2xl bg-[#1d252e] p-4">
                        <p className="text-lg font-semibold tabular-nums text-[#a3e635]">{fmtRupees(selectedInvoice.amountPaid)}</p>
                        <p className="text-[11px] text-slate-400 mt-1">Paid</p>
                      </div>
                      <div className="rounded-2xl bg-[#1d252e] p-4">
                        <p className="text-lg font-semibold tabular-nums">{fmtRupees(selectedInvoice.outstandingBalance)}</p>
                        <p className="text-[11px] text-slate-400 mt-1">Balance Due</p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-white/10">
                      <div className="text-xs text-slate-400">
                        Issued {fmtDate(selectedInvoice.invoiceDate)}
                      </div>
                      <span className="px-5 py-2.5 rounded-full bg-[#a3e635] text-[#0c1116] text-xs font-bold">
                        Pay at Office / UPI
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            )
          ) : null}
        </section>
      </div>
      <ChatAssistant />
    </div>
  );
}
