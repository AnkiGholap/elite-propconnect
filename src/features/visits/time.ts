import { formatInTimeZone } from "date-fns-tz";

const IST = "Asia/Kolkata";
const LOCAL_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Converts a datetime-local value, read as Asia/Kolkata wall time, to an ISO string with offset. */
export const istInputToIso = (value: string): string | null => (LOCAL_RE.test(value) ? `${value}:00+05:30` : null);

export const nowIstInput = () => formatInTimeZone(new Date(), IST, "yyyy-MM-dd'T'HH:mm");

export const isoToIstInput = (iso: string | Date | null) => (iso ? formatInTimeZone(iso, IST, "yyyy-MM-dd'T'HH:mm") : "");
