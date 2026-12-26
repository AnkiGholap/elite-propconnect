import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Wordmark } from "@/components/brand";
import { Badge, Notice } from "@/components/ui/status";
import { getActor } from "@/server/auth/session";
import { isStaff } from "@/server/permissions";
import { MfaPanel } from "./mfa-panel";

export const metadata: Metadata = { title: "Account security", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ mfa?: string }> }) {
  const actor = await getActor();
  if (!actor) redirect("/login?next=%2Faccount%2Fsecurity");
  const staff = isStaff(actor);
  const required = (await searchParams).mfa === "required";

  return (
    <div className="min-h-dvh bg-bg">
      <header data-surface="dark" className="bg-burgundy text-ivory">
        <div className="mx-auto max-w-3xl px-6 py-5 flex items-center justify-between">
          <Wordmark />
          <Link href="/continue" className="text-sm underline underline-offset-4">Continue</Link>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-3xl px-6 py-12 space-y-8">
        <div>
          <h1 className="text-4xl">Account security</h1>
          <p className="mt-3 text-muted">Protect your account with a time-based code from an authenticator app.</p>
        </div>
        {required && (
          <Notice tone="warning">Multi-factor authentication is required for staff accounts. Set it up below to access the admin area.</Notice>
        )}
        <section aria-labelledby="mfa-heading" className="bg-surface border border-border p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-4">
            <h2 id="mfa-heading" className="text-2xl">Authenticator app</h2>
            <Badge tone={actor.mfa ? "success" : "warning"}>{actor.mfa ? "Enabled" : "Not enabled"}</Badge>
          </div>
          <MfaPanel enabled={actor.mfa} staff={staff} />
        </section>
      </main>
    </div>
  );
}
