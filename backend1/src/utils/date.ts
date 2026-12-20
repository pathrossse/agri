export type DateRangePreset = 'today' | 'week' | 'month' | 'season' | 'custom';

export interface DateRange {
  startDate: Date;
  endDate: Date;
  label: string;
}

/**
 * Returns start/end UTC-friendly dates for dashboard & reporting filters.
 * Indian agricultural seasons:
 * - KHARIF: June 1 – October 31
 * - RABI: November 1 – March 31
 * - ZAID: April 1 – May 31
 */
export function resolveDateRange(params: {
  preset?: string;
  startDate?: string;
  endDate?: string;
}): DateRange {
  const now = new Date();
  const preset = (params.preset || 'month').toLowerCase() as DateRangePreset;

  if (params.startDate && params.endDate) {
    const start = new Date(params.startDate);
    start.setHours(0, 0, 0, 0);
    const end = new Date(params.endDate);
    end.setHours(23, 59, 59, 999);
    return { startDate: start, endDate: end, label: 'custom' };
  }

  if (preset === 'today') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(now);
    end.setHours(23, 59, 59, 999);
    return { startDate: start, endDate: end, label: 'today' };
  }

  if (preset === 'week') {
    const start = new Date(now);
    const day = start.getDay();
    const diff = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - diff);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    return { startDate: start, endDate: end, label: 'week' };
  }

  if (preset === 'season') {
    const month = now.getMonth(); // 0-indexed
    const year = now.getFullYear();
    if (month >= 5 && month <= 9) {
      return {
        startDate: new Date(year, 5, 1, 0, 0, 0, 0),
        endDate: new Date(year, 9, 31, 23, 59, 59, 999),
        label: 'KHARIF',
      };
    }
    if (month >= 10) {
      return {
        startDate: new Date(year, 10, 1, 0, 0, 0, 0),
        endDate: new Date(year + 1, 2, 31, 23, 59, 59, 999),
        label: 'RABI',
      };
    }
    if (month <= 2) {
      return {
        startDate: new Date(year - 1, 10, 1, 0, 0, 0, 0),
        endDate: new Date(year, 2, 31, 23, 59, 59, 999),
        label: 'RABI',
      };
    }
    return {
      startDate: new Date(year, 3, 1, 0, 0, 0, 0),
      endDate: new Date(year, 4, 31, 23, 59, 59, 999),
      label: 'ZAID',
    };
  }

  // Default: current month
  const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  return { startDate: start, endDate: end, label: 'month' };
}

/** The moment a clock in India shows this date and time, whatever timezone the server runs in */
export function indiaTime(date: string, time: string): Date {
  return new Date(`${date}T${time.length === 5 ? `${time}:00` : time}+05:30`);
}

export function getSeasonFromDate(date: Date): 'KHARIF' | 'RABI' | 'ZAID' {
  const m = date.getMonth();
  if (m >= 5 && m <= 9) return 'KHARIF';
  if (m >= 10 || m <= 2) return 'RABI';
  return 'ZAID';
}

export function asyncHandler<T extends (...args: any[]) => Promise<any>>(fn: T) {
  return (req: any, res: any, next: any) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
