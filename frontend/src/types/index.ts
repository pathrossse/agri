export type UserRole = 'owner' | 'manager' | 'staff' | 'operator';
export type BillingUnit = 'hour' | 'acre' | 'day';
export type EquipmentStatus = 'available' | 'maintenance' | 'retired';
export type EffectiveEquipmentStatus = EquipmentStatus | 'rented';
export type BookingStatus = 'requested' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
export type PaymentMethod = 'cash' | 'upi' | 'credit_adjustment';
export type PaymentStatus = 'paid' | 'partial' | 'unpaid';
export type MaintenanceKind = 'service' | 'breakdown' | 'repair';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  active?: boolean;
  operator_id?: string | null;
  operator_name?: string | null;
  created_at?: string;
}

export interface AuthResponse {
  token: string;
  token_type: string;
  expires_in: number;
  user: User;
}

export interface Farmer {
  id: string;
  name: string;
  phone: string;
  village: string;
  district: string | null;
  notes: string | null;
  created_at: string;
  field_count?: number;
  booking_count?: number;
  total_billed_paise?: string;
  total_paid_paise?: string;
  outstanding_paise?: string;
}

export interface Field {
  id: string;
  farmer_id: string;
  farmer_name?: string;
  farmer_phone?: string;
  name: string | null;
  village: string;
  crop: string | null;
  area_acres: string;
  created_at: string;
}

export interface Equipment {
  id: string;
  name: string;
  category: string;
  category_id: string;
  /** Rental service used to book this machine */
  service_id: string | null;
  is_small_tool: boolean;
  registration_number: string | null;
  status: EquipmentStatus;
  effective_status?: EffectiveEquipmentStatus;
  billing_unit: BillingUnit;
  rate_paise: string;
  service_due_hours: string | null;
  engine_hours: string;
  active_booking_id?: string | null;
  current_farmer_name?: string | null;
  service_overdue?: boolean;
  completed_jobs?: number;
  purchase_cost_paise?: string | null;
  total_fuel_cost_paise?: string;
  total_fuel_litres?: string;
  created_at: string;
}

/** Equipment category with the rate its machines share */
export interface EquipmentCategory {
  id: string;
  code: string;
  name: string;
  isSmallTool: boolean;
  rentalServiceId: string | null;
  billingUnit: string | null;
  rateAmount: string | null;
  depositAmount: string | null;
}

export interface Operator {
  id: string;
  name: string;
  phone: string | null;
  active: boolean;
  user_id?: string | null;
  linked_user_email?: string | null;
  active_bookings_count?: number;
  completed_jobs_count?: number;
  wage_type: WageType;
  /** Per hour, day or month, depending on wage_type */
  wage_rate_paise: string;
  unpaid_hours: string;
  unpaid_wage_paise: string;
  unpaid_from: string | null;
  unpaid_to: string | null;
  paid_until: string | null;
}

export type WageType = 'HOURLY' | 'DAILY' | 'MONTHLY_SALARY';

export interface OperatorPayment {
  id: string;
  code: string;
  operator_name: string;
  period_start: string;
  period_end: string;
  hours: string;
  base_paise: string;
  bonus_paise: string;
  deduction_paise: string;
  net_paise: string;
  method: string;
  reference: string | null;
  status: string;
  paid_at: string | null;
}

export interface SubsidyClaim {
  id: string;
  code: string;
  equipment_name: string;
  scheme_name: string;
  eligibility_basis: string;
  purchase_cost_paise: string;
  subsidy_percent: number;
  claim_paise: string;
  received_paise: string;
  pending_paise: string;
  application_ref: string | null;
  application_date: string | null;
  approval_date: string | null;
  status: string;
  remarks: string | null;
}

export interface Booking {
  id: string;
  /** Readable number such as BKG-2026-0001 */
  code: string;
  allocation_id: string | null;
  farmer_id: string;
  farmer_name?: string;
  farmer_phone?: string;
  farmer_village?: string;
  field_id: string | null;
  field_name?: string | null;
  field_crop?: string | null;
  field_area_acres?: string | null;
  equipment_id: string;
  equipment_name?: string;
  equipment_category?: string;
  equipment_status?: EquipmentStatus;
  operator_id: string | null;
  operator_name?: string | null;
  start_at: string;
  end_at: string;
  status: BookingStatus;
  agreed_rate_paise: string | null;
  agreed_billing_unit: BillingUnit | null;
  needs_rescheduling: boolean;
  priority: number;
  notes: string | null;
  job_id?: string | null;
  created_at: string;
}

/** A request waiting for a machine, with the points that decide its place in the queue */
export interface QueuedBooking {
  id: string;
  code: string;
  service_id: string;
  service_name: string;
  equipment_id: string | null;
  operator_id: string | null;
  farmer_name: string;
  farmer_village: string;
  area_acres: string;
  start_at: string;
  end_at: string;
  score: number;
  waiting_days: number;
  points: { waiting: number; small_farm: number; group: number };
  group_name: string | null;
  /** Set when a manager changed the score by hand */
  override_reason: string | null;
}

/** A machine's reserved time on the schedule board, with the drives around the job */
export interface ScheduledSlot {
  id: string;
  booking_code: string;
  equipment_id: string;
  operator_name: string;
  farmer_name: string;
  farmer_village: string;
  start_at: string;
  end_at: string;
  blocked_from: string;
  blocked_to: string;
  status: 'confirmed' | 'in_progress' | 'completed';
}

/** What can take a booking in a given slot */
export interface SlotOptions {
  operators: Array<{ id: string; name: string }>;
  machines: Array<{
    id: string;
    name: string;
    available: boolean;
    reason: string | null;
    travelBeforeMins: number;
    travelAfterMins: number;
    freeOperatorIds: string[];
  }>;
}

export type JobStatus = 'assigned' | 'in_progress' | 'submitted' | 'confirmed' | 'disputed' | 'completed' | 'cancelled';

export interface Job {
  id: string;
  code: string;
  status: JobStatus;
  booking_code: string;
  start_meter: string | null;
  end_meter: string | null;
  billable_hours: string;
  area_acres: string | null;
  downtime_hours: string;
  farmer_confirmed: boolean;
  notes: string | null;
  completed_at: string | null;
  farmer_name: string;
  farmer_village: string;
  field_area_acres: string | null;
  equipment_id: string;
  equipment_name: string;
  /** Current reading of the machine, the default when a job starts */
  equipment_meter: string;
  equipment_status: EquipmentStatus;
  operator_name: string;
  start_at: string | null;
  end_at: string | null;
  agreed_rate_paise: string;
  agreed_billing_unit: BillingUnit;
  invoice_id: string | null;
  invoice_code: string | null;
  invoice_total_paise: string | null;
}

export interface FuelLog {
  id: string;
  equipment_id: string;
  equipment_name?: string;
  equipment_category?: string;
  equipment_registration?: string | null;
  job_id: string | null;
  job_code?: string | null;
  litres: string;
  cost_paise: string;
  rate_per_litre_paise?: string | null;
  notes?: string | null;
  filled_at: string;
}

export interface FuelSummary {
  totals: {
    total_litres: string;
    total_cost_paise: string;
    log_count: number;
  };
  by_equipment: {
    equipment_id: string;
    equipment_name: string;
    total_litres: string;
    total_cost_paise: string;
    log_count: number;
  }[];
}

export interface Tool {
  id: string;
  name: string;
  description: string | null;
  available: boolean;
  rate_paise: string;
  late_fee_per_day_paise?: string;
  active_rental_id?: string | null;
  borrower_id?: string | null;
  borrower_name?: string | null;
  borrower_phone?: string | null;
  checkout_at?: string | null;
  due_at?: string | null;
  active_deposit_paise?: string | null;
  is_overdue?: boolean;
}

export interface ToolRental {
  id: string;
  tool_id: string;
  tool_name?: string;
  tool_rate_paise?: string;
  farmer_id: string;
  farmer_name?: string;
  farmer_phone?: string;
  farmer_village?: string;
  checkout_at: string;
  due_at: string;
  returned_at: string | null;
  condition_out: string | null;
  condition_in: string | null;
  deposit_paise: string;
  late_fee_paise: string;
  damage_fee_paise: string;
  refund_paise: string | null;
  is_overdue?: boolean;
  days_overdue?: number;
}

export interface MaintenanceRecord {
  id: string;
  equipment_id: string;
  equipment_name?: string;
  equipment_category?: string;
  registration_number?: string | null;
  equipment_status?: EquipmentStatus;
  kind: MaintenanceKind;
  notes: string | null;
  mechanic: string | null;
  cost_paise: string;
  at_engine_hours: string | null;
  recorded_at: string;
}

export interface SparePart {
  id: string;
  name: string;
  quantity: number;
  reorder_level: number;
  category?: string | null;
  unit?: string;
  unit_cost_paise?: string;
  is_low_stock?: boolean;
}

export interface SparePartUsage {
  id: string;
  spare_part_id: string;
  part_name: string;
  unit: string;
  equipment_id: string | null;
  equipment_name: string | null;
  maintenance_id: string | null;
  maintenance_kind: MaintenanceKind | null;
  quantity_used: number;
  notes: string | null;
  used_at: string;
}

export interface Invoice {
  id: string;
  code: string;
  /** Booking or tool rental the invoice is for */
  source_code: string;
  rental_paise: string;
  additional_paise: string;
  tax_paise: string;
  deposit_used_paise: string;
  total_paise: string;
  paid_paise: string;
  outstanding_paise: string;
  quantity_thousandths: string;
  rate_paise: string;
  discount_paise: string;
  created_at: string;
  farmer_id?: string;
  farmer_name?: string;
  farmer_phone?: string;
  farmer_village?: string;
  farmer_district?: string | null;
  equipment_id?: string;
  equipment_name?: string;
  equipment_category?: string;
  equipment_registration?: string | null;
  operator_name?: string | null;
  field_name?: string | null;
  field_crop?: string | null;
  start_at?: string;
  end_at?: string;
  agreed_billing_unit?: BillingUnit;
  start_meter?: string | null;
  end_meter?: string | null;
  downtime_hours?: string | null;
  area_acres?: string | null;
  farmer_confirmed?: boolean;
  payment_status?: PaymentStatus;
  payments?: Payment[];
  job_notes?: string | null;
}

export interface Payment {
  id: string;
  code: string;
  invoice_id: string;
  invoice_code: string | null;
  amount_paise: string;
  method: PaymentMethod;
  reference: string | null;
  created_at: string;
  booking_id?: string;
  invoice_total_paise?: string;
  farmer_id?: string;
  farmer_name?: string;
  farmer_village?: string;
  equipment_name?: string;
}

export interface FarmerDetail extends Farmer {
  summary: {
    field_count: number;
    booking_count: number;
    total_billed_paise: string;
    total_paid_paise: string;
    outstanding_paise: string;
  };
  fields: Field[];
  bookings: Booking[];
  invoices: Invoice[];
  tool_rentals: ToolRental[];
}

export interface AnalyticsOverview {
  farmer_count: number;
  equipment_count: number;
  active_booking_count: number;
  completed_job_count: number;
  available_equipment_count: number;
  rented_equipment_count: number;
  maintenance_equipment_count: number;
  retired_equipment_count: number;
  fuel_expense_paise: string;
  fuel_litres_total: string;
  maintenance_cost_paise: string;
  maintenance_alert_count: number;
  low_stock_alert_count: number;
  overdue_tool_count: number;
  bookings: { status: BookingStatus; count: number }[];
  billing: {
    billed_paise: string;
    collected_paise: string;
    outstanding_paise: string;
  };
  /** Days in the period so far */
  period_days: number;
  equipment_utilization: {
    id: string;
    name: string;
    category: string;
    status: EquipmentStatus;
    engine_hours: string;
    jobs_completed: number;
    days_worked: number;
    hours_worked: string;
    revenue_paise: string;
    fuel_cost_paise: string;
    maintenance_cost_paise: string;
    profit_paise: string;
  }[];
  monthly_revenue: {
    label: string;
    billed_paise: string;
    collected_paise: string;
    fuel_paise: string;
    maintenance_paise: string;
  }[];
  village_dues: {
    village: string;
    outstanding_paise: string;
  }[];
  low_stock_parts: SparePart[];
  service_due_equipment: Equipment[];
}
