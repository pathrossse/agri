import { emitDataChanged } from './useLiveRefresh';

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'
).replace(/\/+$/, '');

const TOKEN_KEY = 'agritech_jwt_token';

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) {
    window.localStorage.setItem(TOKEN_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

type Row = Record<string, unknown>;

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  auth?: boolean;
}

interface Backend1Envelope<T> {
  success?: boolean;
  message?: string;
  data?: T;
  meta?: { total?: number; page?: number; limit?: number; totalPages?: number };
  error?: string;
  errors?: unknown;
}

// Role mapping from backend1 (UPPERCASE) to frontend UI roles
export function mapRole(role?: string): 'owner' | 'manager' | 'staff' | 'operator' {
  switch ((role || '').toUpperCase()) {
    case 'ADMIN':
    case 'OWNER':
      return 'owner';
    case 'MANAGER':
      return 'manager';
    case 'ACCOUNTANT':
    case 'STAFF':
      return 'staff';
    case 'OPERATOR':
      return 'operator';
    default:
      return 'staff';
  }
}

// Frontend UI role -> backend1 role
const BACKEND_ROLES: Record<string, string> = {
  owner: 'ADMIN',
  manager: 'MANAGER',
  staff: 'ACCOUNTANT',
  operator: 'OPERATOR',
};

function rupeesToPaise(val: unknown): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return String(Math.round(n * 100));
}

function mapUser(u: Row) {
  return {
    id: String(u.id ?? ''),
    name: String(u.fullName ?? u.name ?? u.username ?? 'User'),
    email: String(u.email ?? u.username ?? ''),
    username: String(u.username ?? ''),
    role: mapRole(String(u.role ?? u.roleName ?? 'staff')),
    active: u.isActive !== undefined ? Boolean(u.isActive) : true,
    operator_id: (u.operatorId as string | null) ?? null,
    created_at: u.createdAt ? String(u.createdAt) : undefined,
  };
}

function mapFarmer(f: Row) {
  const village = (f.village || {}) as Row;
  const outstanding = Number(f.outstandingBalance ?? f.outstanding_balance ?? 0);
  return {
    id: String(f.id ?? ''),
    name: String(f.fullName ?? f.name ?? ''),
    phone: String(f.mobileNumber ?? f.phone ?? ''),
    village: String(village.name ?? f.villageName ?? f.village ?? '—'),
    district: (village.district as string | null) ?? (f.district as string | null) ?? null,
    notes: (f.notes as string | null) ?? null,
    created_at: String(f.registrationDate ?? f.createdAt ?? new Date().toISOString()),
    field_count: Number(f.fieldsCount ?? f.field_count ?? 0),
    booking_count: Number(f.bookingsCount ?? f.booking_count ?? 0),
    total_billed_paise: rupeesToPaise(f.totalBilled ?? 0),
    total_paid_paise: rupeesToPaise(f.totalPaid ?? 0),
    outstanding_paise: rupeesToPaise(outstanding),
  };
}

function mapField(fld: Row) {
  const farmer = (fld.farmer || {}) as Row;
  const village = (fld.village || {}) as Row;
  return {
    id: String(fld.id ?? ''),
    farmer_id: String(fld.farmerId ?? farmer.id ?? ''),
    farmer_name: String(farmer.fullName ?? fld.farmerName ?? '—'),
    farmer_phone: String(farmer.mobileNumber ?? ''),
    name: String(fld.name ?? 'Field'),
    village: String(village.name ?? fld.villageName ?? '—'),
    crop: fld.cropType ? String(fld.cropType).toLowerCase() : null,
    area_acres: String(fld.areaAcres ?? fld.area_acres ?? 0),
    created_at: String(fld.createdAt ?? new Date().toISOString()),
  };
}

function mapBillingUnit(unit: unknown) {
  return String(unit ?? 'HOUR').toLowerCase() as 'hour' | 'acre' | 'day';
}

function mapEquipmentStatus(status: unknown): 'available' | 'maintenance' | 'retired' {
  switch (String(status ?? '').toUpperCase()) {
    case 'UNDER_MAINTENANCE':
    case 'MAINTENANCE':
      return 'maintenance';
    case 'OUT_OF_SERVICE':
    case 'RETIRED':
      return 'retired';
    default:
      return 'available';
  }
}

function mapEquipment(e: Row) {
  const category = (e.category || {}) as Row;
  const rawStatus = String(e.status ?? '').toUpperCase();
  const baseStatus = mapEquipmentStatus(rawStatus);
  const effectiveStatus = rawStatus === 'IN_USE' || rawStatus === 'RESERVED' ? 'rented' : baseStatus;
  return {
    id: String(e.id ?? ''),
    name: String(e.name ?? ''),
    category: String(category.name ?? 'Equipment'),
    category_id: String(category.id ?? ''),
    service_id: (e.rentalServiceId as string | null) ?? null,
    is_small_tool: Boolean(category.isSmallTool),
    registration_number: (e.registrationNumber as string | null) ?? null,
    status: baseStatus,
    effective_status: effectiveStatus,
    billing_unit: mapBillingUnit(e.billingUnit),
    rate_paise: rupeesToPaise(e.rateAmount),
    service_due_hours:
      e.nextServiceDueHours !== null && e.nextServiceDueHours !== undefined
        ? String(e.nextServiceDueHours)
        : null,
    engine_hours: String(e.hourMeterReading ?? 0),
    service_overdue: e.serviceStatus === 'OVERDUE',
    completed_jobs: Number(e.completedJobs ?? 0),
    total_fuel_cost_paise: rupeesToPaise(e.fuelCost),
    current_farmer_name: (e.currentFarmerName as string | null) ?? null,
    purchase_cost_paise: e.purchaseCost ? rupeesToPaise(e.purchaseCost) : null,
    created_at: String(e.createdAt ?? new Date().toISOString()),
  };
}

function mapTool(tool: Row, rental?: Row) {
  const farmer = (rental?.farmer || {}) as Row;
  return {
    id: String(tool.id ?? ''),
    name: String(tool.name ?? ''),
    description: (tool.notes as string | null) ?? null,
    available: !rental && tool.status === 'AVAILABLE',
    rate_paise: rupeesToPaise(rental?.daily_rate ?? tool.rateAmount),
    late_fee_per_day_paise: rupeesToPaise(rental?.late_fee_per_day),
    active_rental_id: rental ? String(rental.id) : null,
    borrower_name: (farmer.fullName as string | undefined) ?? null,
    borrower_phone: (farmer.mobileNumber as string | undefined) ?? null,
    checkout_at: rental ? String(rental.issue_date) : null,
    due_at: rental ? String(rental.expected_return_date) : null,
    active_deposit_paise: rental ? rupeesToPaise(rental.deposit_amount) : null,
    is_overdue: rental ? new Date(String(rental.expected_return_date)) < new Date() : false,
  };
}

function mapToolRental(r: Row) {
  const tool = (r.equipment || {}) as Row;
  const farmer = (r.farmer || {}) as Row;
  const lateMs = r.actual_return_date ? 0 : Date.now() - new Date(String(r.expected_return_date)).getTime();
  return {
    id: String(r.id ?? ''),
    tool_id: String(r.equipment_id ?? ''),
    tool_name: String(tool.name ?? ''),
    farmer_id: String(r.farmer_id ?? ''),
    farmer_name: String(farmer.fullName ?? ''),
    farmer_phone: String(farmer.mobileNumber ?? ''),
    farmer_village: String(farmer.villageName ?? ''),
    checkout_at: String(r.issue_date),
    due_at: String(r.expected_return_date),
    returned_at: (r.actual_return_date as string | null) ?? null,
    condition_out: (r.checkout_remarks as string | null) ?? null,
    condition_in: (r.return_remarks as string | null) ?? null,
    deposit_paise: rupeesToPaise(r.deposit_amount),
    late_fee_paise: rupeesToPaise(r.late_fee_amount),
    damage_fee_paise: rupeesToPaise(r.damage_charge),
    refund_paise: rupeesToPaise(r.refundable_balance),
    is_overdue: lateMs > 0,
    days_overdue: Math.max(0, Math.ceil(lateMs / 86400000)),
  };
}

function mapSparePart(p: Row) {
  return {
    id: String(p.id ?? ''),
    name: String(p.name ?? ''),
    quantity: Number(p.current_stock ?? 0),
    reorder_level: Number(p.min_stock_level ?? 0),
    category: (p.category as string | null) ?? null,
    unit: String(p.unit ?? 'PCS'),
    unit_cost_paise: rupeesToPaise(p.unit_cost),
    is_low_stock: Boolean(p.isLowStock),
  };
}

function mapOperator(o: Row) {
  return {
    id: String(o.id ?? ''),
    name: String(o.fullName ?? o.name ?? ''),
    phone: (o.mobileNumber as string | null) ?? null,
    active: o.employmentStatus === 'ACTIVE' && o.isAvailable !== false,
    user_id: (o.userId as string | null) ?? null,
    linked_user_email: null,
    active_bookings_count: Number(o.activeJobsCount ?? 0),
    completed_jobs_count: Number(o.completedJobsCount ?? 0),
    wage_type: String(o.wageType ?? 'MONTHLY_SALARY'),
    wage_rate_paise: rupeesToPaise(
      o.wageType === 'HOURLY' ? o.hourlyWage : o.wageType === 'DAILY' ? o.dailyWage : o.baseSalary,
    ),
    unpaid_hours: String(o.unpaidHours ?? 0),
    unpaid_wage_paise: rupeesToPaise(o.unpaidWage),
    unpaid_from: (o.unpaidFrom as string | null) ?? null,
    unpaid_to: (o.unpaidTo as string | null) ?? null,
    paid_until: (o.paidUntil as string | null) ?? null,
  };
}

function mapOperatorPayment(p: Row) {
  return {
    id: String(p.id ?? ''),
    code: String(p.payment_code ?? ''),
    operator_name: String(p.fullName ?? ''),
    period_start: String(p.period_start),
    period_end: String(p.period_end),
    hours: String(p.total_hours ?? 0),
    base_paise: rupeesToPaise(p.base_amount),
    bonus_paise: rupeesToPaise(p.bonus_amount),
    deduction_paise: rupeesToPaise(p.deduction_amount),
    net_paise: rupeesToPaise(p.net_amount),
    method: String(p.payment_method ?? '').toLowerCase(),
    reference: (p.transaction_ref as string | null) ?? null,
    status: String(p.status ?? '').toLowerCase(),
    paid_at: (p.paid_at as string | null) ?? null,
  };
}

function mapSubsidyClaim(c: Row) {
  const equipment = (c.equipment || {}) as Row;
  return {
    id: String(c.id ?? ''),
    code: String(c.claim_code ?? ''),
    equipment_name: String(equipment.name ?? ''),
    scheme_name: String(c.scheme_name ?? ''),
    eligibility_basis: String(c.eligibility_basis ?? ''),
    purchase_cost_paise: rupeesToPaise(c.purchase_cost),
    subsidy_percent: Number(c.subsidy_percent ?? 0),
    claim_paise: rupeesToPaise(c.claim_amount),
    received_paise: rupeesToPaise(c.amount_received),
    pending_paise: rupeesToPaise(c.pending_amount),
    application_ref: (c.application_ref as string | null) ?? null,
    application_date: (c.application_date as string | null) ?? null,
    approval_date: (c.approval_date as string | null) ?? null,
    status: String(c.status ?? 'DRAFT').toLowerCase(),
    remarks: (c.remarks as string | null) ?? null,
  };
}

// A booking is confirmed once a machine and operator are allocated, which also creates its job
function mapBookingStatus(b: Row): 'requested' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' {
  if (b.status === 'CANCELLED') return 'cancelled';
  if (b.status === 'COMPLETED') return 'completed';
  if (!b.jobId) return 'requested';
  return b.jobStatus === 'ASSIGNED' ? 'confirmed' : 'in_progress';
}

function mapBooking(b: Row) {
  const farmer = (b.farmer || {}) as Row;
  const field = (b.field || {}) as Row;
  const village = (b.village || {}) as Row;
  const service = (b.rentalService || {}) as Row;
  const status = mapBookingStatus(b);
  const equipmentStatus = mapEquipmentStatus(b.equipmentStatus);
  return {
    id: String(b.id ?? ''),
    code: String(b.bookingCode ?? ''),
    allocation_id: (b.allocationId as string | null) ?? null,
    job_id: (b.jobId as string | null) ?? null,
    farmer_id: String(farmer.id ?? ''),
    farmer_name: String(farmer.fullName ?? '—'),
    farmer_phone: String(farmer.mobileNumber ?? ''),
    farmer_village: String(village.name ?? '—'),
    field_id: (field.id as string | null) ?? null,
    field_name: (field.name as string | null) ?? null,
    field_crop: (b.cropType as string | null) ?? null,
    field_area_acres: String(b.fieldAreaAcres ?? ''),
    equipment_id: String(b.equipmentId ?? ''),
    equipment_name: String(b.equipmentName ?? service.name ?? 'Equipment'),
    equipment_category: String(b.categoryName ?? ''),
    equipment_status: equipmentStatus,
    operator_id: (b.operatorId as string | null) ?? null,
    operator_name: (b.operatorName as string | null) ?? null,
    start_at: String(b.scheduledStart ?? b.preferredStartTime),
    end_at: String(b.scheduledEnd ?? b.preferredEndTime),
    status,
    agreed_rate_paise: rupeesToPaise(b.agreedRate),
    agreed_billing_unit: mapBillingUnit(b.billingUnit),
    needs_rescheduling: ['ASSIGNED', 'IN_PROGRESS'].includes(String(b.jobStatus)) && equipmentStatus !== 'available',
    priority: Number(b.priorityScore ?? 0),
    notes: (b.specialInstructions as string | null) ?? null,
    created_at: String(b.createdAt ?? ''),
  };
}

function mapQueuedBooking(b: Row) {
  const priority = (b.priority || {}) as Row;
  return {
    id: String(b.id ?? ''),
    code: String(b.booking_code ?? ''),
    service_id: String(b.rental_service_id ?? ''),
    service_name: String(b.serviceName ?? ''),
    equipment_id: (b.requested_equipment_id as string | null) ?? null,
    operator_id: (b.preferred_operator_id as string | null) ?? null,
    farmer_name: String(b.farmerName ?? '—'),
    farmer_village: String(b.villageName ?? '—'),
    area_acres: String(Number(b.field_area_acres ?? 0)),
    start_at: String(b.preferred_start_time),
    end_at: String(b.preferred_end_time),
    score: Number(priority.score ?? 0),
    waiting_days: Number(priority.waitingDays ?? 0),
    points: {
      waiting: Number(priority.waiting ?? 0),
      small_farm: Number(priority.smallFarm ?? 0),
      group: Number(priority.group ?? 0),
    },
    group_name: (b.groupName as string | null) ?? null,
    override_reason: b.is_priority_overridden ? String(b.priority_override_reason ?? 'Changed by hand') : null,
  };
}

function mapScheduledSlot(a: Row) {
  return {
    id: String(a.id ?? ''),
    booking_code: String(a.bookingCode ?? ''),
    equipment_id: String(a.equipment_id ?? ''),
    operator_name: String(a.operatorName ?? '—'),
    farmer_name: String(a.farmerName ?? '—'),
    farmer_village: String(a.villageName ?? '—'),
    start_at: String(a.scheduled_start),
    end_at: String(a.scheduled_end),
    blocked_from: String(a.blocked_start),
    blocked_to: String(a.blocked_end),
    status: a.status === 'COMPLETED' ? 'completed' : a.jobStatus === 'ASSIGNED' ? 'confirmed' : 'in_progress',
  };
}

function mapJob(j: Row) {
  return {
    id: String(j.id ?? ''),
    code: String(j.job_code ?? ''),
    status: String(j.status ?? '').toLowerCase(),
    booking_code: String(j.bookingCode ?? ''),
    start_meter: (j.startHourMeter as string | null) ?? null,
    end_meter: (j.endHourMeter as string | null) ?? null,
    billable_hours: String(
      Math.max(0, Number(j.endHourMeter ?? 0) - Number(j.startHourMeter ?? 0) - Number(j.downtime_minutes ?? 0) / 60),
    ),
    area_acres: (j.completedAreaAcres as string | null) ?? null,
    downtime_hours: String(Number(j.downtime_minutes ?? 0) / 60),
    farmer_confirmed: j.status === 'COMPLETED',
    notes: (j.operator_remarks as string | null) ?? null,
    completed_at: (j.submitted_at as string | null) ?? null,
    farmer_name: String(j.farmerName ?? '—'),
    farmer_village: String(j.villageName ?? '—'),
    field_area_acres: (j.fieldAreaAcres as string | null) ?? null,
    equipment_id: String(j.equipment_id ?? ''),
    equipment_name: String(j.equipmentName ?? ''),
    equipment_meter: String(j.equipmentHourMeter ?? 0),
    equipment_status: mapEquipmentStatus(j.equipmentStatus),
    operator_name: String(j.operatorName ?? ''),
    start_at: (j.scheduledStart as string | null) ?? null,
    end_at: (j.scheduledEnd as string | null) ?? null,
    agreed_rate_paise: rupeesToPaise(j.agreedRate),
    agreed_billing_unit: mapBillingUnit(j.billingUnit),
    invoice_id: (j.invoiceId as string | null) ?? null,
    invoice_code: (j.invoiceNumber as string | null) ?? null,
    invoice_total_paise: j.invoiceId ? rupeesToPaise(j.invoiceTotal) : null,
  };
}

function mapFuelLog(f: Row) {
  return {
    id: String(f.id ?? ''),
    equipment_id: String(f.equipment_id ?? ''),
    equipment_name: String(f.equipmentName ?? ''),
    job_id: (f.job_id as string | null) ?? null,
    job_code: (f.jobCode as string | null) ?? null,
    litres: String(f.quantity_liters ?? 0),
    cost_paise: rupeesToPaise(f.total_cost),
    rate_per_litre_paise: f.rate_per_liter ? rupeesToPaise(f.rate_per_liter) : null,
    notes: (f.remarks as string | null) ?? (f.supplier_name as string | null) ?? null,
    filled_at: String(f.refill_date),
  };
}

const MAINTENANCE_KINDS: Record<string, string> = { BREAKDOWN: 'breakdown', REPAIR: 'repair' };

function mapMaintenance(m: Row) {
  const equipment = (m.equipment || {}) as Row;
  return {
    id: String(m.id ?? ''),
    equipment_id: String(m.equipment_id ?? ''),
    equipment_name: String(equipment.name ?? ''),
    registration_number: (equipment.equipmentCode as string | null) ?? null,
    kind: MAINTENANCE_KINDS[String(m.maintenance_type)] ?? 'service',
    notes: (m.problem_description as string | null) ?? null,
    mechanic: (m.assigned_mechanic as string | null) ?? null,
    cost_paise: rupeesToPaise(m.total_repair_cost),
    at_engine_hours: (m.meter_reading_at_report as string | null) ?? null,
    recorded_at: String(m.reported_date),
  };
}

function mapInvoice(inv: Row) {
  const farmer = (inv.farmer || {}) as Row;
  const rawStatus = String(inv.status ?? '').toUpperCase();
  const paymentStatus =
    rawStatus === 'PAID' ? 'paid' : rawStatus === 'PARTIALLY_PAID' ? 'partial' : 'unpaid';
  return {
    id: String(inv.id ?? ''),
    code: String(inv.invoice_number ?? ''),
    source_code: String(inv.booking_code ?? inv.rental_code ?? '—'),
    total_paise: rupeesToPaise(inv.total_amount),
    paid_paise: rupeesToPaise(inv.amount_paid),
    outstanding_paise: rupeesToPaise(inv.outstanding_balance),
    quantity_thousandths: String(Math.round(Number(inv.quantity ?? 0) * 1000)),
    rate_paise: rupeesToPaise(inv.applied_rate),
    rental_paise: rupeesToPaise(inv.rental_amount),
    additional_paise: rupeesToPaise(inv.additional_charges),
    discount_paise: rupeesToPaise(inv.discount_amount),
    tax_paise: rupeesToPaise(inv.tax_amount),
    deposit_used_paise: rupeesToPaise(inv.deposit_adjustment),
    created_at: String(inv.invoice_date ?? inv.created_at),
    farmer_id: String(farmer.id ?? inv.farmer_id ?? ''),
    farmer_name: String(farmer.fullName ?? inv.farmer_name ?? '—'),
    farmer_phone: String(farmer.mobileNumber ?? inv.farmer_mobile ?? ''),
    farmer_village: String(inv.village_name ?? '—'),
    farmer_district: (inv.district as string | null) ?? null,
    equipment_name: String(inv.equipment_name ?? 'Rental'),
    operator_name: (inv.operator_name as string | null) ?? null,
    field_name: (inv.field_name as string | null) ?? null,
    agreed_billing_unit: mapBillingUnit(inv.billing_unit),
    start_meter: (inv.start_hour_meter as string | null) ?? null,
    end_meter: (inv.end_hour_meter as string | null) ?? null,
    downtime_hours: String(Number(inv.downtime_minutes ?? 0) / 60),
    area_acres: (inv.completed_area_acres as string | null) ?? null,
    payment_status: paymentStatus as 'paid' | 'partial' | 'unpaid',
    payments: (Array.isArray(inv.payments) ? (inv.payments as Row[]) : []).map(mapPayment),
  };
}

/** UI payment method -> backend1 payment method */
export function toPaymentMethod(method: string): string {
  return method === 'credit_adjustment' ? 'ADJUSTMENT' : method.toUpperCase();
}

function mapPayment(p: Row) {
  const rawMethod = String(p.payment_method ?? p.paymentMethod ?? 'cash').toLowerCase();
  const method = rawMethod === 'upi' ? 'upi' : rawMethod === 'cash' ? 'cash' : 'credit_adjustment';
  return {
    id: String(p.id ?? ''),
    code: String(p.payment_code ?? ''),
    invoice_id: String(p.invoice_id ?? ''),
    invoice_code: (p.invoiceNumber as string | null) ?? null,
    amount_paise: rupeesToPaise(p.amount_paid ?? p.amountPaid ?? 0),
    method: method as 'cash' | 'upi' | 'credit_adjustment',
    reference: (p.transaction_ref as string | null) ?? (p.receipt_number as string | null) ?? null,
    created_at: String(p.payment_date ?? p.created_at ?? new Date().toISOString()),
    farmer_name: String(p.farmerName ?? '—'),
    farmer_village: String(p.villageName ?? ''),
  };
}

// GET list endpoints: frontend path -> backend1 path + row mapper.
// localSearch: backend1 has no search here, so the mapped rows are searched instead.
// `key` names the list inside the response when it is not the response itself
const LIST_ROUTES: Record<string, { path: string; map: (row: Row) => Row; localSearch?: boolean; key?: string }> = {
  '/api/users': { path: '/api/auth/users', map: mapUser },
  '/api/farmers': { path: '/api/farmers', map: mapFarmer },
  '/api/fields': { path: '/api/fields', map: mapField, localSearch: true },
  '/api/equipment': { path: '/api/equipment', map: mapEquipment },
  '/api/operators': { path: '/api/operators', map: mapOperator },
  '/api/operators/payments': { path: '/api/operators/payments/report', map: mapOperatorPayment, key: 'payments' },
  '/api/subsidies': { path: '/api/subsidies', map: mapSubsidyClaim, key: 'claims' },
  '/api/bookings': { path: '/api/bookings', map: mapBooking, localSearch: true },
  '/api/bookings/pending': { path: '/api/bookings/pending', map: mapQueuedBooking },
  '/api/scheduling/calendar': { path: '/api/scheduling/calendar', map: mapScheduledSlot, key: 'allocations' },
  '/api/alerts/maintenance': { path: '/api/bookings?needsRescheduling=true', map: mapBooking },
  '/api/jobs': { path: '/api/jobs', map: mapJob },
  '/api/fuel-logs': { path: '/api/fuel', map: mapFuelLog },
  '/api/maintenance': { path: '/api/maintenance', map: mapMaintenance },
  '/api/invoices': { path: '/api/invoices', map: mapInvoice, localSearch: true },
  '/api/payments': { path: '/api/payments', map: mapPayment },
  '/api/spare-parts': { path: '/api/inventory', map: mapSparePart },
  '/api/tools/rentals': { path: '/api/tool-rentals', map: mapToolRental },
};

// Create, update and delete calls that have a different path in backend1 (first match wins)
const WRITE_PREFIXES: Array<[string, string]> = [
  ['/api/tools/rentals', '/api/tool-rentals'],
  ['/api/tools', '/api/equipment'],
  ['/api/spare-parts', '/api/inventory'],
  ['/api/fuel-logs', '/api/fuel'],
];

// Filters that use UI values, applied to the mapped rows
const UI_FILTERS = ['status', 'kind', 'method', 'category', 'farmer_id', 'equipment_id', 'operator_id'];

function filterRows(rows: Row[], filters: Array<[string, string]>, search: string): Row[] {
  const words = search.toLowerCase();
  return rows.filter(
    (row) =>
      filters.every(([key, value]) => {
        const actual = key === 'status' ? row.effective_status ?? row.payment_status ?? row.status : row[key];
        return actual === value;
      }) &&
      (!words ||
        Object.entries(row).some(
          ([key, v]) => !/(^|_)id$/.test(key) && typeof v === 'string' && v.toLowerCase().includes(words),
        )),
  );
}

// Raw HTTP call to backend1
async function rawFetch<T>(path: string, opts: RequestOptions = {}): Promise<Backend1Envelope<T>> {
  const method = opts.method || 'GET';
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (opts.auth !== false) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'Unable to reach backend1 API server. Check NEXT_PUBLIC_API_URL and CORS.');
  }

  const text = await res.text();
  let json: Backend1Envelope<T> | null = null;
  try {
    json = text ? (JSON.parse(text) as Backend1Envelope<T>) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    if (res.status === 401 && opts.auth !== false && path !== '/api/auth/login') {
      setToken(null);
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
        window.dispatchEvent(new Event('agritech:unauthorized'));
      }
    }
    // Validation errors name the fields, e.g. "mobileNumber: String must contain at least 10 character(s)"
    const fieldErrors = (json?.errors as { fieldErrors?: Record<string, string[]> } | undefined)?.fieldErrors ?? {};
    const details = Object.entries(fieldErrors).map(([field, messages]) => `${field}: ${messages[0]}`);
    const message = json?.message || json?.error || `Request failed (${res.status})`;
    throw new ApiError(res.status, [message, ...details].join(' — '), json?.errors);
  }

  if (method !== 'GET' && path !== '/api/auth/login') {
    emitDataChanged(path);
  }
  return json || {};
}

/** Keeps the digits of a phone number and drops the 91 country code */
export function cleanMobile(phone: unknown): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
}

/** Forms take a village name, backend1 wants its id */
async function findOrCreateVillage(name: string, district = ''): Promise<string> {
  const villages = await rawFetch<Array<{ id: string; name: string }>>('/api/farmers/villages');
  const existing = (villages.data ?? []).find((v) => v.name.toLowerCase() === name.trim().toLowerCase());
  if (existing) return existing.id;
  const created = await rawFetch<{ id: string }>('/api/farmers/villages', {
    method: 'POST',
    body: {
      name: name.trim(),
      district: district.trim() || 'Indore',
      state: 'Madhya Pradesh',
      bighaToAcreFactor: 0.62,
      defaultTravelMins: 20,
    },
  });
  return created.data!.id;
}

export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { data } = await apiRequestWithMeta<T>(path, opts);
  return data;
}

export async function apiRequestWithMeta<T>(
  path: string,
  opts: RequestOptions = {}
): Promise<{ data: T; totalCount: number | null }> {
  const method = opts.method || 'GET';
  const [pathname, query = ''] = path.split('?');

  // Auth login: map { email, password } -> { username, password }
  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = (opts.body || {}) as Row;
    const payload = {
      username: String(body.username ?? body.email ?? '').trim(),
      password: String(body.password ?? ''),
    };
    const env = await rawFetch<{ accessToken: string; user: Row }>(
      '/api/auth/login',
      { method: 'POST', body: payload, auth: false }
    );
    const data = env.data!;
    return {
      data: {
        token: data.accessToken,
        token_type: 'Bearer',
        expires_in: 28800,
        user: mapUser(data.user || {}),
      } as T,
      totalCount: null,
    };
  }

  // Auth me
  if (pathname === '/api/auth/me') {
    const env = await rawFetch<Row>('/api/auth/me', opts);
    return { data: mapUser(env.data || {}) as T, totalCount: null };
  }

  // Plain lists: fetch rows and map each one to its UI shape
  const list = method === 'GET' ? LIST_ROUTES[pathname] : undefined;
  if (list) {
    // backend1 returns 20 rows unless told otherwise
    const params = new URLSearchParams(query);
    if (!params.has('limit')) params.set('limit', '500');
    const filters = UI_FILTERS.flatMap((key): Array<[string, string]> => {
      const value = params.get(key);
      params.delete(key);
      return value ? [[key, value]] : [];
    });
    const search = list.localSearch ? params.get('search') ?? '' : '';
    const env = await rawFetch<Row[] | Row>(`${list.path}${list.path.includes('?') ? '&' : '?'}${params}`);
    const rows = list.key ? (env.data as Row | undefined)?.[list.key] : env.data;
    const items = (Array.isArray(rows) ? (rows as Row[]) : []).map(list.map);
    if (!filters.length && !search) return { data: items as T, totalCount: env.meta?.total ?? items.length };
    const matching = filterRows(items, filters, search);
    return { data: matching as T, totalCount: matching.length };
  }

  // Small tools are equipment; an open rental tells who has one
  if (pathname === '/api/tools' && method === 'GET') {
    const [tools, rentals] = await Promise.all([
      rawFetch<Row[]>('/api/equipment?isSmallTool=true&limit=500'),
      rawFetch<Row[]>('/api/tool-rentals'),
    ]);
    const open = new Map(
      (rentals.data ?? []).filter((r) => !r.actual_return_date).map((r) => [r.equipment_id, r]),
    );
    const items = (tools.data ?? []).map((tool) => mapTool(tool, open.get(tool.id)));
    return { data: items as T, totalCount: items.length };
  }

  // Writes under a different backend1 path
  const prefix = method === 'GET' ? undefined : WRITE_PREFIXES.find(([from]) => `${pathname}/`.startsWith(`${from}/`));
  if (prefix) {
    const env = await rawFetch<T>(pathname.replace(prefix[0], prefix[1]), opts);
    return { data: env.data as T, totalCount: null };
  }

  // Which machines used which spare parts
  if (pathname === '/api/spare-parts/usage') {
    const env = await rawFetch<Row[]>('/api/inventory/usage');
    return { data: (env.data ?? []) as T, totalCount: env.data?.length ?? 0 };
  }

  // One invoice with its payments
  if (/^\/api\/invoices\/[^/]+$/.test(pathname) && method === 'GET') {
    const env = await rawFetch<Row>(pathname);
    return { data: mapInvoice(env.data || {}) as T, totalCount: null };
  }

  // Create user
  if (pathname === '/api/users' && method === 'POST') {
    const body = (opts.body || {}) as Row;
    const email = String(body.email ?? '').trim();
    const rawUsername = String(body.username ?? (email.includes('@') ? email.split('@')[0] : email)).trim();
    const providedMobile = String(body.mobileNumber ?? '').replace(/\D/g, '');
    const fallbackMobile = `9${String(Date.now()).slice(-9)}`;
    const payload = {
      fullName: String(body.fullName ?? body.name ?? '').trim(),
      username: rawUsername.replace(/[^a-zA-Z0-9_.-]/g, '_'),
      email: email.includes('@') ? email : null,
      mobileNumber: providedMobile.length >= 10 ? providedMobile.slice(-10) : fallbackMobile,
      password: String(body.password ?? ''),
      role: BACKEND_ROLES[String(body.role ?? 'staff').toLowerCase()] || String(body.role ?? 'ACCOUNTANT').toUpperCase(),
      language: 'HI',
    };
    const env = await rawFetch<Row>('/api/auth/users', { method: 'POST', body: payload });
    return { data: mapUser(env.data || {}) as T, totalCount: null };
  }

  // Update / activate / deactivate user
  if (/^\/api\/users\/[^/]+$/.test(pathname) && method === 'PATCH') {
    const id = pathname.split('/').pop();
    const body = (opts.body || {}) as Row;
    const payload: Row = {};
    if (body.active !== undefined) payload.isActive = Boolean(body.active);
    if (body.isActive !== undefined) payload.isActive = Boolean(body.isActive);
    if (body.name !== undefined) payload.fullName = String(body.name).trim();
    if (body.fullName !== undefined) payload.fullName = String(body.fullName).trim();
    if (body.email !== undefined) payload.email = body.email;
    if (body.mobileNumber !== undefined) payload.mobileNumber = body.mobileNumber;
    if (body.role !== undefined) {
      payload.role = BACKEND_ROLES[String(body.role).toLowerCase()] || String(body.role).toUpperCase();
    }
    const env = await rawFetch<Row>(`/api/auth/users/${id}`, {
      method: 'PATCH',
      body: payload,
    });
    return { data: mapUser(env.data || {}) as T, totalCount: null };
  }

  // Create or update farmer (map { name, phone, village, district, notes } -> backend1 schema + resolve villageId)
  if ((pathname === '/api/farmers' && method === 'POST') || (/^\/api\/farmers\/[^/]+$/.test(pathname) && method === 'PATCH')) {
    const body = (opts.body || {}) as Row;
    const payload: Row = {};
    if (body.name !== undefined || body.fullName !== undefined) {
      payload.fullName = String(body.fullName ?? body.name ?? '').trim();
    }
    if (body.phone !== undefined || body.mobileNumber !== undefined) {
      payload.mobileNumber = cleanMobile(body.mobileNumber ?? body.phone);
    }
    if (body.notes !== undefined) {
      payload.notes = body.notes ? String(body.notes).trim() : null;
    }
    if (body.villageId) {
      payload.villageId = String(body.villageId);
    } else if (typeof body.village === 'string' && body.village.trim()) {
      payload.villageId = await findOrCreateVillage(body.village, String(body.district ?? ''));
    }
    const env = await rawFetch<Row>(pathname, { method, body: payload });
    return { data: mapFarmer(env.data || {}) as T, totalCount: null };
  }

  // Create or update field
  if (/^\/api\/fields(\/[^/]+)?$/.test(pathname) && (method === 'POST' || method === 'PATCH')) {
    const { village, ...body } = (opts.body || {}) as Row;
    const villageId = await findOrCreateVillage(String(village));
    const env = await rawFetch<T>(pathname, { method, body: { ...body, villageId } });
    return { data: env.data as T, totalCount: null };
  }

  // Farmer detail (skip static sub-routes like /villages, /travel-times, /groups)
  if (
    /^\/api\/farmers\/[^/]+$/.test(pathname) &&
    !['villages', 'travel-times', 'groups'].includes(pathname.split('/').pop() || '') &&
    method === 'GET'
  ) {
    const id = pathname.split('/').pop();
    const [env, bookings, invoices] = await Promise.all([
      rawFetch<Row>(pathname),
      rawFetch<Row[]>(`/api/bookings?farmerId=${id}&limit=500`),
      rawFetch<Row[]>(`/api/invoices?farmerId=${id}`),
    ]);
    const f = env.data || {};
    const mapped = mapFarmer(f);
    const invoiceRows = (invoices.data ?? []).map(mapInvoice);
    const sum = (key: 'total_paise' | 'paid_paise') =>
      String(invoiceRows.reduce((total, inv) => total + Number(inv[key]), 0));
    const fields = (Array.isArray(f.fields) ? f.fields : []).map((x) =>
      mapField(x as Row)
    );
    return {
      data: {
        ...mapped,
        summary: {
          field_count: fields.length,
          booking_count: bookings.data?.length ?? 0,
          total_billed_paise: sum('total_paise'),
          total_paid_paise: sum('paid_paise'),
          outstanding_paise: mapped.outstanding_paise,
        },
        fields,
        bookings: (bookings.data ?? []).map(mapBooking),
        invoices: invoiceRows,
        tool_rentals: [],
      } as T,
      totalCount: null,
    };
  }

  // Fuel totals per machine
  if (pathname === '/api/fuel-logs/summary') {
    const env = await rawFetch<{ grandTotalCost: number; grandTotalLiters: number; byEquipment: Row[] }>('/api/fuel/report');
    const machines = env.data?.byEquipment ?? [];
    return {
      data: {
        totals: {
          total_litres: String(env.data?.grandTotalLiters ?? 0),
          total_cost_paise: rupeesToPaise(env.data?.grandTotalCost),
          log_count: machines.reduce((total, m) => total + Number(m.refillCount), 0),
        },
        by_equipment: machines.map((m) => ({
          equipment_id: m.equipmentId,
          equipment_name: String(m.equipmentName),
          total_litres: String(m.totalLiters),
          total_cost_paise: rupeesToPaise(m.totalCost),
          log_count: Number(m.refillCount),
        })),
      } as T,
      totalCount: null,
    };
  }

  // Everything else has the same path in backend1
  const env = await rawFetch<T>(path, opts);
  const unwrapped = env.data !== undefined ? env.data : (env as unknown as T);
  return {
    data: unwrapped,
    totalCount: env.meta?.total ?? (Array.isArray(unwrapped) ? unwrapped.length : null),
  };
}
