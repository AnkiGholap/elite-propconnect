"use client";

import Script from "next/script";
import { useSyncExternalStore } from "react";
import { isValidMeasurementId } from "@/features/seo/consent";
import { consentServerSnapshot, consentSnapshot, subscribeConsent } from "./consent-store";

/** Loads the GA4 tag only after the visitor has granted analytics consent. No ID configured = nothing renders. */
export function Analytics() {
  const id = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  const granted = useSyncExternalStore(subscribeConsent, consentSnapshot, consentServerSnapshot) === "granted";

  if (!isValidMeasurementId(id) || !granted) return null;
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${id}`} strategy="afterInteractive" />
      <Script id="ga4-init" strategy="afterInteractive">
        {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${id}',{anonymize_ip:true});`}
      </Script>
    </>
  );
}
