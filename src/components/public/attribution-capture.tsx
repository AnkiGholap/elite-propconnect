"use client";

import { useEffect } from "react";
import { captureAttribution } from "@/features/public/attribution-client";

export function AttributionCapture() {
  useEffect(() => {
    captureAttribution();
  }, []);
  return null;
}
