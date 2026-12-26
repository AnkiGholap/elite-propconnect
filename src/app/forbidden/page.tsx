import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Wordmark } from "@/components/brand";

export const metadata: Metadata = { title: "Access denied", robots: { index: false } };

export default function ForbiddenPage() {
  return (
    <main id="main" className="min-h-dvh flex flex-col items-center justify-center px-6 text-center gap-6">
      <Wordmark className="text-burgundy" />
      <div>
        <h1 className="text-5xl">Access denied</h1>
        <p className="mt-3 text-muted max-w-md mx-auto">
          Your account does not have permission to view this page. If you believe this is a mistake, contact an administrator.
        </p>
      </div>
      <div className="flex gap-3">
        <Link href="/" className={buttonClass({ variant: "primary" })}>Back to home</Link>
        <Link href="/account/security" className={buttonClass({ variant: "outline" })}>Account security</Link>
      </div>
    </main>
  );
}
