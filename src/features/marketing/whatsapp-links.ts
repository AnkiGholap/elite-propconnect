/** Click-to-chat link for a business number (digits only, country code included). */
export function waChatLink(phoneDigits: string, text?: string): string {
  const digits = phoneDigits.replace(/\D/g, "");
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/** Share link that lets the user pick a contact or group; the text is pre-filled and must be sent by a person. */
export function waShareLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export const OPT_OUT_KEYWORDS = ["stop", "unsubscribe", "stop all", "optout", "opt out", "cancel"] as const;
export function isOptOutText(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/[.!\s]+$/g, "");
  return (OPT_OUT_KEYWORDS as readonly string[]).includes(t);
}
