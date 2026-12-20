import { Router } from 'express';
import { z } from 'zod';
import { DbClient, query, queryOne, withTransaction } from '../config/db';
import { authRateLimiter } from '../middleware/rateLimit.middleware';
import { validate } from '../middleware/validate.middleware';
import { bookingService } from '../services/booking.service';
import { convertAreaToAcres } from '../utils/area';
import { generateDocumentCode } from '../utils/codeGenerator';
import { asyncHandler, indiaTime } from '../utils/date';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { sendCreated, sendSuccess, toNum } from '../utils/response';
import { AreaUnit, CropType, Language, SeasonType } from '../types/enums';

const router = Router();

const lookupSchema = z.object({
  mobileNumber: z.string().trim().min(10, 'Enter a valid 10-digit mobile number').max(20),
});

const registerCustomerSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  mobileNumber: z.string().trim().min(10).max(20),
  villageId: z.string().uuid(),
  preferredLanguage: z.nativeEnum(Language).default(Language.HI),
  fieldName: z.string().trim().min(1).max(150).optional(),
  areaValue: z.coerce.number().positive().optional(),
  areaUnit: z.nativeEnum(AreaUnit).default(AreaUnit.ACRE),
  cropType: z.nativeEnum(CropType).default(CropType.WHEAT),
});

const createCustomerBookingSchema = z.object({
  farmerId: z.string().uuid(),
  fieldId: z.string().uuid(),
  rentalServiceId: z.string().uuid(),
  requestedEquipmentId: z.string().uuid().optional().nullable(),
  requiredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  preferredStartTime: z.string().min(4).max(40),
  estimatedDurationMins: z.coerce.number().int().min(30).max(1440).default(120),
  cropType: z.nativeEnum(CropType).default(CropType.WHEAT),
  season: z.nativeEnum(SeasonType).default(SeasonType.RABI),
  specialInstructions: z.string().max(500).optional().nullable(),
});

const createCustomerFieldSchema = z.object({
  farmerId: z.string().uuid(),
  villageId: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Field name is required').max(150),
  areaValue: z.coerce.number().positive('Area must be greater than 0'),
  areaUnit: z.nativeEnum(AreaUnit).default(AreaUnit.ACRE),
  cropType: z.nativeEnum(CropType).default(CropType.WHEAT),
  locationNotes: z.string().max(500).optional().nullable(),
});

interface NewField {
  farmerId: string;
  name: string;
  areaValue: number;
  areaUnit: AreaUnit;
  cropType: CropType;
  locationNotes?: string | null;
}

async function insertField(client: DbClient, village: any, data: NewField) {
  const area = convertAreaToAcres(data.areaValue, data.areaUnit, toNum(village.bigha_to_acre_factor, 0.62));
  const fieldCode = await generateDocumentCode(client, 'FLD');
  return queryOne<any>(
    `INSERT INTO fields (field_code, farmer_id, village_id, name, area_acres, original_input_value, original_input_unit, conversion_factor_used, crop_type, location_notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id, field_code AS "fieldCode", name, area_acres AS "areaAcres", crop_type AS "cropType", village_id AS "villageId"`,
    [
      fieldCode,
      data.farmerId,
      village.id,
      data.name,
      area.areaAcres,
      data.areaValue,
      data.areaUnit,
      area.conversionFactorUsed,
      data.cropType,
      data.locationNotes ?? null,
    ],
    client,
  );
}

// Public catalog: services, rates, equipment summary, and villages
router.get(
  '/catalog',
  asyncHandler(async (_req, res) => {
    const [servicesRes, equipmentRes, villagesRes] = await Promise.all([
      query(
        `SELECT rs.id, rs.code, rs.name, rs.description, rs.billing_unit AS "billingUnit",
                COALESCE(
                  (SELECT rc.rate_amount FROM rate_cards rc
                   WHERE rc.rental_service_id = rs.id AND rc.farmer_group_id IS NULL AND rc.is_active = true
                   ORDER BY rc.effective_from DESC LIMIT 1),
                  0
                ) AS "rateAmount",
                COALESCE(
                  (SELECT rc.deposit_amount FROM rate_cards rc
                   WHERE rc.rental_service_id = rs.id AND rc.farmer_group_id IS NULL AND rc.is_active = true
                   ORDER BY rc.effective_from DESC LIMIT 1),
                  0
                ) AS "depositAmount"
         FROM rental_services rs
         WHERE rs.is_active = true
         ORDER BY rs.name ASC`,
      ),
      query(
        `SELECT e.id, e.equipment_code AS "equipmentCode", e.name, e.brand, e.model_name AS "modelName",
                e.status, c.name AS "categoryName", c.code AS "categoryCode", c.is_small_tool AS "isSmallTool"
         FROM equipment e
         JOIN equipment_categories c ON c.id = e.category_id
         WHERE e.is_active = true AND e.status <> 'OUT_OF_SERVICE'
         ORDER BY c.name ASC, e.name ASC`,
      ),
      query(
        `SELECT id, name, district, state, bigha_to_acre_factor AS "bighaToAcreFactor"
         FROM villages
         WHERE is_active = true
         ORDER BY name ASC`,
      ),
    ]);

    return sendSuccess(res, {
      services: servicesRes.rows,
      equipment: equipmentRes.rows,
      villages: villagesRes.rows,
    });
  }),
);

// Lookup customer (farmer) portal view by mobile number
router.post(
  '/lookup',
  authRateLimiter,
  validate({ body: lookupSchema }),
  asyncHandler(async (req, res) => {
    const mobile = req.body.mobileNumber.replace(/\s+/g, '');
    const farmer = await queryOne<any>(
      `SELECT f.id, f.farmer_code AS "farmerCode", f.full_name AS "fullName",
              f.mobile_number AS "mobileNumber", f.preferred_language AS "preferredLanguage",
              f.outstanding_balance AS "outstandingBalance", f.status,
              v.id AS "villageId", v.name AS "villageName", v.district
       FROM farmers f
       JOIN villages v ON v.id = f.village_id
       WHERE f.mobile_number = $1 OR RIGHT(REGEXP_REPLACE(f.mobile_number, '\\D', '', 'g'), 10) = RIGHT(REGEXP_REPLACE($1, '\\D', '', 'g'), 10)
       LIMIT 1`,
      [mobile],
    );

    if (!farmer) {
      throw new NotFoundError('No farmer account found with this mobile number. Register below to get started.');
    }

    const [fieldsRes, bookingsRes, invoicesRes] = await Promise.all([
      query(
        `SELECT id, field_code AS "fieldCode", name, area_acres AS "areaAcres",
                crop_type AS "cropType", village_id AS "villageId"
         FROM fields
         WHERE farmer_id = $1
         ORDER BY created_at DESC`,
        [farmer.id],
      ),
      query(
        `SELECT b.id, b.booking_code AS "bookingCode", b.required_date AS "requiredDate",
                b.preferred_start_time AS "preferredStartTime", b.preferred_end_time AS "preferredEndTime",
                b.field_area_acres AS "fieldAreaAcres", b.crop_type AS "cropType",
                b.billing_unit AS "billingUnit", b.agreed_rate AS "agreedRate", b.status,
                b.special_instructions AS "specialInstructions",
                fld.name AS "fieldName", rs.name AS "serviceName",
                eq.name AS "equipmentName"
         FROM bookings b
         JOIN fields fld ON fld.id = b.field_id
         JOIN rental_services rs ON rs.id = b.rental_service_id
         LEFT JOIN equipment eq ON eq.id = b.requested_equipment_id
         WHERE b.farmer_id = $1
         ORDER BY b.created_at DESC
         LIMIT 50`,
        [farmer.id],
      ),
      query(
        `SELECT id, invoice_number AS "invoiceNumber", invoice_date AS "invoiceDate",
                due_date AS "dueDate", source_type AS "sourceType", status,
                total_amount AS "totalAmount", amount_paid AS "amountPaid",
                outstanding_balance AS "outstandingBalance"
         FROM invoices
         WHERE farmer_id = $1
         ORDER BY invoice_date DESC
         LIMIT 50`,
        [farmer.id],
      ),
    ]);

    return sendSuccess(res, {
      farmer,
      fields: fieldsRes.rows,
      bookings: bookingsRes.rows,
      invoices: invoicesRes.rows,
    });
  }),
);

// Self-registration for a new farmer (+ optional first field)
router.post(
  '/register',
  authRateLimiter,
  validate({ body: registerCustomerSchema }),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const village = await queryOne<any>('SELECT * FROM villages WHERE id = $1 AND is_active = true', [
      data.villageId,
    ]);
    if (!village) throw new NotFoundError('Selected village not found');

    const existing = await queryOne<any>(
      `SELECT id FROM farmers
       WHERE RIGHT(REGEXP_REPLACE(mobile_number, '\\D', '', 'g'), 10) = RIGHT(REGEXP_REPLACE($1, '\\D', '', 'g'), 10)
       LIMIT 1`,
      [data.mobileNumber],
    );
    if (existing) {
      throw new ConflictError('A farmer account with this mobile number already exists. Use lookup instead.');
    }

    const result = await withTransaction(async (client) => {
      const farmerCode = await generateDocumentCode(client, 'FRM');
      const farmer = await queryOne<any>(
        `INSERT INTO farmers (farmer_code, full_name, mobile_number, village_id, preferred_language, status)
         VALUES ($1, $2, $3, $4, $5, 'ACTIVE')
         RETURNING id, farmer_code AS "farmerCode", full_name AS "fullName",
                   mobile_number AS "mobileNumber", preferred_language AS "preferredLanguage",
                   outstanding_balance AS "outstandingBalance", status, village_id AS "villageId"`,
        [farmerCode, data.fullName, data.mobileNumber, data.villageId, data.preferredLanguage],
        client,
      );

      let field = null;
      if (data.fieldName && data.areaValue) {
        field = await insertField(client, village, {
          ...data,
          farmerId: farmer.id,
          name: data.fieldName,
        });
      }

      return {
        farmer: { ...farmer, villageName: village.name, district: village.district },
        fields: field ? [field] : [],
      };
    });

    return sendCreated(res, result, 'Farmer account registered successfully');
  }),
);

// Add a field for an existing farmer from the customer portal
router.post(
  '/fields',
  authRateLimiter,
  validate({ body: createCustomerFieldSchema }),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const farmer = await queryOne<any>('SELECT * FROM farmers WHERE id = $1', [data.farmerId]);
    if (!farmer) throw new NotFoundError('Farmer not found');

    const villageId = data.villageId || farmer.village_id;
    const village = await queryOne<any>('SELECT * FROM villages WHERE id = $1 AND is_active = true', [
      villageId,
    ]);
    if (!village) throw new NotFoundError('Selected village not found');

    const field = await withTransaction((client) =>
      insertField(client, village, { ...data, farmerId: farmer.id }),
    );

    return sendCreated(res, field, 'Field registered successfully');
  }),
);

// Submit a booking request from the customer portal
router.post(
  '/bookings',
  authRateLimiter,
  validate({ body: createCustomerBookingSchema }),
  asyncHandler(async (req, res) => {
    const data = req.body;
    const [farmer, field, service] = await Promise.all([
      queryOne<any>(
        `SELECT f.*, fg.priority_weight AS group_priority_weight
         FROM farmers f LEFT JOIN farmer_groups fg ON fg.id = f.farmer_group_id
         WHERE f.id = $1`,
        [data.farmerId],
      ),
      queryOne<any>('SELECT * FROM fields WHERE id = $1', [data.fieldId]),
      queryOne<any>('SELECT * FROM rental_services WHERE id = $1 AND is_active = true', [
        data.rentalServiceId,
      ]),
    ]);

    if (!farmer) throw new NotFoundError('Farmer not found');
    if (!field) throw new NotFoundError('Field not found');
    if (field.farmer_id !== farmer.id) {
      throw new BadRequestError('Selected field does not belong to this farmer');
    }
    if (!service) throw new NotFoundError('Rental service not found or inactive');

    const resolved = await bookingService.resolveRate(service.id, farmer.farmer_group_id);
    const startDate = data.preferredStartTime.includes('T')
      ? new Date(data.preferredStartTime)
      : indiaTime(data.requiredDate, data.preferredStartTime);
    if (Number.isNaN(startDate.getTime())) {
      throw new BadRequestError('Invalid preferred start time');
    }
    const endDate = new Date(startDate.getTime() + data.estimatedDurationMins * 60000);
    const priorityScore = await bookingService.startingPriority(field.area_acres, farmer.group_priority_weight);

    const booking = await withTransaction(async (client) => {
      const bookingCode = await generateDocumentCode(client, 'BKG');
      return queryOne<any>(
        `INSERT INTO bookings (
           booking_code, farmer_id, field_id, village_id, rental_service_id,
           requested_equipment_id, required_date, preferred_start_time,
           estimated_duration_mins, preferred_end_time, field_area_acres,
           crop_type, season, billing_unit, agreed_rate, rate_source,
           status, priority_score, special_instructions
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'PENDING',$17,$18)
         RETURNING id, booking_code AS "bookingCode", required_date AS "requiredDate",
                   preferred_start_time AS "preferredStartTime", preferred_end_time AS "preferredEndTime",
                   field_area_acres AS "fieldAreaAcres", crop_type AS "cropType",
                   billing_unit AS "billingUnit", agreed_rate AS "agreedRate", status`,
        [
          bookingCode,
          farmer.id,
          field.id,
          field.village_id,
          service.id,
          data.requestedEquipmentId ?? null,
          data.requiredDate,
          startDate,
          data.estimatedDurationMins,
          endDate,
          field.area_acres,
          data.cropType,
          data.season,
          resolved.billingUnit,
          resolved.rate,
          resolved.source,
          priorityScore,
          data.specialInstructions ?? null,
        ],
        client,
      );
    });

    return sendCreated(res, booking, 'Booking request submitted. Our team will confirm shortly.');
  }),
);

export default router;
