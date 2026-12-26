"use client";

import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { CONSENT_EVENT, consentCookie, isValidMeasurementId } from "@/features/seo/consent";
import { consentServerSnapshot, consentSnapshot, subscribeConsent } from "./consent-store";

/** Asks for analytics consent. Renders nothing unless an analytics tag is configured and no choice was stored yet. */
export function ConsentBanner() {
  const state = useSyncExternalStore(subscribeConsent, consentSnapshot, consentServerSnapshot);
  const [dismissed, setDismissed] = useState(false);
  if (dismissed || state !== "none" || !isValidMeasurementId(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID)) return null;

  const choose = (choice: "granted" | "denied") => {
    document.cookie = consentCookie(choice, window.location.protocol === "https:");
    window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: choice }));
    setDismissed(true);
  };

  return (
    <section aria-label="Analytics cookies" className="fixed inset-x-0 bottom-0 z-50 border-t border-border-strong bg-surface p-4 sm:p-5">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
        <p className="max-w-2xl text-sm">
          We would like to use analytics cookies to understand which pages are useful. Nothing is measured unless you accept. You can change your mind by clearing this site&apos;s cookies.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => choose("denied")}>Decline</Button>
          <Button onClick={() => choose("granted")}>Accept analytics</Button>
        </div>
      </div>
    </section>
  );
}
