import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/server/auth/session";
import { listLeadOptionsStaff, listProjectOptions } from "@/server/services/visits";
import { PageHeader } from "@/components/admin/page";
import { NewBookingForm } from "@/components/bookings/new-booking-form";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { BOOKING_NO_PAYMENT_COPY } from "@/features/bookings/labels";
import { one } from "@/features/partners/page-utils";

export const metadata: Metadata = { title: "Request a hold" };
export const dynamic = "force-dynamic";

export default async function NewBookingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const actor = await requirePermission("booking:manage", "/admin/bookings/new");
  const q = one(sp.q)?.slice(0, 80) ?? "";
  const [leads, projects] = await Promise.all([listLeadOptionsStaff(actor, q), listProjectOptions(actor)]);
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Bookings", href: "/admin/bookings" }, { label: "Request a hold" }]} title="Request a hold" description="Reserve an available unit for a lead while the builder confirms." />
      <div className="mb-6 max-w-xl"><Notice tone="info">{BOOKING_NO_PAYMENT_COPY}</Notice></div>
      <form role="search" className="mb-6 flex max-w-xl items-end gap-3">
        <Field name="q" label="Find a lead by name or phone" defaultValue={q} className="flex-1" />
        <Button type="submit" variant="outline">Search</Button>
        {q && <Link href="/admin/bookings/new" className="min-h-11 content-center text-sm underline">Clear</Link>}
      </form>
      <NewBookingForm base="/api/admin" leads={leads.map((l) => ({ id: l.id, name: l.name }))} projects={projects} redirectBase="/admin/bookings" />
    </>
  );
}
