export const CONSENT_COOKIE = "epc_consent";
export const CONSENT_EVENT = "epc:consent-change";
export const CONSENT_MAX_AGE_SEC = 60 * 60 * 24 * 180;

export type AnalyticsChoice = "granted" | "denied" | null;

/** Cookie value is `v1.analytics=granted|denied`. Anything else is treated as "no choice yet". */
export function parseConsent(cookieHeader: string): AnalyticsChoice {
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k !== CONSENT_COOKIE) continue;
    const v = rest.join("=");
    if (v === "v1.analytics-granted") return "granted";
    if (v === "v1.analytics-denied") return "denied";
  }
  return null;
}

export function consentCookie(choice: "granted" | "denied", secure: boolean): string {
  return `${CONSENT_COOKIE}=v1.analytics-${choice}; Max-Age=${CONSENT_MAX_AGE_SEC}; Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export const isValidMeasurementId = (id: string | undefined): id is string => !!id && /^G-[A-Z0-9]{4,20}$/.test(id);
