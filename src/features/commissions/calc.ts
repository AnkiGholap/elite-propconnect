export const BPS_DENOMINATOR = 10_000n;

/**
 * Commission = round_half_up(basisPaise * rateBps / 10000), integer arithmetic only.
 * Half-up on non-negative values: (x * bps + 5000) / 10000 with truncating BigInt division.
 */
export function applyBps(basisPaise: bigint, bps: number): bigint {
  if (basisPaise < 0n) throw new RangeError("basis must not be negative");
  if (!Number.isInteger(bps) || bps < 0) throw new RangeError("bps must be a non-negative integer");
  return (basisPaise * BigInt(bps) + BPS_DENOMINATOR / 2n) / BPS_DENOMINATOR;
}

export const computeCommissionPaise = applyBps;

export const FORMULA = "round_half_up(agreedPricePaise x rateBps / 10000)";

export const bpsToPercent = (bps: number) => `${(bps / 100).toFixed(2)}%`;

/** Formats non-negative or negative paise as a plain rupee string with two decimals, e.g. 12345n -> "123.45". */
export function paiseToRupeeString(paise: bigint | number): string {
  const v = BigInt(paise);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  return `${neg ? "-" : ""}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
}
