"use client";

import type { Attribution } from "./enquiry-schema";

const STORE_KEY = "epc:attribution";
const PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "fbclid", "ref"] as const;

/** Stores first-touch campaign parameters for the session so a later form submission can carry them. */
export function captureAttribution() {
  try {
    const url = new URL(window.location.href);
    const found: Record<string, string> = {};
    for (const k of PARAMS) {
      const v = url.searchParams.get(k);
      if (v) found[k] = v.slice(0, 200);
    }
    if (Object.keys(found).length === 0 && window.sessionStorage.getItem(STORE_KEY)) return;
    if (Object.keys(found).length === 0) {
      if (document.referrer && new URL(document.referrer).origin !== window.location.origin) {
        window.sessionStorage.setItem(STORE_KEY, JSON.stringify({ referrer: document.referrer.slice(0, 300), landingPath: url.pathname }));
      }
      return;
    }
    window.sessionStorage.setItem(
      STORE_KEY,
      JSON.stringify({ ...found, referrer: document.referrer ? document.referrer.slice(0, 300) : undefined, landingPath: url.pathname }),
    );
  } catch {
    /* storage or URL parsing unavailable: attribution is best-effort */
  }
}

export function readAttribution(): Attribution {
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Attribution) : {};
  } catch {
    return {};
  }
}
