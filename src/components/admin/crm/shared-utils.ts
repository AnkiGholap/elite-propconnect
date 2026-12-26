export const sourceLabel = (s: string) => s.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export const inputClass =
  "block min-h-11 w-full rounded-[var(--radius)] border border-border-strong bg-surface px-3 text-[15px] font-normal aria-[invalid=true]:border-danger";
