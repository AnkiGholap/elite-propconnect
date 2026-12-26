import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Wordmark } from "@/components/brand";
import { RegisterForm } from "@/components/partner/register-form";
import { Notice } from "@/components/ui/status";
import { getActor } from "@/server/auth/session";
import { db } from "@/server/db";
import { isStaff } from "@/server/permissions";

export const metadata: Metadata = { title: "Become a channel partner", robots: { index: false, follow: true } };

export default async function PartnerRegisterPage() {
  const actor = await getActor();
  if (!actor) redirect("/login?next=/partner/register");
  if (actor.partnerId) redirect("/partner");
  const user = await db.user.findUnique({ where: { id: actor.userId }, select: { name: true, phone: true } });

  return (
    <div className="min-h-dvh bg-bg">
      <header data-surface="dark" className="flex h-14 items-center bg-burgundy px-4 sm:px-8">
        <Wordmark className="text-xl text-ivory" />
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-2xl px-4 py-10 sm:py-14">
        <p className="mb-2 text-xs uppercase tracking-widest text-bronze">Channel partner programme</p>
        <h1 className="font-display text-4xl sm:text-5xl">Register your business</h1>
        <p className="mt-3 text-muted">Tell us about your business. After this you will add KYC documents and accept the partner agreement, then the team reviews your application.</p>
        <div className="mt-8 border border-border bg-surface p-5 sm:p-8">
          {isStaff(actor) ? (
            <Notice tone="warning">Staff accounts cannot register as channel partners. Sign in with a separate account to apply.</Notice>
          ) : (
            <RegisterForm defaultName={user?.name ?? ""} defaultPhone={user?.phone ?? ""} />
          )}
        </div>
      </main>
    </div>
  );
}
