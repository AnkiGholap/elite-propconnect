import { formatInTimeZone } from "date-fns-tz";

export const TZ = "Asia/Kolkata";

const trim = (n: number) => n.toFixed(2).replace(/\.?0+$/, "");

/** Formats paise as an Indian-style short price: ₹7.8 Cr, ₹95 L, ₹1,20,000. */
export function formatPaise(paise: bigint | number | string | null | undefined, currency = "INR"): string {
  if (paise === null || paise === undefined) return "Price on request";
  const rupees = Number(paise) / 100;
  if (currency !== "INR") return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(rupees);
  if (rupees >= 1e7) return `₹${trim(rupees / 1e7)} Cr`;
  if (rupees >= 1e5) return `₹${trim(rupees / 1e5)} L`;
  return `₹${new Intl.NumberFormat("en-IN").format(Math.round(rupees))}`;
}

export const formatDateTimeIST = (d: Date | string) => formatInTimeZone(d, TZ, "dd MMM yyyy, hh:mm a");
export const formatDateIST = (d: Date | string) => formatInTimeZone(d, TZ, "dd MMM yyyy");

export const rupeesToPaise = (rupees: number) => BigInt(Math.round(rupees * 100));
