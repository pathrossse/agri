import { z } from 'zod';
import {
  AreaUnit,
  BillingUnit,
  BookingStatus,
  ConfirmationStatus,
  CropType,
  SeasonType,
} from '../types/enums';

export const createRateCardSchema = z.object({
  rentalServiceId: z.string().uuid(),
  farmerGroupId: z.string().uuid().optional().nullable(),
  billingUnit: z.nativeEnum(BillingUnit),
  rateAmount: z.coerce.number().min(0),
  depositAmount: z.coerce.number().min(0).default(0),
  effectiveFrom: z.string().optional(),
  effectiveTo: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const createBookingSchema = z.object({
  farmerId: z.string().uuid(),
  fieldId: z.string().uuid(),
  rentalServiceId: z.string().uuid(),
  requestedEquipmentId: z.string().uuid().optional().nullable(),
  preferredOperatorId: z.string().uuid().optional().nullable(),
  requiredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  preferredStartTime: z.string().datetime(),
  estimatedDurationMins: z.coerce.number().int().min(30).max(1440).default(120),
  cropType: z.nativeEnum(CropType).optional(),
  season: z.nativeEnum(SeasonType).optional(),
  agreedRateOverride: z.coerce.number().min(0).optional(),
  specialInstructions: z.string().optional().nullable(),
});

export const updateBookingSchema = z.object({
  requestedEquipmentId: z.string().uuid().optional().nullable(),
  preferredOperatorId: z.string().uuid().optional().nullable(),
  requiredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  preferredStartTime: z.string().datetime().optional(),
  estimatedDurationMins: z.coerce.number().int().min(30).max(1440).optional(),
  specialInstructions: z.string().optional().nullable(),
  status: z.nativeEnum(BookingStatus).optional(),
});

export const cancelBookingSchema = z.object({
  reason: z.string().min(3, 'Cancellation reason is required'),
});

export const overridePrioritySchema = z.object({
  priorityScore: z.coerce.number().min(0).max(200),
  reason: z.string().min(5, 'Reason for manual priority override is required'),
});

export const allocateBookingSchema = z.object({
  bookingId: z.string().uuid(),
  equipmentId: z.string().uuid(),
  operatorId: z.string().uuid(),
  scheduledStart: z.string().datetime(),
  scheduledEnd: z.string().datetime(),
  overrideReason: z.string().optional().nullable(),
});

export const schedulingOptionsSchema = z.object({
  bookingId: z.string().uuid(),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
});

export const rescheduleAllocationSchema = z.object({
  equipmentId: z.string().uuid().optional(),
  operatorId: z.string().uuid().optional(),
  scheduledStart: z.string().datetime(),
  scheduledEnd: z.string().datetime(),
  reason: z.string().min(3, 'Reschedule reason is required'),
});

export const startJobSchema = z.object({
  actualStartTime: z.string().datetime().optional(),
  startHourMeter: z.coerce.number().min(0),
  operatorRemarks: z.string().optional().nullable(),
});

export const submitJobSchema = z.object({
  actualEndTime: z.string().datetime().optional(),
  endHourMeter: z.coerce.number().min(0),
  completedAreaValue: z.coerce.number().min(0).default(0),
  completedAreaUnit: z.nativeEnum(AreaUnit).default(AreaUnit.ACRE),
  downtimeMinutes: z.coerce.number().int().min(0).default(0),
  downtimeReason: z.string().optional().nullable(),
  operatorRemarks: z.string().optional().nullable(),
});

export const updateJobSchema = z.object({
  completedAreaAcres: z.coerce.number().positive().optional(),
  downtimeMinutes: z.coerce.number().int().min(0).optional(),
  operatorRemarks: z.string().optional().nullable(),
});

export const farmerConfirmationSchema = z.object({
  status: z.nativeEnum(ConfirmationStatus),
  disputeReason: z.string().optional().nullable(),
  remarks: z.string().optional().nullable(),
  recordedMethod: z.string().max(40).default('IN_APP'),
  autoGenerateInvoice: z.boolean().default(true),
});

export const createFuelRecordSchema = z.object({
  equipmentId: z.string().uuid(),
  jobId: z.string().uuid().optional().nullable(),
  operatorId: z.string().uuid().optional().nullable(),
  refillDate: z.string().datetime().optional(),
  quantityLiters: z.coerce.number().positive(),
  ratePerLiter: z.coerce.number().min(0).optional().nullable(),
  totalCost: z.coerce.number().min(0),
  meterReading: z.coerce.number().min(0),
  supplierName: z.string().max(150).optional().nullable(),
  remarks: z.string().optional().nullable(),
});
