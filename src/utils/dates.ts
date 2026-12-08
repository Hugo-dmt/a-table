/**
 * ISO 8601 week and date utilities + recipe quantity scaling helpers.
 * Weeks start on Monday (standard ISO-8601).
 */

export const MIN_WEEK_OFFSET = -4;
export const MAX_WEEK_OFFSET = 2;

const MONTHS_SHORT_FR = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
];

const DAYS_FR = [
  'Lundi',
  'Mardi',
  'Mercredi',
  'Jeudi',
  'Vendredi',
  'Samedi',
  'Dimanche',
];

const DAYS_SHORT_FR = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

/**
 * Returns local YYYY-MM-DD string for a Date without timezone drift.
 */
export function toDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses YYYY-MM-DD into a local Date at noon (avoids DST midnight shifts).
 */
export function fromDateISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

/**
 * Returns the Monday of the ISO week containing `date`.
 */
export function getMondayOfWeek(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
  const day = d.getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

/**
 * Returns ISO 8601 week number (1..53) and ISO week-numbering year.
 */
export function getISOWeekInfo(date: Date): { week: number; year: number } {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { week, year: target.getUTCFullYear() };
}

export interface WeekDayInfo {
  iso: string;
  date: Date;
  dayName: string;
  dayShort: string;
  dayNumber: number;
  monthShort: string;
  isToday: boolean;
  isPast: boolean;
}

/**
 * Returns the 7 days (Mon..Sun) for the week at `weekOffset` relative to today's week.
 */
export function getWeekDays(weekOffset: number, now: Date = new Date()): WeekDayInfo[] {
  const todayISO = toDateISO(now);
  const monday = getMondayOfWeek(now);
  monday.setDate(monday.getDate() + weekOffset * 7);

  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i, 12, 0, 0, 0);
    const iso = toDateISO(d);
    return {
      iso,
      date: d,
      dayName: DAYS_FR[i],
      dayShort: DAYS_SHORT_FR[i],
      dayNumber: d.getDate(),
      monthShort: MONTHS_SHORT_FR[d.getMonth()],
      isToday: iso === todayISO,
      isPast: iso < todayISO,
    };
  });
}

/**
 * Formats a week range label in French, e.g., "7 – 13 déc." or "30 nov. – 6 déc."
 */
export function formatWeekRange(days: WeekDayInfo[]): string {
  if (days.length < 7) return '';
  const first = days[0];
  const last = days[6];
  if (first.monthShort === last.monthShort) {
    return `${first.dayNumber} – ${last.dayNumber} ${last.monthShort}`;
  }
  return `${first.dayNumber} ${first.monthShort} – ${last.dayNumber} ${last.monthShort}`;
}

/**
 * Returns the earliest allowed ISO date (Monday of week -4).
 * Anything strictly before this date is pruned from the archive.
 */
export function getArchiveCutoffISO(now: Date = new Date()): string {
  const monday = getMondayOfWeek(now);
  monday.setDate(monday.getDate() + MIN_WEEK_OFFSET * 7);
  return toDateISO(monday);
}

/**
 * Returns the latest allowed ISO date (Sunday of week +2).
 */
export function getMaxFutureISO(now: Date = new Date()): string {
  const monday = getMondayOfWeek(now);
  monday.setDate(monday.getDate() + MAX_WEEK_OFFSET * 7 + 6);
  return toDateISO(monday);
}

/**
 * Scales an ingredient quantity cleanly based on base vs target servings.
 */
export function scaleQuantity(
  baseQty: number | null,
  baseServings: number,
  targetServings: number
): number | null {
  if (baseQty === null || Number.isNaN(baseQty)) return null;
  if (baseServings <= 0) return baseQty;
  const raw = (baseQty * targetServings) / baseServings;
  // Round nicely to 1 or 2 decimals without floating noise
  return Math.round(raw * 100) / 100;
}

/**
 * Formats a numeric quantity cleanly in French style (e.g., 1,5 / 250 / 0,25).
 */
export function formatQuantity(qty: number | null, unit: string): string {
  if (qty === null) return unit.trim();
  let formatted: string;
  if (Number.isInteger(qty)) {
    formatted = String(qty);
  } else {
    // Prefer at most 1 decimal if close, otherwise 2
    const rounded1 = Math.round(qty * 10) / 10;
    const val = Math.abs(qty - rounded1) < 0.03 ? rounded1 : qty;
    formatted = String(val).replace('.', ',');
  }
  return unit ? `${formatted} ${unit}` : formatted;
}
