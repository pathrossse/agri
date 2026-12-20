import { DbClient, pool, query, queryOne, withTransaction } from '../config/db';
import { AllocationStatus, EquipmentStatus, NotificationType } from '../types/enums';
import { generateDocumentCode } from '../utils/codeGenerator';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { auditService } from './audit.service';
import { notificationService, notificationTemplates } from './notification.service';
import { settingsService } from './settings.service';

const UNALLOCATABLE_STATUSES: string[] = [
  EquipmentStatus.UNDER_MAINTENANCE,
  EquipmentStatus.OUT_OF_SERVICE,
];

export const schedulingService = {
  async getTravelMinutes(client: DbClient, fromVillageId: string | null, toVillageId: string): Promise<number> {
    if (!fromVillageId || fromVillageId === toVillageId) return 0;
    const pair = await queryOne<{ estimated_minutes: number }>(
      'SELECT estimated_minutes FROM village_travel_times WHERE from_village_id = $1 AND to_village_id = $2',
      [fromVillageId, toVillageId],
      client,
    );
    if (pair) return pair.estimated_minutes;

    const dest = await queryOne<{ default_travel_mins: number }>(
      'SELECT default_travel_mins FROM villages WHERE id = $1',
      [toVillageId],
      client,
    );
    if (dest) return dest.default_travel_mins;
    return settingsService.getNumber('scheduling.default_travel_buffer_mins', 20);
  },

  /**
   * The time a job really takes out of a machine's day: the slot plus the drive from its previous
   * job (or where it stands now) and on to its next one.
   */
  async addTravel(
    client: DbClient,
    machine: { id: string; current_village_id: string | null },
    villageId: string,
    start: Date,
    end: Date,
  ) {
    const prevAlloc = await queryOne<{ village_id: string }>(
      `SELECT b.village_id FROM booking_allocations ba
       JOIN bookings b ON b.id = ba.booking_id
       WHERE ba.equipment_id = $1 AND ba.status = 'ACTIVE' AND ba.scheduled_end <= $2
       ORDER BY ba.scheduled_end DESC LIMIT 1`,
      [machine.id, start],
      client,
    );
    const travelBefore = await this.getTravelMinutes(client, prevAlloc?.village_id ?? machine.current_village_id, villageId);

    const nextAlloc = await queryOne<{ village_id: string }>(
      `SELECT b.village_id FROM booking_allocations ba
       JOIN bookings b ON b.id = ba.booking_id
       WHERE ba.equipment_id = $1 AND ba.status = 'ACTIVE' AND ba.scheduled_start >= $2
       ORDER BY ba.scheduled_start ASC LIMIT 1`,
      [machine.id, end],
      client,
    );
    const travelAfter = nextAlloc ? await this.getTravelMinutes(client, villageId, nextAlloc.village_id) : 0;

    return {
      travelBefore,
      travelAfter,
      blockedStart: new Date(start.getTime() - travelBefore * 60000),
      blockedEnd: new Date(end.getTime() + travelAfter * 60000),
    };
  },

  /** Which machines of the requested type, and which operators, can take a booking in this slot */
  async getOptions(bookingId: string, start: Date, end: Date) {
    if (!(end > start)) throw new BadRequestError('End time must be after start time');
    const booking = await queryOne<{ village_id: string; equipment_category_id: string }>(
      `SELECT b.village_id, rs.equipment_category_id
       FROM bookings b JOIN rental_services rs ON rs.id = b.rental_service_id
       WHERE b.id = $1`,
      [bookingId],
    );
    if (!booking) throw new NotFoundError('Booking not found');

    const [machines, operators, nearby] = await Promise.all([
      query<{ id: string; name: string; status: string; current_village_id: string | null }>(
        `SELECT id, name, status, current_village_id FROM equipment
         WHERE category_id = $1 AND is_active ORDER BY equipment_code`,
        [booking.equipment_category_id],
      ),
      query<{ id: string; name: string }>(
        `SELECT id, full_name AS name FROM operators
         WHERE employment_status = 'ACTIVE' AND is_available ORDER BY full_name`,
      ),
      // A day either side leaves room for any travel time
      query<{ equipment_id: string; operator_id: string; blocked_start: Date; blocked_end: Date; booking_code: string }>(
        `SELECT ba.equipment_id, ba.operator_id, ba.blocked_start, ba.blocked_end, b.booking_code
         FROM booking_allocations ba JOIN bookings b ON b.id = ba.booking_id
         WHERE ba.status = 'ACTIVE' AND ba.blocked_start < $2 AND ba.blocked_end > $1`,
        [new Date(start.getTime() - 86400000), new Date(end.getTime() + 86400000)],
      ),
    ]);

    return {
      operators: operators.rows,
      machines: await Promise.all(
        machines.rows.map(async (machine) => {
          const slot = await this.addTravel(pool, machine, booking.village_id, start, end);
          const clashes = nearby.rows.filter(
            (a) => a.blocked_start < slot.blockedEnd && a.blocked_end > slot.blockedStart,
          );
          const ownClash = clashes.find((a) => a.equipment_id === machine.id);
          const inService = UNALLOCATABLE_STATUSES.includes(machine.status);
          const busyOperators = new Set(clashes.map((a) => a.operator_id));
          return {
            id: machine.id,
            name: machine.name,
            available: !inService && !ownClash,
            reason: inService ? 'In service' : ownClash ? `Busy with ${ownClash.booking_code}` : null,
            travelBeforeMins: slot.travelBefore,
            travelAfterMins: slot.travelAfter,
            freeOperatorIds: operators.rows.filter((o) => !busyOperators.has(o.id)).map((o) => o.id),
          };
        }),
      ),
    };
  },

  async checkAvailability(params: {
    equipmentId?: string;
    operatorId?: string;
    villageId?: string;
    startTime: Date;
    endTime: Date;
    excludeAllocationId?: string;
  }) {
    if (params.endTime <= params.startTime) {
      throw new BadRequestError('End time must be after start time');
    }

    let equipmentAvailable = true;
    let equipmentConflicts: any[] = [];
    let equipmentIssue: string | null = null;

    if (params.equipmentId) {
      const eq = await queryOne<any>('SELECT * FROM equipment WHERE id = $1', [params.equipmentId]);
      if (!eq || !eq.is_active) {
        equipmentAvailable = false;
        equipmentIssue = 'Equipment not found or inactive';
      } else if (UNALLOCATABLE_STATUSES.includes(eq.status)) {
        equipmentAvailable = false;
        equipmentIssue = `Equipment is currently ${eq.status} and cannot be allocated`;
      } else {
        const res = await query(
          `SELECT ba.*, b.booking_code AS "bookingCode", v.name AS "villageName"
           FROM booking_allocations ba
           JOIN bookings b ON b.id = ba.booking_id
           JOIN villages v ON v.id = b.village_id
           WHERE ba.equipment_id = $1 AND ba.status = 'ACTIVE'
             AND ($4::uuid IS NULL OR ba.id <> $4)
             AND ba.blocked_start < $3 AND ba.blocked_end > $2`,
          [params.equipmentId, params.startTime, params.endTime, params.excludeAllocationId ?? null],
        );
        equipmentConflicts = res.rows;
        if (equipmentConflicts.length > 0) equipmentAvailable = false;
      }
    }

    let operatorAvailable = true;
    let operatorConflicts: any[] = [];
    let operatorIssue: string | null = null;

    if (params.operatorId) {
      const op = await queryOne<any>('SELECT * FROM operators WHERE id = $1', [params.operatorId]);
      if (!op || op.employment_status !== 'ACTIVE' || !op.is_available) {
        operatorAvailable = false;
        operatorIssue = 'Operator is not active or marked unavailable';
      } else {
        const res = await query(
          `SELECT ba.*, b.booking_code AS "bookingCode", v.name AS "villageName"
           FROM booking_allocations ba
           JOIN bookings b ON b.id = ba.booking_id
           JOIN villages v ON v.id = b.village_id
           WHERE ba.operator_id = $1 AND ba.status = 'ACTIVE'
             AND ($4::uuid IS NULL OR ba.id <> $4)
             AND ba.blocked_start < $3 AND ba.blocked_end > $2`,
          [params.operatorId, params.startTime, params.endTime, params.excludeAllocationId ?? null],
        );
        operatorConflicts = res.rows;
        if (operatorConflicts.length > 0) operatorAvailable = false;
      }
    }

    return {
      available: equipmentAvailable && operatorAvailable,
      equipment: { available: equipmentAvailable, issue: equipmentIssue, conflicts: equipmentConflicts },
      operator: { available: operatorAvailable, issue: operatorIssue, conflicts: operatorConflicts },
    };
  },

  /**
   * Race-condition-safe transactional booking allocation using PostgreSQL:
   * - SELECT ... FOR UPDATE row locks on equipment & operators
   * - Inter-village travel buffers applied around scheduled window
   * - Database-level btree_gist EXCLUDE constraint guarantees zero overlaps even under high concurrency
   */
  async allocateBooking(
    data: {
      bookingId: string;
      equipmentId: string;
      operatorId: string;
      scheduledStart: string;
      scheduledEnd: string;
      overrideReason?: string | null;
    },
    actorId: string,
  ) {
    const start = new Date(data.scheduledStart);
    const end = new Date(data.scheduledEnd);
    if (end <= start) throw new BadRequestError('scheduledEnd must be after scheduledStart');

    const booking = await queryOne<any>(
      `SELECT b.*, f.mobile_number, f.preferred_language, rs.name AS service_name
       FROM bookings b
       JOIN farmers f ON f.id = b.farmer_id
       JOIN rental_services rs ON rs.id = b.rental_service_id
       WHERE b.id = $1`,
      [data.bookingId],
    );
    if (!booking) throw new NotFoundError('Booking not found');
    if (booking.status === 'CANCELLED' || booking.status === 'COMPLETED') {
      throw new BadRequestError(`Cannot allocate a ${booking.status} booking`);
    }

    const result = await withTransaction(async (client) => {
      const eqRow = await queryOne<{ id: string; status: string; current_village_id: string | null }>(
        'SELECT id, status, current_village_id FROM equipment WHERE id = $1 FOR UPDATE',
        [data.equipmentId],
        client,
      );
      if (!eqRow) throw new NotFoundError('Equipment not found');
      if (UNALLOCATABLE_STATUSES.includes(eqRow.status)) {
        throw new ConflictError(`Equipment cannot be allocated while ${eqRow.status}`);
      }

      const opRow = await queryOne<{ id: string; employment_status: string; is_available: boolean }>(
        'SELECT id, employment_status, is_available FROM operators WHERE id = $1 FOR UPDATE',
        [data.operatorId],
        client,
      );
      if (!opRow) throw new NotFoundError('Operator not found');
      if (opRow.employment_status !== 'ACTIVE' || !opRow.is_available) {
        throw new ConflictError('Operator is unavailable or not active');
      }

      const { travelBefore, travelAfter, blockedStart, blockedEnd } = await this.addTravel(
        client, eqRow, booking.village_id, start, end,
      );

      // Explicit check inside lock (PG EXCLUDE constraint also enforces at storage engine level)
      const conflict = await queryOne<{ booking_code: string }>(
        `SELECT b.booking_code FROM booking_allocations ba
         JOIN bookings b ON b.id = ba.booking_id
         WHERE ba.status = 'ACTIVE' AND ba.blocked_start < $4 AND ba.blocked_end > $3
           AND (ba.equipment_id = $1 OR ba.operator_id = $2)
         LIMIT 1`,
        [data.equipmentId, data.operatorId, blockedStart, blockedEnd],
        client,
      );
      if (conflict) {
        throw new ConflictError(
          `Double-booking conflict with booking ${conflict.booking_code} (including ${travelBefore}m before / ${travelAfter}m after travel buffer)`,
        );
      }

      const allocation = await queryOne<any>(
        `INSERT INTO booking_allocations (
           booking_id, equipment_id, operator_id, scheduled_start, scheduled_end,
           travel_buffer_before_mins, travel_buffer_after_mins, blocked_start, blocked_end,
           status, override_reason, created_by_id
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'ACTIVE',$10,$11)
         RETURNING *`,
        [
          booking.id, data.equipmentId, data.operatorId, start, end,
          travelBefore, travelAfter, blockedStart, blockedEnd, data.overrideReason ?? null, actorId,
        ],
        client,
      );

      const jobCode = await generateDocumentCode(client, 'JOB');
      const job = await queryOne<any>(
        `INSERT INTO jobs (job_code, booking_id, allocation_id, equipment_id, operator_id, status)
         VALUES ($1,$2,$3,$4,$5,'ASSIGNED') RETURNING *`,
        [jobCode, booking.id, allocation.id, data.equipmentId, data.operatorId],
        client,
      );

      await query(`UPDATE bookings SET status = 'SCHEDULED', updated_at = NOW() WHERE id = $1`, [booking.id], client);
      if (eqRow.status === EquipmentStatus.AVAILABLE) {
        await query(`UPDATE equipment SET status = 'RESERVED', updated_at = NOW() WHERE id = $1`, [data.equipmentId], client);
      }

      await auditService.log(
        {
          userId: actorId, action: 'ALLOCATE_BOOKING', entityType: 'BOOKING_ALLOCATION', entityId: allocation.id,
          newValues: { bookingId: booking.id, equipmentId: data.equipmentId, operatorId: data.operatorId, blockedStart, blockedEnd, travelBefore, travelAfter },
          reason: data.overrideReason ?? null,
        },
        client,
      );

      return { allocation, job };
    });

    const tpl = notificationTemplates.bookingConfirmed({
      bookingCode: booking.booking_code, date: start.toISOString().split('T')[0],
      service: booking.service_name, language: booking.preferred_language,
    });
    await notificationService.send({
      type: NotificationType.BOOKING_CONFIRMED, recipientFarmerId: booking.farmer_id,
      recipientPhone: booking.mobile_number, title: tpl.title, message: tpl.message,
      language: booking.preferred_language, entityType: 'BOOKING', entityId: booking.id,
    });
    return result;
  },

  async rescheduleAllocation(
    allocationId: string,
    data: { equipmentId?: string; operatorId?: string; scheduledStart: string; scheduledEnd: string; reason: string },
    actorId: string,
  ) {
    const existing = await queryOne<any>('SELECT * FROM booking_allocations WHERE id = $1', [allocationId]);
    if (!existing) throw new NotFoundError('Allocation not found');
    if (existing.status !== AllocationStatus.ACTIVE) {
      throw new BadRequestError('Only active allocations can be rescheduled');
    }

    const equipmentId = data.equipmentId ?? existing.equipment_id;
    const operatorId = data.operatorId ?? existing.operator_id;
    const start = new Date(data.scheduledStart);
    const end = new Date(data.scheduledEnd);
    if (end <= start) throw new BadRequestError('scheduledEnd must be after scheduledStart');

    return withTransaction(async (client) => {
      await query(
        `UPDATE booking_allocations SET status = 'CANCELLED', override_reason = $1, updated_at = NOW() WHERE id = $2`,
        [data.reason, allocationId],
        client,
      );

      const eq = await queryOne<{ status: string }>('SELECT status FROM equipment WHERE id = $1 FOR UPDATE', [equipmentId], client);
      if (!eq || UNALLOCATABLE_STATUSES.includes(eq.status)) {
        throw new ConflictError('Selected equipment is out of service or under maintenance');
      }

      const updated = await queryOne<any>(
        `INSERT INTO booking_allocations (
           booking_id, equipment_id, operator_id, scheduled_start, scheduled_end,
           blocked_start, blocked_end, status, override_reason, created_by_id
         ) VALUES ($1,$2,$3,$4,$5,$4,$5,'ACTIVE',$6,$7) RETURNING *`,
        [existing.booking_id, equipmentId, operatorId, start, end, data.reason, actorId],
        client,
      );

      await query(
        `UPDATE jobs SET allocation_id = $1, equipment_id = $2, operator_id = $3, updated_at = NOW() WHERE allocation_id = $4`,
        [updated.id, equipmentId, operatorId, allocationId],
        client,
      );

      if (equipmentId !== existing.equipment_id) {
        await query(
          `UPDATE equipment e SET status = 'AVAILABLE', updated_at = NOW()
           WHERE e.id = $1 AND e.status = 'RESERVED'
             AND NOT EXISTS (SELECT 1 FROM booking_allocations ba WHERE ba.equipment_id = e.id AND ba.status = 'ACTIVE')`,
          [existing.equipment_id],
          client,
        );
        await query(
          `UPDATE equipment SET status = 'RESERVED', updated_at = NOW() WHERE id = $1 AND status = 'AVAILABLE'`,
          [equipmentId],
          client,
        );
      }

      await auditService.log(
        {
          userId: actorId, action: 'RESCHEDULE_ALLOCATION', entityType: 'BOOKING_ALLOCATION', entityId: updated.id,
          oldValues: { equipmentId: existing.equipment_id, operatorId: existing.operator_id, scheduledStart: existing.scheduled_start },
          newValues: { equipmentId, operatorId, scheduledStart: start }, reason: data.reason,
        },
        client,
      );
      return updated;
    });
  },

  async getSchedule(params: { view?: string; startDate?: string; endDate?: string }) {
    const view = (params.view || 'daily').toLowerCase();
    const start = params.startDate ? new Date(params.startDate) : new Date();
    // A plain date means the whole day; a full timestamp is used as it is, so the caller picks the timezone
    if (!params.startDate?.includes('T')) start.setHours(0, 0, 0, 0);

    let end: Date;
    if (params.endDate) {
      end = new Date(params.endDate);
      if (!params.endDate.includes('T')) end.setHours(23, 59, 59, 999);
    } else if (view === 'weekly') {
      end = new Date(start);
      end.setDate(start.getDate() + 6);
      end.setHours(23, 59, 59, 999);
    } else if (view === 'seasonal') {
      end = new Date(start);
      end.setMonth(start.getMonth() + 4);
      end.setHours(23, 59, 59, 999);
    } else {
      end = new Date(start);
      end.setHours(23, 59, 59, 999);
    }

    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new BadRequestError('Invalid date');

    const res = await query(
      `SELECT ba.*, b.booking_code AS "bookingCode", f.full_name AS "farmerName", f.mobile_number AS "farmerMobile",
              v.name AS "villageName", rs.name AS "serviceName",
              e.equipment_code AS "equipmentCode", e.name AS "equipmentName",
              o.operator_code AS "operatorCode", o.full_name AS "operatorName", j.status AS "jobStatus"
       FROM booking_allocations ba
       JOIN bookings b ON b.id = ba.booking_id
       JOIN farmers f ON f.id = b.farmer_id
       JOIN villages v ON v.id = b.village_id
       JOIN rental_services rs ON rs.id = b.rental_service_id
       JOIN equipment e ON e.id = ba.equipment_id
       JOIN operators o ON o.id = ba.operator_id
       LEFT JOIN jobs j ON j.allocation_id = ba.id
       WHERE ba.status <> 'CANCELLED' AND ba.blocked_start <= $2 AND ba.blocked_end >= $1
       ORDER BY ba.scheduled_start ASC`,
      [start, end],
    );
    return { view, startDate: start, endDate: end, totalAllocations: res.rows.length, allocations: res.rows };
  },
};
