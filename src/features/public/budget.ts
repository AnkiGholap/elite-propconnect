const CRORE_PAISE = 1_000_000_000;

export const BUDGET_BANDS = [
  { id: "u1", label: "Up to ₹1 Cr", min: undefined, max: CRORE_PAISE },
  { id: "1-2", label: "₹1 – 2 Cr", min: CRORE_PAISE, max: 2 * CRORE_PAISE },
  { id: "2-5", label: "₹2 – 5 Cr", min: 2 * CRORE_PAISE, max: 5 * CRORE_PAISE },
  { id: "5-10", label: "₹5 – 10 Cr", min: 5 * CRORE_PAISE, max: 10 * CRORE_PAISE },
  { id: "10+", label: "₹10 Cr and above", min: 10 * CRORE_PAISE, max: undefined },
] as const;

export function bandFor(min?: number, max?: number) {
  return BUDGET_BANDS.find((b) => b.min === min && b.max === max)?.id ?? "";
}

export function bandRange(id: string): { min?: number; max?: number } {
  const b = BUDGET_BANDS.find((x) => x.id === id);
  return b ? { min: b.min, max: b.max } : {};
}

export const BEDROOM_OPTIONS = [
  { value: 1, label: "1 BHK" },
  { value: 2, label: "2 BHK" },
  { value: 3, label: "3 BHK" },
  { value: 4, label: "4+ BHK" },
] as const;
