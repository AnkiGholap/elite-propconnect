import { CONSENT_EVENT, parseConsent } from "@/features/seo/consent";

export type ConsentState = "granted" | "denied" | "none" | "unknown";

export function subscribeConsent(cb: () => void) {
  window.addEventListener(CONSENT_EVENT, cb);
  return () => window.removeEventListener(CONSENT_EVENT, cb);
}
export const consentSnapshot = (): ConsentState => parseConsent(document.cookie) ?? "none";
export const consentServerSnapshot = (): ConsentState => "unknown";
