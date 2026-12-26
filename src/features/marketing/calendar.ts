import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { TZ } from "@/lib/format";

/** yyyy-MM-dd of an instant, in Asia/Kolkata. */
export const istDay = (d: Date | string) => formatInTimeZone(d, TZ, "yyyy-MM-dd");
export const istTime = (d: Date | string) => formatInTimeZone(d, TZ, "hh:mm a");
export const istDateTime = (d: Date | string) => formatInTimeZone(d, TZ, "dd MMM yyyy, hh:mm a");

/** Converts an IST wall-clock day + HH:mm into a UTC instant. */
export function istToUtc(day: string, time: string): Date {
  return fromZonedTime(`${day}T${time}:00`, TZ);
}

/** Value for an <input type="datetime-local"> shown in IST. */
export const toIstInput = (d: Date | string) => formatInTimeZone(d, TZ, "yyyy-MM-dd'T'HH:mm");
export const fromIstInput = (v: string) => fromZonedTime(v.length === 16 ? `${v}:00` : v, TZ);

/** 42 consecutive days (Mon-first weeks) covering the month. */
export function monthGrid(year: number, month0: number): string[] {
  const first = new Date(Date.UTC(year, month0, 1));
  const startOffset = (first.getUTCDay() + 6) % 7;
  const start = Date.UTC(year, month0, 1 - startOffset);
  return Array.from({ length: 42 }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
}

export function weekDays(anchorDay: string): string[] {
  const d = new Date(`${anchorDay}T00:00:00Z`);
  const start = d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000;
  return Array.from({ length: 7 }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
}

export const todayIst = () => istDay(new Date());
export const dayRangeUtc = (fromDay: string, toDayInclusive: string) => ({
  from: istToUtc(fromDay, "00:00"),
  to: new Date(istToUtc(toDayInclusive, "00:00").getTime() + 86_400_000),
});

export const tomorrowIstInput = () => toIstInput(new Date(Date.now() + 86_400_000));
export const isBeyondLeadTime = (at: Date, leadMs: number) => at.getTime() >= Date.now() + leadMs;
export function lastDaysIst(n: number): { from: string; to: string } {
  const now = Date.now();
  return { from: istDay(new Date(now - (n - 1) * 86_400_000)), to: istDay(new Date(now)) };
}
