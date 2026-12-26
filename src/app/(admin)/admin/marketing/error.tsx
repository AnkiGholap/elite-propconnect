"use client";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/status";

export default function MarketingError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="py-10">
      <ErrorState
        message={`Something went wrong loading this page.${error.digest ? ` Reference: ${error.digest}` : ""}`}
        action={<Button variant="outline" onClick={reset}>Try again</Button>}
      />
    </div>
  );
}
