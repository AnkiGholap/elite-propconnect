import Papa from "papaparse";

/** Neutralises spreadsheet formula injection: cells starting with = + - @ tab or CR get a leading apostrophe. */
export function escapeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : String(value);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function toSafeCsv(columns: string[], rows: Record<string, unknown>[]): string {
  const data = rows.map((r) => columns.map((c) => escapeCsvCell(r[c])));
  return Papa.unparse({ fields: columns, data }, { newline: "\r\n" });
}
