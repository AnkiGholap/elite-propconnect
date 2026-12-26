import Papa from "papaparse";
import { z } from "zod";

export const UNIT_STATUSES = ["AVAILABLE", "HOLD", "BOOKED", "UNAVAILABLE"] as const;
export type UnitStatusValue = (typeof UNIT_STATUSES)[number];

export const CSV_HEADERS = ["code", "tower", "floor", "configuration", "price_rupees", "status"] as const;
export const IMPORT_MAX_ROWS = 2000;
export const IMPORT_MAX_BYTES = 1_000_000;

const FORMULA_START = /^[=+\-@\t\r]/;

/** Neutralises spreadsheet formula injection by prefixing a single quote. */
export function escapeCell(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  return FORMULA_START.test(s) ? `'${s}` : s;
}

export function toCsv(header: readonly string[], rows: unknown[][]): string {
  const quote = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [header, ...rows].map((r) => r.map((c) => quote(escapeCell(c))).join(",")).join("\r\n") + "\r\n";
}

export const importRowSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "Unit code is required")
    .max(40, "Unit code is too long")
    .regex(/^[A-Za-z0-9][A-Za-z0-9\-_/. ]*$/, "Unit code has invalid characters"),
  tower: z.string().trim().max(60).default(""),
  floor: z
    .string()
    .trim()
    .default("")
    .refine((v) => v === "" || /^-?\d{1,3}$/.test(v), "Floor must be a whole number"),
  configuration: z.string().trim().max(80).default(""),
  price_rupees: z
    .string()
    .trim()
    .default("")
    .transform((v) => v.replace(/,/g, ""))
    .refine((v) => v === "" || /^\d{1,11}(\.\d{1,2})?$/.test(v), "Price must be a non-negative amount in rupees"),
  status: z
    .string()
    .trim()
    .default("")
    .transform((v) => v.toUpperCase())
    .refine((v) => v === "" || (UNIT_STATUSES as readonly string[]).includes(v), "Status must be AVAILABLE, HOLD, BOOKED or UNAVAILABLE"),
});
export type ImportRow = z.infer<typeof importRowSchema>;

export type ParsedCsv = { rows: Record<string, string>[]; error?: string };

export function parseCsv(text: string): ParsedCsv {
  if (text.length > IMPORT_MAX_BYTES) return { rows: [], error: "CSV is larger than 1 MB" };
  const res = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ""), {
    header: true,
    delimiter: ",",
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim().toLowerCase(),
    transform: (v) => (/^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v),
  });
  const fatal = res.errors.find((e) => e.type === "Quotes");
  if (fatal) return { rows: [], error: `CSV is malformed (row ${(fatal.row ?? 0) + 2}): ${fatal.message}` };
  if (!res.meta.fields?.includes("code")) return { rows: [], error: 'CSV must have a "code" column' };
  if (res.data.length > IMPORT_MAX_ROWS) return { rows: [], error: `CSV has more than ${IMPORT_MAX_ROWS} rows` };
  return { rows: res.data };
}

export const rupeesToPaiseString = (rupees: string): bigint => {
  const [whole = "0", frac = ""] = rupees.split(".");
  return BigInt(whole) * 100n + BigInt((frac + "00").slice(0, 2));
};
