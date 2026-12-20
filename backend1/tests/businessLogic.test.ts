import { describe, expect, it } from 'vitest';
import { AreaUnit, BillingUnit, WageType } from '../src/types/enums';
import { convertAreaToAcres } from '../src/utils/area';
import {
  calculateJobBilling,
  calculateToolReturnCharges,
} from '../src/services/billing-calculator';
import { computeFairPriorityScore, explainFairPriority } from '../src/services/booking.service';
import { calculateOperatorJobWage } from '../src/services/operator.service';
import { getSeasonFromDate, indiaTime, resolveDateRange } from '../src/utils/date';
import { notificationTemplates } from '../src/services/notification.service';

describe('Field Area Conversion (Village/District-Specific Bigha -> Acres)', () => {
  it('stores acres directly with null conversion factor', () => {
    const res = convertAreaToAcres(4.5, AreaUnit.ACRE);
    expect(res.areaAcres).toBe(4.5);
    expect(res.originalInputUnit).toBe(AreaUnit.ACRE);
    expect(res.conversionFactorUsed).toBeNull();
  });

  it('converts bigha using Sehore factor (0.40) and Ichhawar factor (0.625) differently', () => {
    const sehore = convertAreaToAcres(10, AreaUnit.BIGHA, 0.4);
    const ichhawar = convertAreaToAcres(10, AreaUnit.BIGHA, 0.625);
    expect(sehore.areaAcres).toBe(4);
    expect(ichhawar.areaAcres).toBe(6.25);
    expect(sehore.conversionFactorUsed).toBe(0.4);
    expect(ichhawar.conversionFactorUsed).toBe(0.625);
  });

  it('rejects bigha conversion without a village/district-specific factor', () => {
    expect(() => convertAreaToAcres(5, AreaUnit.BIGHA, null)).toThrow();
    expect(() => convertAreaToAcres(5, AreaUnit.BIGHA, 0)).toThrow();
  });

  it('rejects non-positive field areas', () => {
    expect(() => convertAreaToAcres(0, AreaUnit.ACRE)).toThrow();
    expect(() => convertAreaToAcres(-2, AreaUnit.BIGHA, 0.4)).toThrow();
  });
});

describe('Billing Calculator', () => {
  it('calculates Tractor + Rotavator hourly billing with 0% GST default', () => {
    const res = calculateJobBilling({
      billingUnit: BillingUnit.HOUR,
      agreedRate: 1000,
      startHourMeter: 120.5,
      endHourMeter: 124.0,
      completedAreaAcres: 0,
      taxApplicable: false,
    });
    expect(res.totalOperatingHours).toBe(3.5);
    expect(res.rentalAmount).toBe(3500);
    expect(res.taxAmount).toBe(0);
    expect(res.totalAmount).toBe(3500);
  });

  it('does not charge agreed downtime on hourly jobs', () => {
    const res = calculateJobBilling({
      billingUnit: BillingUnit.HOUR,
      agreedRate: 1000,
      startHourMeter: 120,
      endHourMeter: 125,
      downtimeHours: 1,
      completedAreaAcres: 0,
    });
    expect(res.totalOperatingHours).toBe(5);
    expect(res.billableQuantity).toBe(4);
    expect(res.totalAmount).toBe(4000);
  });

  it('calculates Seed Drill per-acre billing (₹900/acre)', () => {
    const res = calculateJobBilling({
      billingUnit: BillingUnit.ACRE,
      agreedRate: 900,
      startHourMeter: 0,
      endHourMeter: 0,
      completedAreaAcres: 4.5,
      taxApplicable: false,
    });
    expect(res.rentalAmount).toBe(4050);
    expect(res.totalAmount).toBe(4050);
  });

  it('calculates Combine Harvester per-acre billing (₹2,000/acre) with configurable tax enabled', () => {
    const res = calculateJobBilling({
      billingUnit: BillingUnit.ACRE,
      agreedRate: 2000,
      startHourMeter: 410,
      endHourMeter: 416,
      completedAreaAcres: 5,
      discountAmount: 500,
      taxApplicable: true,
      taxRatePercent: 5,
    });
    expect(res.rentalAmount).toBe(10000);
    expect(res.taxAmount).toBe(475);
    expect(res.totalAmount).toBe(9975);
  });

  it('reconciles Small Tools deposit with refund when charges < ₹1,000 deposit', () => {
    const issue = new Date('2026-10-01T08:00:00Z');
    const expected = new Date('2026-10-03T08:00:00Z');
    const returned = new Date('2026-10-03T08:00:00Z');

    const res = calculateToolReturnCharges({
      dailyRate: 300,
      lateFeePerDay: 100,
      depositAmount: 1000,
      issueDate: issue,
      expectedReturnDate: expected,
      actualReturnDate: returned,
      damageCharge: 0,
    });

    expect(res.rentalDays).toBe(2);
    expect(res.lateDays).toBe(0);
    expect(res.totalCharges).toBe(600);
    expect(res.depositDeducted).toBe(600);
    expect(res.refundableBalance).toBe(400);
    expect(res.additionalDue).toBe(0);
  });

  it('reconciles Small Tools late fee and damage charges exceeding deposit', () => {
    const issue = new Date('2026-10-01T08:00:00Z');
    const expected = new Date('2026-10-02T08:00:00Z');
    const returned = new Date('2026-10-05T08:00:00Z');

    const res = calculateToolReturnCharges({
      dailyRate: 300,
      lateFeePerDay: 100,
      depositAmount: 1000,
      issueDate: issue,
      expectedReturnDate: expected,
      actualReturnDate: returned,
      damageCharge: 250,
    });

    expect(res.rentalDays).toBe(4);
    expect(res.lateDays).toBe(3);
    expect(res.baseRentalCharge).toBe(1200);
    expect(res.lateFeeAmount).toBe(300);
    expect(res.totalCharges).toBe(1750);
    expect(res.depositDeducted).toBe(1000);
    expect(res.refundableBalance).toBe(0);
    expect(res.additionalDue).toBe(750);
  });
});

describe('Fair Priority, Operator Wages, Dates & Hindi Templates', () => {
  it('boosts priority for small farmers, waiting time, and cooperative groups', () => {
    const score = computeFairPriorityScore({
      baseScore: 50,
      waitingDays: 3,
      waitingPointsPerDay: 2,
      fieldAreaAcres: 2.5,
      smallFarmerBonus: 10,
      groupPriorityWeight: 10,
    });
    expect(score).toBe(76);
  });

  it('explains the points and caps the waiting time', () => {
    expect(
      explainFairPriority({
        baseScore: 50, waitingDays: 40, waitingPointsPerDay: 2,
        fieldAreaAcres: 8, smallFarmerBonus: 10, groupPriorityWeight: 0,
      }),
    ).toEqual({ base: 50, waiting: 30, smallFarm: 0, group: 0, total: 80 });
  });

  it('reads booking times as Indian time on any server', () => {
    expect(indiaTime('2026-12-21', '09:00').toISOString()).toBe('2026-12-21T03:30:00.000Z');
  });

  it('calculates operator wages by wage type', () => {
    expect(
      calculateOperatorJobWage({ wageType: WageType.HOURLY, hourlyWage: 120, dailyWage: 0, hoursWorked: 4.5 }),
    ).toBe(540);
    expect(
      calculateOperatorJobWage({ wageType: WageType.DAILY, hourlyWage: 0, dailyWage: 650, hoursWorked: 3 }),
    ).toBe(650);
    expect(
      calculateOperatorJobWage({ wageType: WageType.MONTHLY_SALARY, hourlyWage: 0, dailyWage: 0, hoursWorked: 5 }),
    ).toBe(0);
  });

  it('maps Indian agricultural seasons and date presets accurately', () => {
    expect(getSeasonFromDate(new Date('2026-07-15'))).toBe('KHARIF');
    expect(getSeasonFromDate(new Date('2026-12-10'))).toBe('RABI');
    expect(getSeasonFromDate(new Date('2026-04-20'))).toBe('ZAID');

    const custom = resolveDateRange({ startDate: '2026-01-01', endDate: '2026-01-31' });
    expect(custom.label).toBe('custom');
  });

  it('generates Hindi notification messages cleanly', () => {
    const msg = notificationTemplates.bookingConfirmed({
      bookingCode: 'BKG-2026-0001',
      date: '2026-10-15',
      service: 'Seed Drill',
    });
    expect(msg.title).toContain('BKG-2026-0001');
    expect(msg.message).toContain('बुकिंग');
  });
});
