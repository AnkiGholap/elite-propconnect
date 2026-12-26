"use client";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/status";

export default function BuilderError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="max-w-xl">
      <h1 className="mb-4 font-display text-4xl">We could not load this page</h1>
      <ErrorState message="Something went wrong on our side. Your data is safe. Try again, and contact your relationship manager if it keeps happening." action={<Button type="button" variant="outline" onClick={reset}>Try again</Button>} />
    </div>
  );
}
