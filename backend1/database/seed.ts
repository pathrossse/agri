import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { PoolClient } from 'pg';
import { createPool } from '../src/config/createPool';
import { calculateJobBilling, calculateToolReturnCharges } from '../src/services/billing-calculator';
import { BillingUnit } from '../src/types/enums';
import { getSeasonFromDate, indiaTime } from '../src/utils/date';
import { roundMoney } from '../src/utils/response';

dotenv.config();

async function seed() {
  const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  const pool = createPool(connectionString);
  const client = await pool.connect();

  try {
    console.log('Seeding local PostgreSQL database...');
    await client.query('BEGIN');

    // 1. Roles
    const rolesData = [
      {
        name: 'ADMIN',
        description: 'Full access to all modules, analytics, reports, users, and configuration',
        permissions: ['*'],
      },
      {
        name: 'MANAGER',
        description: 'Manage farmers, bookings, allocations, equipment, operators, bills, and payments',
        permissions: [
          'farmers:manage', 'fields:manage', 'bookings:manage', 'scheduling:manage',
          'equipment:manage', 'operators:manage', 'jobs:view', 'tool_rentals:manage',
          'maintenance:manage', 'inventory:manage', 'invoices:manage', 'payments:record',
          'notifications:manage', 'dashboard:view',
        ],
      },
      {
        name: 'OPERATOR',
        description: 'View assigned jobs, start/complete jobs, meter readings, photos, and fuel records',
        permissions: ['jobs:assigned', 'jobs:execute', 'fuel:record', 'notifications:view'],
      },
      {
        name: 'ACCOUNTANT',
        description: 'Manage invoices, payments, farmer dues, ledgers, and financial reports',
        permissions: [
          'invoices:manage', 'payments:manage', 'farmers:view', 'reports:financial',
          'dashboard:view', 'subsidies:manage', 'notifications:manage',
        ],
      },
    ];

    const roleMap = new Map<string, string>();
    for (const r of rolesData) {
      const res = await client.query<{ id: string }>(
        `INSERT INTO roles (name, description, permissions)
         VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description, permissions = EXCLUDED.permissions, updated_at = NOW()
         RETURNING id`,
        [r.name, r.description, JSON.stringify(r.permissions)],
      );
      roleMap.set(r.name, res.rows[0].id);
    }

    // 2. Default Users
    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS || 12);
    const seedPassword = process.env.SEED_DEFAULT_PASSWORD || 'Agri@12345';
    const passwordHash = await bcrypt.hash(seedPassword, saltRounds);

    const usersData = [
      { username: 'admin', fullName: 'Rajesh Sharma (Owner)', email: 'admin@agrirental.local', mobile: '9800000001', role: 'ADMIN', lang: 'EN' },
      { username: 'manager', fullName: 'Suresh Verma (Manager)', email: 'manager@agrirental.local', mobile: '9800000002', role: 'MANAGER', lang: 'HI' },
      { username: 'operator1', fullName: 'Ramesh Yadav (Operator)', email: 'operator1@agrirental.local', mobile: '9800000003', role: 'OPERATOR', lang: 'HI' },
      { username: 'accountant', fullName: 'Anita Joshi (Accountant)', email: 'accountant@agrirental.local', mobile: '9800000004', role: 'ACCOUNTANT', lang: 'EN' },
    ];

    const userMap = new Map<string, string>();
    for (const u of usersData) {
      const res = await client.query<{ id: string }>(
        `INSERT INTO users (role_id, full_name, username, email, mobile_number, password_hash, language)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (username) DO UPDATE SET full_name = EXCLUDED.full_name, role_id = EXCLUDED.role_id, updated_at = NOW()
         RETURNING id`,
        [roleMap.get(u.role), u.fullName, u.username, u.email, u.mobile, passwordHash, u.lang],
      );
      userMap.set(u.username, res.rows[0].id);
    }

    // 3. Configurable System Settings
    const settings: Array<[string, string, string, string, string]> = [
      ['organization.name', 'Kisan Seva Agri Equipment Rental Center', 'STRING', 'ORG', 'Organization display name on invoices and receipts'],
      ['organization.address', 'Main Mandi Road, Sehore, Madhya Pradesh 466001', 'STRING', 'ORG', 'Organization office address'],
      ['organization.phone', '9800000001', 'STRING', 'ORG', 'Contact phone number'],
      ['small_tool.default_deposit_amount', '1000', 'NUMBER', 'TOOL_RENTAL', 'Default refundable security deposit for small tools (INR)'],
      ['small_tool.default_late_fee_per_day', '100', 'NUMBER', 'TOOL_RENTAL', 'Default daily late return penalty for small tools (INR)'],
      ['billing.default_tax_applicable', 'false', 'BOOLEAN', 'BILLING', 'GST disabled by default for eligible agricultural machinery rentals; verify before production'],
      ['billing.default_tax_rate_percent', '0', 'NUMBER', 'BILLING', 'Default tax rate percentage when tax is enabled'],
      ['billing.invoice_due_days', '15', 'NUMBER', 'BILLING', 'Default number of days before an invoice becomes overdue'],
      ['booking.priority_base_score', '50', 'NUMBER', 'BOOKING', 'Base score for fair booking priority algorithm'],
      ['booking.priority_waiting_points_per_day', '2', 'NUMBER', 'BOOKING', 'Priority boost per day of booking wait time'],
      ['booking.priority_small_farmer_bonus', '10', 'NUMBER', 'BOOKING', 'Fairness bonus for small landholders (<= 3 acres)'],
      ['maintenance.default_service_interval_hours', '250', 'NUMBER', 'MAINTENANCE', 'Fallback engine hour interval for preventive service alerts'],
      ['maintenance.service_due_warning_hours', '25', 'NUMBER', 'MAINTENANCE', 'Alert managers when remaining hours until service drop below this threshold'],
      ['subsidy.harvester_default_percent', '40', 'NUMBER', 'SUBSIDY', 'Default subsidy percentage for eligible combine harvester claims'],
      ['scheduling.default_travel_buffer_mins', '20', 'NUMBER', 'SCHEDULING', 'Fallback inter-village travel buffer in minutes'],
    ];
    for (const [key, value, valueType, category, description] of settings) {
      await client.query(
        `INSERT INTO system_settings (key, value, value_type, category, description)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (key) DO NOTHING`,
        [key, value, valueType, category, description],
      );
    }

    // 4. Villages (distinct district/village bigha-to-acre factors)
    const villagesData: Array<[string, string, string, string, number, number]> = [
      ['Sehore Kalan', 'Sehore', 'Madhya Pradesh', '466001', 0.4, 15],
      ['Ashta', 'Sehore', 'Madhya Pradesh', '466116', 0.4, 35],
      ['Ichhawar', 'Sehore', 'Madhya Pradesh', '466115', 0.625, 30],
      ['Nasrullaganj', 'Sehore', 'Madhya Pradesh', '466331', 0.33058, 50],
      ['Shyampur', 'Bhopal', 'Madhya Pradesh', '462001', 0.625, 40],
    ];
    const villageMap = new Map<string, string>();
    for (const [name, district, state, pin, factor, travel] of villagesData) {
      const res = await client.query<{ id: string }>(
        `INSERT INTO villages (name, district, state, pin_code, bigha_to_acre_factor, default_travel_mins)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (name, district, state) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [name, district, state, pin, factor, travel],
      );
      villageMap.set(name, res.rows[0].id);
    }

    // Inter-village travel times
    const travelPairs: Array<[string, string, number, number]> = [
      ['Sehore Kalan', 'Ashta', 45, 32],
      ['Sehore Kalan', 'Ichhawar', 35, 22],
      ['Sehore Kalan', 'Nasrullaganj', 60, 48],
      ['Sehore Kalan', 'Shyampur', 40, 30],
      ['Ashta', 'Ichhawar', 50, 36],
      ['Ichhawar', 'Nasrullaganj', 40, 28],
      ['Ashta', 'Shyampur', 70, 58],
    ];
    for (const [from, to, mins, km] of travelPairs) {
      const fId = villageMap.get(from)!;
      const tId = villageMap.get(to)!;
      await client.query(
        `INSERT INTO village_travel_times (from_village_id, to_village_id, estimated_minutes, distance_km)
         VALUES ($1, $2, $3, $4), ($2, $1, $3, $4)
         ON CONFLICT (from_village_id, to_village_id) DO UPDATE SET estimated_minutes = EXCLUDED.estimated_minutes, distance_km = EXCLUDED.distance_km`,
        [fId, tId, mins, km],
      );
    }

    // 5. Farmer Groups
    const coopRes = await client.query<{ id: string }>(
      `INSERT INTO farmer_groups (code, name, description, contact_person, contact_mobile, priority_weight)
       VALUES ('FPO-SEHORE', 'Sehore Kisan Cooperative Society', 'Registered FPO cooperative receiving negotiated group rental rates', 'Hariprasad Patel', '9826000010', 10)
       ON CONFLICT (code) DO UPDATE SET updated_at = NOW()
       RETURNING id`,
    );
    const coopId = coopRes.rows[0].id;

    await client.query(
      `INSERT INTO farmer_groups (code, name, description, contact_person, contact_mobile, priority_weight)
       VALUES ('SHG-MAHILA', 'Mahila Krishi Vikas Group', 'Women farmers self-help cooperative', 'Sunita Devi', '9826000011', 12)
       ON CONFLICT (code) DO NOTHING`,
    );

    // 6. Equipment Categories
    const categoriesData: Array<[string, string, string, boolean, boolean, number | null]> = [
      ['TRACTOR', 'Tractor', 'Agricultural tractors with rotavator/implements', false, true, 250],
      ['SEED_DRILL', 'Seed Drill', 'Tractor-mounted seed drills for sowing', false, false, 200],
      ['COMBINE_HARVESTER', 'Combine Harvester', 'Multi-crop combine harvesters', false, true, 200],
      ['STRAW_REAPER', 'Straw Reaper', 'Straw reaper machines for post-harvest bhusa', false, true, 150],
      ['BATTERY_SPRAYER', 'Battery Sprayer', 'Portable battery-operated agricultural sprayers', true, false, null],
      ['WATER_PUMP', 'Water Pump', 'Portable irrigation water pumps', true, false, 150],
      ['SMALL_TOOL', 'Other Small Tools', 'Portable agricultural hand and power tools', true, false, null],
    ];
    const catMap = new Map<string, string>();
    for (const [code, name, desc, isSmall, reqMeter, interval] of categoriesData) {
      const res = await client.query<{ id: string }>(
        `INSERT INTO equipment_categories (code, name, description, is_small_tool, requires_hour_meter, default_service_interval_hrs)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (code) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [code, name, desc, isSmall, reqMeter, interval],
      );
      catMap.set(code, res.rows[0].id);
    }

    // 7. Rental Services & Rate Cards
    const servicesData: Array<[string, string, string, string, number, number, number]> = [
      ['TRACTOR_ROTAVATOR', 'Tractor + Rotavator', 'TRACTOR', 'HOUR', 1000, 900, 0],
      ['SEED_DRILL', 'Seed Drill', 'SEED_DRILL', 'ACRE', 900, 820, 0],
      ['COMBINE_HARVESTER', 'Combine Harvester', 'COMBINE_HARVESTER', 'ACRE', 2000, 1850, 0],
      ['STRAW_REAPER', 'Straw Reaper', 'STRAW_REAPER', 'ACRE', 1200, 1100, 0],
      ['SMALL_TOOLS', 'Small Tools', 'BATTERY_SPRAYER', 'DAY', 300, 250, 1000],
    ];
    for (const [code, name, catCode, unit, defaultRate, groupRate, deposit] of servicesData) {
      const sRes = await client.query<{ id: string }>(
        `INSERT INTO rental_services (code, name, equipment_category_id, billing_unit, tax_applicable, tax_rate_percent)
         VALUES ($1, $2, $3, $4, false, 0)
         ON CONFLICT (code) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [code, name, catMap.get(catCode), unit],
      );
      const serviceId = sRes.rows[0].id;

      const defExists = await client.query(
        'SELECT 1 FROM rate_cards WHERE rental_service_id = $1 AND farmer_group_id IS NULL AND is_active = true',
        [serviceId],
      );
      if (!defExists.rowCount) {
        await client.query(
          `INSERT INTO rate_cards (rental_service_id, farmer_group_id, billing_unit, rate_amount, deposit_amount, notes)
           VALUES ($1, NULL, $2, $3, $4, 'Standard default rate')`,
          [serviceId, unit, defaultRate, deposit],
        );
      }

      const grpExists = await client.query(
        'SELECT 1 FROM rate_cards WHERE rental_service_id = $1 AND farmer_group_id = $2 AND is_active = true',
        [serviceId, coopId],
      );
      if (!grpExists.rowCount) {
        await client.query(
          `INSERT INTO rate_cards (rental_service_id, farmer_group_id, billing_unit, rate_amount, deposit_amount, notes)
           VALUES ($1, $2, $3, $4, $5, 'Negotiated cooperative rate for Sehore Kisan Cooperative Society')`,
          [serviceId, coopId, unit, groupRate, deposit],
        );
      }
    }

    // 8. Exact Initial Equipment Inventory
    const sehoreId = villageMap.get('Sehore Kalan')!;
    const equipmentList: Array<{
      code: string; name: string; cat: string; reg?: string; serial: string;
      brand: string; model: string; cost: number; hours: number; interval?: number; deposit?: number;
    }> = [
      ...Array.from({ length: 8 }, (_, i) => ({
        code: `TR-00${i + 1}`,
        name: `Tractor #${i + 1} (${i < 4 ? 'Mahindra 575 DI' : 'Swaraj 744 FE'})`,
        cat: 'TRACTOR',
        reg: `MP-37-AA-100${i + 1}`,
        serial: `TRC-SN-2024-00${i + 1}`,
        brand: i < 4 ? 'Mahindra' : 'Swaraj',
        model: i < 4 ? '575 DI' : '744 FE',
        cost: i < 4 ? 750000 : 720000,
        hours: 120 + i * 35,
        interval: 250,
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        code: `SD-00${i + 1}`,
        name: `Seed Drill #${i + 1} (Zero-Till 9 Tyne)`,
        cat: 'SEED_DRILL',
        serial: `SDL-SN-2024-00${i + 1}`,
        brand: 'Shaktiman',
        model: 'ZT-9',
        cost: 85000,
        hours: 0,
        interval: 200,
      })),
      { code: 'CH-001', name: 'Combine Harvester #1 (Preet 987)', cat: 'COMBINE_HARVESTER', reg: 'MP-37-CH-2001', serial: 'CMB-SN-2023-001', brand: 'Preet', model: '987', cost: 2200000, hours: 410, interval: 200 },
      { code: 'CH-002', name: 'Combine Harvester #2 (Kartar 4000 - New Subsidized)', cat: 'COMBINE_HARVESTER', reg: 'MP-37-CH-2002', serial: 'CMB-SN-2026-002', brand: 'Kartar', model: '4000', cost: 2500000, hours: 35, interval: 200 },
      { code: 'SR-001', name: 'Straw Reaper #1 (Vishwakarma)', cat: 'STRAW_REAPER', serial: 'SRP-SN-2024-001', brand: 'Vishwakarma', model: 'SR-57', cost: 320000, hours: 90, interval: 150 },
      { code: 'SR-002', name: 'Straw Reaper #2 (Dasmesh)', cat: 'STRAW_REAPER', serial: 'SRP-SN-2024-002', brand: 'Dasmesh', model: 'D-912', cost: 335000, hours: 75, interval: 150 },
      ...Array.from({ length: 5 }, (_, i) => ({
        code: `BS-00${i + 1}`,
        name: `Battery Sprayer #${i + 1} (16L Lithium)`,
        cat: 'BATTERY_SPRAYER',
        serial: `BSP-SN-2025-00${i + 1}`,
        brand: 'Neptune',
        model: 'BS-16L',
        cost: 4200,
        hours: 0,
        deposit: 1000,
      })),
      ...Array.from({ length: 4 }, (_, i) => ({
        code: `WP-00${i + 1}`,
        name: `Water Pump #${i + 1} (5HP Portable)`,
        cat: 'WATER_PUMP',
        serial: `WPM-SN-2025-00${i + 1}`,
        brand: 'Honda',
        model: 'WB30X',
        cost: 18500,
        hours: 40 + i * 10,
        interval: 150,
        deposit: 1000,
      })),
      ...['Brush Cutter #1', 'Power Weeder #1', 'Chaff Cutter #1', 'Knapsack Manual Sprayer #1'].map((name, i) => ({
        code: `ST-00${i + 1}`,
        name,
        cat: 'SMALL_TOOL',
        serial: `SMT-SN-2025-00${i + 1}`,
        brand: 'KisanKraft',
        model: `KK-${100 + i}`,
        cost: 12000 + i * 2500,
        hours: 0,
        deposit: 1000,
      })),
    ];

    const eqMap = new Map<string, string>();
    for (const eq of equipmentList) {
      const res = await client.query<{ id: string }>(
        `INSERT INTO equipment (
           equipment_code, name, category_id, registration_number, serial_number, brand, model_name,
           purchase_date, purchase_cost, condition, status, current_location, current_village_id,
           hour_meter_reading, service_interval_hrs, last_service_hours, next_service_due_hours, default_deposit_amt
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,'2025-04-01',$8,'GOOD','AVAILABLE','Sehore Kalan Main Yard',$9,$10,$11,$12,$13,$14)
         ON CONFLICT (equipment_code) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [
          eq.code, eq.name, catMap.get(eq.cat), eq.reg ?? null, eq.serial, eq.brand, eq.model,
          eq.cost, sehoreId, eq.hours, eq.interval ?? null,
          eq.hours > 0 ? Math.max(0, eq.hours - 50) : 0,
          eq.interval ? eq.hours + eq.interval - 50 : null,
          eq.deposit ?? null,
        ],
      );
      eqMap.set(eq.code, res.rows[0].id);
    }

    // 9. Operators
    const operators: Array<[string, string | null, string, string, string, number, number, number, string, string]> = [
      ['OP-001', userMap.get('operator1')!, 'Ramesh Yadav', '9800000003', 'HOURLY', 0, 120, 0, eqMap.get('TR-001')!, 'MP37-2021-00981'],
      ['OP-002', null, 'Mahesh Patidar', '9800000011', 'MONTHLY_SALARY', 18000, 0, 0, eqMap.get('CH-001')!, 'MP37-2020-00412'],
      ['OP-003', null, 'Dinesh Rajput', '9800000012', 'DAILY', 0, 0, 650, eqMap.get('TR-002')!, 'MP37-2022-00775'],
      ['OP-004', null, 'Govind Meena', '9800000013', 'HOURLY', 0, 150, 0, eqMap.get('CH-002')!, 'MP37-2019-00154'],
    ];
    for (const [code, userId, name, mobile, wageType, base, hourly, daily, eqId, lic] of operators) {
      await client.query(
        `INSERT INTO operators (operator_code, user_id, full_name, mobile_number, wage_type, base_salary, hourly_wage, daily_wage, default_equipment_id, license_number)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT DO NOTHING`,
        [code, userId, name, mobile, wageType, base, hourly, daily, eqId, lic],
      );
    }

    // 10. Spare Parts
    const spareParts: Array<[string, string, string, string, number, number, number, string]> = [
      ['SP-OIL-15W40', 'Engine Oil 15W-40', 'Lubricants', 'LTR', 80, 20, 340, 'Sehore Agro Spares'],
      ['SP-FLT-FUEL', 'Diesel Fuel Filter', 'Filters', 'PCS', 12, 4, 280, 'Sehore Agro Spares'],
      ['SP-FLT-AIR', 'Air Filter Element', 'Filters', 'PCS', 6, 3, 650, 'Bharat Machinery House'],
      ['SP-BLD-ROT', 'Rotavator L-Blade', 'Blades', 'PCS', 45, 15, 195, 'Shaktiman Dealer'],
      ['SP-BLT-CH', 'Harvester V-Belt B82', 'Belts', 'PCS', 3, 3, 920, 'Kartar Spares Indore'],
    ];
    for (const [code, name, cat, unit, stock, min, cost, supplier] of spareParts) {
      await client.query(
        `INSERT INTO spare_parts (part_code, name, category, unit, current_stock, min_stock_level, unit_cost, supplier_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (part_code) DO NOTHING`,
        [code, name, cat, unit, stock, min, cost, supplier],
      );
    }

    // 11. Sample Farmers & Fields (left out when real farmers exist: they may already use these codes)
    const ownFarmers = await client.query(
      `SELECT 1 FROM farmers WHERE mobile_number NOT IN ('9826111001', '9826111002') LIMIT 1`,
    );
    if (!ownFarmers.rowCount) {
      const f1 = await client.query<{ id: string }>(
        `INSERT INTO farmers (farmer_code, full_name, mobile_number, village_id, address, farmer_group_id, preferred_language)
         VALUES ('FRM-2026-0001', 'Ramlal Patel', '9826111001', $1, 'Near Hanuman Mandir, Sehore Kalan', $2, 'HI')
         ON CONFLICT (farmer_code) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [sehoreId, coopId],
      );
      const f2 = await client.query<{ id: string }>(
        `INSERT INTO farmers (farmer_code, full_name, mobile_number, village_id, address, preferred_language)
         VALUES ('FRM-2026-0002', 'Vikram Singh Chouhan', '9826111002', $1, 'Ward 4, Ichhawar', 'HI')
         ON CONFLICT (farmer_code) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [villageMap.get('Ichhawar')],
      );

      await client.query(
        `INSERT INTO fields (field_code, farmer_id, village_id, name, area_acres, original_input_value, original_input_unit, conversion_factor_used, crop_type)
         VALUES ('FLD-2026-0001', $1, $2, 'Nadi Wala Khet', 4.0, 10.0, 'BIGHA', 0.40000, 'SOYBEAN')
         ON CONFLICT (field_code) DO NOTHING`,
        [f1.rows[0].id, sehoreId],
      );
      await client.query(
        `INSERT INTO fields (field_code, farmer_id, village_id, name, area_acres, original_input_value, original_input_unit, conversion_factor_used, crop_type)
         VALUES ('FLD-2026-0002', $1, $2, 'Road Side Plot', 5.0, 8.0, 'BIGHA', 0.62500, 'WHEAT')
         ON CONFLICT (field_code) DO NOTHING`,
        [f2.rows[0].id, villageMap.get('Ichhawar')],
      );
    }

    // 12. Sample 40% Subsidy Claim for New Combine Harvester (CH-002)
    await client.query(
      `INSERT INTO subsidy_claims (
         claim_code, equipment_id, scheme_name, eligibility_basis, purchase_cost, subsidy_percent,
         claim_amount, amount_received, pending_amount, application_ref, application_date, status, remarks, created_by_id
       ) VALUES (
         'SUB-2026-0001', $1, 'SMAM Custom Hiring Center Subsidy (40%)',
         'Registered rural agri-service provider eligible for 40% capital subsidy on new multi-crop combine harvester',
         2500000, 40, 1000000, 400000, 600000, 'MP-AGRI-CHC-2026-8812', '2026-05-10', 'PARTIALLY_RECEIVED',
         'First installment received; balance pending physical verification', $2
       )
       ON CONFLICT (claim_code) DO NOTHING`,
      [eqMap.get('CH-002'), userMap.get('admin')],
    );

    // 13. Demo data, then move the code counters past every seeded code
    await syncDocumentCounters(client);
    if (process.env.SEED_DEMO_DATA !== 'false') {
      await seedDemoData(client, passwordHash);
      await syncDocumentCounters(client);
    }

    await client.query('COMMIT');
    console.log('Seed completed successfully.');
    console.log(`Initial login accounts (password: ${seedPassword}): admin / manager / operator1 / accountant`);
    console.log('Please rotate default passwords before production deployment.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Seed failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

type Row = Record<string, unknown>;

/** Inserts all rows in one statement. Every row must have the same keys. */
async function insertRows(client: PoolClient, table: string, rows: Row[], onConflict = '') {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]).join(', ');
  // Same format node-postgres uses for Date parameters: local wall-clock time
  const toLocal = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, -1);
  const json = JSON.stringify(
    rows.map((row) =>
      Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Date ? toLocal(v) : v])),
    ),
  );
  await client.query(
    `INSERT INTO ${table} (${columns})
     SELECT ${columns} FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb) ${onConflict}`,
    [json],
  );
}

const CODED_TABLES = [
  ['FRM', 'farmers', 'farmer_code'],
  ['FLD', 'fields', 'field_code'],
  ['BKG', 'bookings', 'booking_code'],
  ['JOB', 'jobs', 'job_code'],
  ['INV', 'invoices', 'invoice_number'],
  ['PAY', 'payments', 'payment_code'],
  ['TRL', 'tool_rentals', 'rental_code'],
  ['FUL', 'fuel_records', 'fuel_code'],
  ['MNT', 'maintenance_records', 'maintenance_code'],
  ['SUB', 'subsidy_claims', 'claim_code'],
];

/** Without this, the first record created in the app reuses a seeded code and is rejected. */
async function syncDocumentCounters(client: PoolClient) {
  const year = new Date().getFullYear();
  for (const [prefix, table, column] of CODED_TABLES) {
    await client.query(
      `INSERT INTO document_sequences (prefix, year, last_value)
       SELECT $1, $2::int, MAX(SPLIT_PART(${column}, '-', 3)::int) FROM ${table}
       WHERE ${column} LIKE $3 HAVING COUNT(*) > 0
       ON CONFLICT (prefix) DO UPDATE
         SET last_value = CASE
               WHEN document_sequences.year = EXCLUDED.year
                 THEN GREATEST(document_sequences.last_value, EXCLUDED.last_value)
               ELSE EXCLUDED.last_value
             END,
             year = EXCLUDED.year`,
      [prefix, year, `${prefix}-${year}-%`],
    );
  }
}

const FIRST_NAMES = [
  'Rajesh', 'Suresh', 'Mahesh', 'Kailash', 'Dinesh', 'Anil', 'Sunita', 'Harish',
  'Ramesh', 'Mukesh', 'Kamlesh', 'Prakash', 'Vikram', 'Santosh', 'Mohan', 'Gopal',
  'Devendra', 'Ashok', 'Rakesh', 'Naresh', 'Yogesh', 'Bhupendra', 'Jitendra', 'Hemant',
  'Savita', 'Rekha', 'Kavita', 'Geeta', 'Nirmala', 'Laxmi', 'Manoj', 'Deepak',
];
const LAST_NAMES = [
  'Verma', 'Choudhary', 'Patidar', 'Rathore', 'Malviya', 'Solanki', 'Joshi', 'Yadav',
  'Parmar', 'Thakur', 'Prajapati', 'Sharma', 'Patel', 'Tiwari', 'Chauhan', 'Panwar',
];
const DEMO_VILLAGES = [
  'Sanwer', 'Depalpur', 'Mhow', 'Hatod', 'Kshipra', 'Betma', 'Rau', 'Manglia',
  'Kampel', 'Gautampura', 'Simrol', 'Khudel', 'Dakachya', 'Palda', 'Lasudia',
];
const CROPS = ['Wheat', 'Soybean', 'Gram', 'Potato', 'Onion', 'Garlic', 'Maize', 'Mustard'];
const PLOT_PREFIXES = ['North', 'South', 'East', 'West', 'Canal', 'Wellside', 'Highway', 'River'];

const DEMO_OPERATORS: Array<[string, string, string, boolean]> = [
  ['OP-005', 'Mohan Verma', '9893012002', true],
  ['OP-006', 'Santosh Chauhan', '9893012003', true],
  ['OP-007', 'Deepak Parmar', '9893012004', true],
  ['OP-008', 'Sanjay Patidar', '9893012005', true],
  ['OP-009', 'Karan Solanki', '9893012006', true],
  ['OP-010', 'Gopal Thakur', '9893012010', false],
];

const DEMO_TOOLS: Array<[string, string, string]> = [
  ['ST-005', 'Manual Seed Broadcaster', 'Hand-crank fertilizer and seed spreader'],
  ['ST-006', 'Soil Moisture Meter', 'Digital probe meter'],
  ['ST-007', 'Submersible Dewatering Pump', 'Portable 2HP field pump'],
  ['ST-008', 'Grain Moisture Tester', 'Digital mandi moisture meter'],
  ['ST-009', 'Pruning Saw & Lopper Kit', 'Orchard pruning set'],
  ['ST-010', 'Laser Land Leveler Receiver', 'Spare field tripod receiver'],
  ['ST-011', 'Tarpaulin Harvest Sheet 24x18', 'Waterproof grain cover'],
];

// name, stock, reorder level, category, unit, unit cost (INR)
const DEMO_PARTS: Array<[string, number, number, string, string, number]> = [
  ['Rotavator L-Blades (Set of 6)', 3, 8, 'Tillage', 'SET', 1850],
  ['Hydraulic Filter 15W40', 2, 5, 'Filters', 'PCS', 750],
  ['Engine Oil 15W-40 (5L)', 14, 6, 'Lubricants', 'CAN', 1950],
  ['Combine Cutter Section', 4, 10, 'Harvester', 'PCS', 420],
  ['V-Belt B-68', 12, 4, 'Belts', 'PCS', 350],
  ['Seed Drill Metering Tube', 9, 4, 'Seed Drill', 'PCS', 280],
  ['Fuel Water Separator Filter', 2, 6, 'Filters', 'PCS', 620],
  ['Air Filter Outer Element', 7, 4, 'Filters', 'PCS', 890],
  ['Clutch Plate Assembly 11"', 1, 3, 'Transmission', 'PCS', 4200],
  ['Grease Cartridge 400g', 22, 8, 'Lubricants', 'TUBE', 180],
  ['Harvester Finger Guard', 11, 5, 'Harvester', 'PCS', 540],
  ['PTO Universal Joint Cross', 6, 3, 'Driveline', 'PCS', 1250],
  ['Coolant Premix (5L)', 8, 4, 'Lubricants', 'CAN', 950],
  ['Tyre Valve Stem Heavy Duty', 16, 6, 'Tyres', 'PCS', 120],
  ['Alternator Drive Belt', 5, 3, 'Belts', 'PCS', 410],
];

/**
 * 100 farmers with six months of bookings, jobs, invoices, payments, fuel and maintenance.
 * Added next to any existing records, and skipped if it is already there.
 * Set SEED_DEMO_DATA=false to leave it out.
 */
async function seedDemoData(client: PoolClient, passwordHash: string) {
  const existing = await client.query(
    `SELECT 1 FROM farmers WHERE mobile_number BETWEEN '9826000001' AND '9826000100' LIMIT 1`,
  );
  if (existing.rowCount) {
    console.log('Demo data skipped: it is already in the database.');
    return;
  }

  const id = (): string => crypto.randomUUID();
  const now = new Date();
  const year = now.getFullYear();
  const sequences = await client.query('SELECT prefix, last_value FROM document_sequences WHERE year = $1', [year]);
  const counters = new Map<string, number>(sequences.rows.map((r) => [r.prefix, r.last_value]));
  const nextCode = (prefix: string) => {
    const next = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, next);
    return `${prefix}-${year}-${String(next).padStart(4, '0')}`;
  };
  // Hours are Indian time, wherever the seed runs
  const today = indiaTime(new Date(now.getTime() + 5.5 * 3600000).toISOString().slice(0, 10), '00:00').getTime();
  const at = (dayOffset: number, hour: number) => new Date(today + dayOffset * 86400000 + hour * 3600000);
  const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86400000);

  // Staff logins
  await client.query(
    `INSERT INTO users (role_id, full_name, username, email, mobile_number, password_hash, language)
     SELECT r.id, u.full_name, u.username, u.email, u.mobile, $1, 'HI'
     FROM (VALUES ('MANAGER', 'Vikram Patel', 'vikram', 'manager@dhartiagri.in', '9800000005'),
                  ('ACCOUNTANT', 'Pooja Sharma', 'pooja', 'staff@dhartiagri.in', '9800000006'))
          AS u(role, full_name, username, email, mobile)
     JOIN roles r ON r.name::text = u.role
     ON CONFLICT DO NOTHING`,
    [passwordHash],
  );
  const adminId = (await client.query(`SELECT id FROM users WHERE username = 'admin'`)).rows[0].id;

  // Villages, farmers and fields
  await insertRows(
    client, 'villages',
    DEMO_VILLAGES.map((name) => ({
      name, district: 'Indore', state: 'Madhya Pradesh', bigha_to_acre_factor: 0.62,
    })),
    'ON CONFLICT DO NOTHING',
  );
  const villageIds = new Map<string, string>(
    (await client.query(`SELECT id, name FROM villages WHERE district = 'Indore'`)).rows.map((v) => [v.name, v.id]),
  );
  const villageName = (i: number) => DEMO_VILLAGES[(i % 100) % DEMO_VILLAGES.length];

  const farmers = Array.from({ length: 100 }, (_, i) => {
    let notes: string | null = null;
    if (i % 5 === 0) notes = 'Group booking member';
    else if (i % 4 === 0) notes = 'Pays via UPI after harvest';
    else if (i % 3 === 0) notes = 'Prefers morning slots';
    return {
      id: id(), farmer_code: nextCode('FRM'),
      full_name: `${FIRST_NAMES[i % FIRST_NAMES.length]} ${LAST_NAMES[Math.floor(i / FIRST_NAMES.length)]}`,
      mobile_number: String(9826000001 + i), village_id: villageIds.get(villageName(i))!,
      registration_date: at(-170, 10), outstanding_balance: 0, notes,
    };
  });

  const fields = farmers.flatMap((farmer, i) =>
    Array.from({ length: i % 4 === 0 ? 2 : 1 }, (_, p) => {
      const crop = CROPS[(i + p * 3) % CROPS.length];
      const area = roundMoney(2.25 + ((i * 7 + p * 3) % 16) * 0.85);
      return {
        id: id(), field_code: nextCode('FLD'), farmer_id: farmer.id, village_id: farmer.village_id,
        name: `${PLOT_PREFIXES[(i + p) % PLOT_PREFIXES.length]} Plot ${p + 1}`,
        area_acres: area, original_input_value: area, original_input_unit: 'ACRE',
        crop_type: ['Wheat', 'Soybean'].includes(crop) ? crop.toUpperCase() : 'OTHERS',
        location_notes: `Crop: ${crop}`,
      };
    }),
  );

  // Operators, small tools and spare parts
  await insertRows(
    client, 'operators',
    DEMO_OPERATORS.map(([operator_code, full_name, mobile_number, active]) => ({
      operator_code, full_name, mobile_number, wage_type: 'HOURLY', hourly_wage: 120,
      employment_status: active ? 'ACTIVE' : 'INACTIVE', is_available: active,
    })),
    'ON CONFLICT DO NOTHING',
  );
  const toolCategory = (await client.query(`SELECT id FROM equipment_categories WHERE code = 'SMALL_TOOL'`)).rows[0].id;
  await insertRows(
    client, 'equipment',
    DEMO_TOOLS.map(([equipment_code, name, notes]) => ({
      equipment_code, name, notes, category_id: toolCategory, default_deposit_amt: 1000,
    })),
    'ON CONFLICT DO NOTHING',
  );
  const parts = DEMO_PARTS.map(([name, current_stock, min_stock_level, category, unit, unit_cost], i) => ({
    id: id(), part_code: `SP-${101 + i}`, name, category, unit, current_stock, min_stock_level, unit_cost,
  }));
  await insertRows(client, 'spare_parts', parts);

  const operators = (
    await client.query(
      `SELECT id, wage_type, hourly_wage::float, daily_wage::float FROM operators o
       WHERE employment_status = 'ACTIVE'
         AND NOT EXISTS (SELECT 1 FROM booking_allocations ba WHERE ba.operator_id = o.id AND ba.status = 'ACTIVE')
       ORDER BY operator_code LIMIT 9`,
    )
  ).rows;

  // Equipment with the default rate for its category. Anything already booked or in use is left alone.
  const equipmentRows = (
    await client.query(
      `SELECT e.id, e.equipment_code AS code, e.name, e.hour_meter_reading::float AS meter,
              rs.id AS service_id, rs.name AS service_name, rc.billing_unit AS unit, rc.rate_amount::float AS rate,
              e.status = 'AVAILABLE' AND NOT EXISTS (
                SELECT 1 FROM booking_allocations ba WHERE ba.equipment_id = e.id AND ba.status = 'ACTIVE'
              ) AS free
       FROM equipment e
       LEFT JOIN rental_services rs ON rs.equipment_category_id = e.category_id
       LEFT JOIN rate_cards rc ON rc.rental_service_id = rs.id AND rc.farmer_group_id IS NULL AND rc.is_active
       ORDER BY e.equipment_code`,
    )
  ).rows;
  const equipment = new Map<string, any>(equipmentRows.map((e) => [e.code, e]));
  const freeUnits = (...codes: string[]) => codes.map((code) => equipment.get(code)).filter((e) => e?.free);
  const [brokenTractor, ...tractors] = freeUnits(
    'TR-003', 'TR-001', 'TR-002', 'TR-004', 'TR-005', 'TR-006', 'TR-007', 'TR-008',
  );
  const machines = [
    ...tractors.slice(0, 3),
    ...freeUnits('SD-001', 'SD-002', 'SD-003', 'SD-004', 'SD-005').slice(0, 3),
    ...freeUnits('CH-001', 'CH-002', 'SR-001', 'SR-002'),
  ];
  if (machines.length < 2) {
    console.log('Demo data skipped: too few machines are free.');
    return;
  }

  const bookings: Row[] = [];
  const allocations: Row[] = [];
  const jobs: Row[] = [];
  const measurements: Row[] = [];
  const confirmations: Row[] = [];
  const workLogs: Row[] = [];
  const fuelRecords: Row[] = [];
  const rentals: Row[] = [];
  const invoices: Row[] = [];
  const invoiceItems: Row[] = [];
  const payments: Row[] = [];
  const ledger: Array<{
    farmer_id: string; entry_type: string; invoice_id: string; payment_id: string | null;
    debit_amount: number; credit_amount: number; entry_date: Date; description: string; created_by_id: string;
  }> = [];

  const addBooking = (
    farmerIndex: number, machine: any, start: Date, end: Date, status: string, note: string, fieldIndex = 0,
  ) => {
    const farmer = farmers[farmerIndex % farmers.length];
    const farmerFields = fields.filter((f) => f.farmer_id === farmer.id);
    const field = farmerFields[fieldIndex % farmerFields.length];
    const cancelled = status === 'CANCELLED';
    const created = addDays(start < now ? start : now, -3);
    const booking = {
      id: id(), booking_code: nextCode('BKG'), farmer_id: farmer.id, field_id: field.id,
      village_id: field.village_id, rental_service_id: machine.service_id, requested_equipment_id: machine.id,
      required_date: start, preferred_start_time: start, preferred_end_time: end,
      estimated_duration_mins: (end.getTime() - start.getTime()) / 60000,
      field_area_acres: field.area_acres, crop_type: field.crop_type, season: getSeasonFromDate(start),
      billing_unit: machine.unit, agreed_rate: machine.rate, status, special_instructions: note,
      cancellation_reason: cancelled ? note : null, cancelled_at: cancelled ? start : null,
      created_by_id: adminId, created_at: created, updated_at: end < now ? end : created,
    };
    bookings.push(booking);
    return { booking, farmer, field };
  };

  const addJob = (
    bookingId: string, machine: any, operator: any, start: Date, end: Date, status: string,
    remarks: string | null = null, downtime = 0,
  ) => {
    const ended = status === 'COMPLETED' || status === 'SUBMITTED';
    const allocation = {
      id: id(), booking_id: bookingId, equipment_id: machine.id, operator_id: operator.id,
      scheduled_start: start, scheduled_end: end, travel_buffer_before_mins: 20, travel_buffer_after_mins: 20,
      blocked_start: new Date(start.getTime() - 20 * 60000), blocked_end: new Date(end.getTime() + 20 * 60000),
      status: ended ? 'COMPLETED' : 'ACTIVE', created_by_id: adminId,
    };
    const job = {
      id: id(), job_code: nextCode('JOB'), booking_id: bookingId, allocation_id: allocation.id,
      equipment_id: machine.id, operator_id: operator.id, status,
      actual_start_time: status === 'ASSIGNED' ? null : start, actual_end_time: ended ? end : null,
      submitted_at: ended ? end : null, completed_at: status === 'COMPLETED' ? end : null,
      downtime_minutes: downtime, downtime_reason: downtime ? 'Short machine stoppage' : null,
      operator_remarks: remarks, ready_for_billing: ended,
    };
    allocations.push(allocation);
    jobs.push(job);
    return job;
  };

  const addInvoice = (
    details: Row & { farmer_id: string; invoice_date: Date; total_amount: number }, paid: number,
  ) => {
    const outstanding = roundMoney(details.total_amount - paid);
    const invoice = {
      ...details, id: id(), invoice_number: nextCode('INV'), due_date: addDays(details.invoice_date, 15),
      amount_paid: paid, outstanding_balance: outstanding,
      status: outstanding === 0 ? 'PAID' : paid > 0 ? 'PARTIALLY_PAID' : 'ISSUED', created_by_id: adminId,
    };
    invoices.push(invoice);
    if (details.total_amount > 0) {
      ledger.push({
        farmer_id: details.farmer_id, entry_type: 'INVOICE_DEBIT', invoice_id: invoice.id, payment_id: null,
        debit_amount: details.total_amount, credit_amount: 0, entry_date: details.invoice_date,
        description: `Invoice ${invoice.invoice_number}`, created_by_id: adminId,
      });
    }
    return invoice;
  };

  // 80 finished jobs, one every second day. The last 5 still wait for the farmer's confirmation.
  const methods = ['UPI', 'CASH', 'ADJUSTMENT'];
  for (let i = 0; i < 80; i++) {
    const machine = machines[i % machines.length];
    const operator = operators[i % operators.length];
    const start = at(-(165 - i * 2), 7);
    const end = at(-(165 - i * 2), 14);
    const confirmed = i < 75;
    const downtime = i % 6 === 0 ? 30 : 0; // minutes
    const { booking, farmer, field } = addBooking(
      i, machine, start, end, confirmed ? 'COMPLETED' : 'IN_PROGRESS',
      `Scheduled ${machine.service_name} job for ${villageName(i)}`, i,
    );
    const job = addJob(
      booking.id, machine, operator, start, end, confirmed ? 'COMPLETED' : 'SUBMITTED',
      confirmed ? 'Work verified on field' : 'Awaiting farmer confirmation', downtime,
    );

    const hours = 4 + (i % 5) * 0.5;
    const startMeter = machine.meter;
    machine.meter = roundMoney(startMeter + hours);
    measurements.push({
      job_id: job.id, start_hour_meter: startMeter, end_hour_meter: machine.meter,
      total_operating_hours: hours, billable_hours: hours - downtime / 60,
      completed_area_acres: field.area_acres, billable_acres: field.area_acres,
      original_area_input: field.area_acres, original_area_unit: 'ACRE', recorded_at: end,
    });
    let wage = 0;
    if (operator.wage_type === 'HOURLY') wage = roundMoney(hours * operator.hourly_wage);
    if (operator.wage_type === 'DAILY') wage = operator.daily_wage;
    workLogs.push({
      operator_id: operator.id, job_id: job.id, work_date: end, hours_worked: hours,
      calculated_wage: wage, remarks: `Auto-logged from job ${job.job_code}`,
    });
    if (confirmed) {
      confirmations.push({ job_id: job.id, farmer_id: farmer.id, status: 'APPROVED', confirmed_at: end });
    }
    if (i % 2 === 0) {
      const litres = 18 + (i % 7) * 6.5;
      fuelRecords.push({
        fuel_code: nextCode('FUL'), equipment_id: machine.id, job_id: job.id, operator_id: operator.id,
        refill_date: start, quantity_liters: litres, rate_per_liter: 95, total_cost: roundMoney(litres * 95),
        meter_reading: startMeter, supplier_name: i % 4 === 0 ? 'Indore HP Pump' : 'Field diesel can',
      });
    }

    // Jobs 68-74 are confirmed but not billed yet
    if (i >= 68) continue;
    const bill = calculateJobBilling({
      billingUnit: machine.unit as BillingUnit, agreedRate: machine.rate,
      startHourMeter: startMeter, endHourMeter: machine.meter, downtimeHours: downtime / 60,
      completedAreaAcres: field.area_acres,
      discountAmount: i % 10 === 0 ? 500 : 0,
    });
    // 65% paid, 20% half paid, 15% unpaid
    const bucket = i % 20;
    const paid = bucket < 13 ? bill.totalAmount : bucket < 17 ? roundMoney(bill.totalAmount / 2) : 0;
    const invoice = addInvoice(
      {
        source_type: 'JOB', farmer_id: farmer.id, booking_id: booking.id, job_id: job.id, tool_rental_id: null,
        invoice_date: end, field_area_acres: field.area_acres, total_operating_hours: hours,
        applied_rate: machine.rate, billing_unit: machine.unit, rental_amount: bill.rentalAmount,
        additional_charges: 0, discount_amount: bill.discountAmount, deposit_adjustment: 0,
        total_amount: bill.totalAmount,
      },
      paid,
    );
    invoiceItems.push({
      invoice_id: invoice.id, description: `${machine.service_name} (${machine.code})`, item_type: 'RENTAL',
      quantity: bill.billableQuantity, unit: bill.unitLabel, unit_rate: machine.rate, amount: bill.rentalAmount,
    });
    if (paid > 0) {
      const method = methods[(bucket < 13 ? i : i + 1) % methods.length];
      const payment = {
        id: id(), payment_code: nextCode('PAY'), farmer_id: farmer.id, invoice_id: invoice.id, amount_paid: paid,
        payment_method: method, transaction_ref: `REF-${invoice.invoice_number}`,
        payment_date: end, recorded_by_id: adminId,
      };
      payments.push(payment);
      ledger.push({
        farmer_id: farmer.id, entry_type: 'PAYMENT_CREDIT', invoice_id: invoice.id, payment_id: payment.id,
        debit_amount: 0, credit_amount: paid, entry_date: end,
        description: `Payment ${payment.payment_code} received via ${method} for ${invoice.invoice_number}`,
        created_by_id: adminId,
      });
    }
  }

  // 2 running today, 10 scheduled over the next 10 days, 2 stuck on the broken tractor
  for (let i = 0; i < 2; i++) {
    const [start, end] = [at(0, 7), at(0, 19)];
    const { booking } = addBooking(80 + i, machines[i], start, end, 'IN_PROGRESS', 'Field work actively running');
    const job = addJob(booking.id, machines[i], operators[i], start, end, 'IN_PROGRESS');
    measurements.push({
      job_id: job.id, start_hour_meter: machines[i].meter, end_hour_meter: null,
      total_operating_hours: 0, billable_hours: 0, completed_area_acres: 0, billable_acres: 0,
      original_area_input: null, original_area_unit: null, recorded_at: start,
    });
  }
  for (let i = 0; i < 10; i++) {
    const machine = machines[(i + 2) % machines.length];
    const [start, end] = [at(i + 1, 8), at(i + 1, 15)];
    const { booking } = addBooking(82 + i, machine, start, end, 'SCHEDULED', 'Confirmed slot');
    addJob(booking.id, machine, operators[(i + 2) % operators.length], start, end, 'ASSIGNED');
  }
  for (let i = 0; i < 2; i++) {
    const [start, end] = [at(i + 1, 16), at(i + 1, 20)];
    const note = 'Needs rescheduling: affected by clutch plate breakdown';
    const { booking } = addBooking(92 + i, brokenTractor, start, end, 'SCHEDULED', note);
    addJob(booking.id, brokenTractor, operators[(i + 7) % operators.length], start, end, 'ASSIGNED');
  }

  // 8 new requests and 5 cancellations
  for (let i = 0; i < 8; i++) {
    const note = i % 2 === 0 ? `Phone enquiry - ${villageName(94 + i)} Group` : 'Phone enquiry';
    const { booking } = addBooking(94 + i, machines[(i + 4) % machines.length], at(i + 3, 9), at(i + 3, 14), 'PENDING', note);
    booking.created_at = at(-1 - ((i * 3) % 7), 10);
  }
  for (let i = 0; i < 5; i++) {
    addBooking(50 + i, machines[i], at(-(20 + i), 9), at(-(20 + i), 13), 'CANCELLED', 'Rescheduled by farmer');
  }

  // Tool rentals: 2 overdue, 2 active, 8 returned
  const addRental = (
    code: string, farmerIndex: number, issued: Date, due: Date, remarks: string, returned?: Date, damage = 0,
  ) => {
    const farmerId = farmers[farmerIndex % farmers.length].id;
    const tool = equipment.get(code);
    const charges = returned
      ? calculateToolReturnCharges({
          dailyRate: 300, lateFeePerDay: 100, depositAmount: 1000, issueDate: issued,
          expectedReturnDate: due, actualReturnDate: returned, damageCharge: damage,
        })
      : null;
    const rental = {
      id: id(), rental_code: nextCode('TRL'), equipment_id: tool.id, farmer_id: farmerId,
      issue_date: issued, expected_return_date: due, actual_return_date: returned ?? null,
      daily_rate: 300, late_fee_per_day: 100, deposit_amount: 1000,
      checkout_condition: 'GOOD', return_condition: returned ? (damage ? 'FAIR' : 'GOOD') : null,
      rental_days: charges?.rentalDays ?? 1, late_days: charges?.lateDays ?? 0,
      base_rental_charge: charges?.baseRentalCharge ?? 0, late_fee_amount: charges?.lateFeeAmount ?? 0,
      damage_charge: charges?.damageCharge ?? 0, total_charges: charges?.totalCharges ?? 0,
      deposit_deducted: charges?.depositDeducted ?? 0, refundable_balance: charges?.refundableBalance ?? 0,
      additional_due: charges?.additionalDue ?? 0,
      status: returned ? 'RETURNED' : due < now ? 'OVERDUE' : 'CHECKED_OUT',
      checkout_remarks: remarks, return_remarks: returned ? (damage ? 'Minor crack' : 'Clean, no damage') : null,
      issued_by_id: adminId, returned_by_id: returned ? adminId : null,
    };
    rentals.push(rental);
    if (!returned || !charges) return;

    const invoice = addInvoice(
      {
        source_type: 'TOOL_RENTAL', farmer_id: farmerId, booking_id: null, job_id: null, tool_rental_id: rental.id,
        invoice_date: returned, field_area_acres: null, total_operating_hours: null,
        applied_rate: 300, billing_unit: 'DAY', rental_amount: charges.baseRentalCharge,
        additional_charges: roundMoney(charges.lateFeeAmount + charges.damageCharge), discount_amount: 0,
        deposit_adjustment: charges.depositDeducted, total_amount: charges.additionalDue,
      },
      0,
    );
    const addItem = (description: string, item_type: string, quantity: number, unit: string, unit_rate: number) =>
      invoiceItems.push({
        invoice_id: invoice.id, description, item_type, quantity, unit, unit_rate, amount: quantity * unit_rate,
      });
    addItem(`${tool.name} (${code}) rental`, 'RENTAL', charges.rentalDays, 'DAY', 300);
    if (charges.lateDays) addItem(`Late return fee (${charges.lateDays} day(s))`, 'LATE_FEE', charges.lateDays, 'DAY', 100);
    if (damage) addItem('Damage / Repair Charge', 'DAMAGE', 1, 'FLAT', damage);
  };
  const [sprayer] = freeUnits('BS-001', 'BS-002', 'BS-003', 'BS-004', 'BS-005');
  const [cutter] = freeUnits('ST-001', 'ST-002', 'ST-004');
  if (sprayer) addRental(sprayer.code, 2, at(-6, 9), at(-3, 9), 'Full battery, clean nozzle');
  addRental('ST-005', 10, at(-5, 9), at(-1, 9), 'Good working condition');
  if (cutter) addRental(cutter.code, 15, at(-1, 9), at(2, 9), 'Blades sharp, guard intact');
  addRental('ST-006', 22, at(-1, 17), at(3, 9), 'Calibrated probe');
  ['ST-003', 'ST-007', 'ST-008', 'ST-009', 'ST-010', 'ST-011', 'BS-001', 'ST-005'].forEach((code, i) => {
    const due = at(-(27 + i * 5), 9);
    const returned = i % 3 === 0 ? addDays(due, 1) : due;
    addRental(code, i * 7 + 3, at(-(30 + i * 5), 9), due, 'Good', returned, i === 5 ? 100 : 0);
  });

  // Maintenance: 17 finished services or repairs and 1 open breakdown
  const maintenance: Row[] = [];
  const partUsage: Row[] = [];
  const addMaintenance = (
    machine: any, type: string, problem: string, mechanic: string, labor: number, date: Date,
    part?: (typeof parts)[number],
  ) => {
    const open = type === 'BREAKDOWN';
    const partsCost = part?.unit_cost ?? 0;
    const record = {
      id: id(), maintenance_code: nextCode('MNT'), equipment_id: machine.id, maintenance_type: type,
      problem_description: problem, reported_date: date, reported_by_id: adminId, assigned_mechanic: mechanic,
      status: open ? 'ASSIGNED' : 'COMPLETED', labor_cost: labor, parts_cost: partsCost,
      total_repair_cost: labor + partsCost, completion_date: open ? null : date,
    };
    maintenance.push(record);
    if (part) {
      partUsage.push({
        maintenance_record_id: record.id, spare_part_id: part.id, quantity_used: 1,
        unit_cost: partsCost, total_cost: partsCost, used_at: date,
        remarks: open ? 'Used during clutch inspection' : 'Routine maintenance replacement',
      });
    }
  };
  for (let i = 0; i < 17; i++) {
    const repair = i % 6 === 0;
    addMaintenance(
      machines[i % machines.length], repair ? 'REPAIR' : 'PREVENTIVE',
      repair ? 'Replaced worn belt & calibrated' : 'Scheduled oil, filter & greasing service',
      i % 2 === 0 ? 'Indore Agri Workshop' : 'Raju Mechanic', 1800 + (i % 5) * 650,
      at(-(150 - i * 8), 10), i < 14 ? parts[i] : undefined,
    );
  }
  addMaintenance(
    brokenTractor, 'BREAKDOWN', 'Clutch plate slipping under load; replacement ordered', 'Shankar Garage', 4500,
    at(-1, 10), parts[1],
  );

  // Running khata balance per farmer, in date order
  const farmerById = new Map(farmers.map((f) => [f.id, f]));
  const ledgerRows = ledger
    .sort((a, b) => a.entry_date.getTime() - b.entry_date.getTime())
    .map((entry) => {
      const farmer = farmerById.get(entry.farmer_id)!;
      farmer.outstanding_balance = roundMoney(farmer.outstanding_balance + entry.debit_amount - entry.credit_amount);
      return { ...entry, balance_after: farmer.outstanding_balance };
    });

  await insertRows(client, 'farmers', farmers);
  await insertRows(client, 'fields', fields);
  await insertRows(client, 'bookings', bookings);
  await insertRows(client, 'booking_allocations', allocations);
  await insertRows(client, 'jobs', jobs);
  await insertRows(client, 'job_measurements', measurements);
  await insertRows(client, 'farmer_confirmations', confirmations);
  await insertRows(client, 'operator_work_logs', workLogs);
  await insertRows(client, 'fuel_records', fuelRecords);
  await insertRows(client, 'tool_rentals', rentals);
  await insertRows(client, 'invoices', invoices);
  await insertRows(client, 'invoice_items', invoiceItems);
  await insertRows(client, 'payments', payments);
  await insertRows(client, 'farmer_ledger', ledgerRows);
  await insertRows(client, 'maintenance_records', maintenance);
  await insertRows(client, 'spare_part_usage', partUsage);

  // Leave machines and tools in the state their jobs and rentals imply
  for (const machine of machines) {
    await client.query('UPDATE equipment SET hour_meter_reading = $1 WHERE id = $2', [machine.meter, machine.id]);
  }
  await client.query(
    `UPDATE equipment e SET status = (CASE
       WHEN e.id = $1 THEN 'UNDER_MAINTENANCE'
       WHEN EXISTS (SELECT 1 FROM jobs j WHERE j.equipment_id = e.id AND j.status = 'IN_PROGRESS')
         OR EXISTS (SELECT 1 FROM tool_rentals t WHERE t.equipment_id = e.id AND t.status <> 'RETURNED') THEN 'IN_USE'
       WHEN EXISTS (SELECT 1 FROM jobs j WHERE j.equipment_id = e.id AND j.status = 'ASSIGNED') THEN 'RESERVED'
       ELSE 'AVAILABLE' END)::"EquipmentStatus"
     WHERE e.status = 'AVAILABLE'`,
    [brokenTractor.id],
  );
  // Two machines past their service hours, so maintenance alerts have something to show
  await client.query(
    'UPDATE equipment SET next_service_due_hours = hour_meter_reading - 15 WHERE id = ANY($1)',
    [machines.slice(1, 3).map((m) => m.id)],
  );

  console.log(`Demo data added: ${farmers.length} farmers, ${bookings.length} bookings, ${invoices.length} invoices.`);
  console.log('Extra demo logins (same password): vikram (manager) / pooja (accountant)');
}

seed();
