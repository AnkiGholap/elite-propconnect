import type { Metadata } from "next";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/status";
import { formatDateTimeIST } from "@/lib/format";
import { clientIp } from "@/server/security/rate-limit";
import { confirmVisitByToken, getVisitByToken } from "@/server/services/visits";

export const metadata: Metadata = { title: "Confirm your site visit", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function VisitConfirmPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const visit = await getVisitByToken(token);

  async function confirm() {
    "use server";
    const ip = clientIp(await headers());
    try {
      await confirmVisitByToken(token, ip);
    } catch {
      /* rate limited or invalid: the page re-renders with the current state */
    }
    revalidatePath(`/visit/${token}`);
  }

  return (
    <section className="mx-auto max-w-xl px-4 py-16">
      {!visit ? (
        <>
          <h1 className="font-display text-4xl">This link is not valid</h1>
          <p className="mt-3 text-muted">The link may have expired or been replaced. Please contact the person who shared it with you to get a new one.</p>
        </>
      ) : (
        <>
          <h1 className="font-display text-4xl">Hello {visit.firstName}</h1>
          <p className="mt-3">
            Your site visit to <strong>{visit.projectName}</strong>
            {visit.scheduledAt ? <> is planned for <strong>{formatDateTimeIST(visit.scheduledAt)} IST</strong>.</> : " is being scheduled."}
          </p>
          <div className="mt-6">
            {visit.status !== "SCHEDULED" && visit.status !== "RESCHEDULED" ? (
              <Notice tone="warning">This visit is no longer open for confirmation.</Notice>
            ) : visit.confirmed ? (
              <Notice tone="success">Thank you. Your visit is confirmed.</Notice>
            ) : (
              <form action={confirm}>
                <Button type="submit">Confirm I will attend</Button>
              </form>
            )}
          </div>
          <p className="mt-8 text-xs text-muted">Need to change the time? Contact the person who arranged your visit. We do not track your location.</p>
        </>
      )}
    </section>
  );
}
