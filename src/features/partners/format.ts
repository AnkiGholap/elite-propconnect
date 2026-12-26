import { formatPaise } from "@/lib/format";

export const CONSTRUCTION_LABEL: Record<string, string> = { UPCOMING: "Upcoming", NEW_LAUNCH: "New launch", UNDER_CONSTRUCTION: "Under construction", READY_TO_MOVE: "Ready to move" };

export function priceRange(configs: { priceMinPaise: number | null; priceMaxPaise: number | null }[]) {
  const mins = configs.flatMap((c) => (c.priceMinPaise !== null ? [c.priceMinPaise] : []));
  const maxs = configs.flatMap((c) => (c.priceMaxPaise !== null ? [c.priceMaxPaise] : []));
  if (mins.length === 0 && maxs.length === 0) return "Price on request";
  const lo = Math.min(...(mins.length ? mins : maxs));
  const hi = Math.max(...(maxs.length ? maxs : mins));
  return lo === hi ? formatPaise(lo) : `${formatPaise(lo)} – ${formatPaise(hi)}`;
}
