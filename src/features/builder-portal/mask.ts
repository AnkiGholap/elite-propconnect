/** First name only; never returns surname or any other part of the buyer name. */
export function firstNameOf(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] || "Buyer";
}

/** "+91 ******1234": keeps the country prefix and the last four digits, hides everything else. */
export function maskPhone(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 6) return "Not provided";
  const last4 = digits.slice(-4);
  const national = digits.length > 10 ? digits.slice(-10) : digits;
  const cc = digits.length > 10 ? digits.slice(0, digits.length - 10) : "91";
  return `+${cc} ${"*".repeat(Math.max(national.length - 4, 4))}${last4}`;
}
