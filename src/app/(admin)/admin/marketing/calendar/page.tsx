import type { Metadata } from "next";
import { requirePermission } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { PageHeader } from "@/components/admin/page";
import { CalendarView } from "@/components/marketing/calendar-view";

export const metadata: Metadata = { title: "Publishing calendar" };

export default async function CalendarPage() {
  const actor = await requirePermission("marketing:read", "/admin/marketing/calendar");
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Marketing", href: "/admin/marketing" }, { label: "Calendar" }]}
        title="Publishing calendar"
        description="All times are India Standard Time. Drag a scheduled post to another day, or open it to pick an exact time."
      />
      <CalendarView canDraft={can(actor, "marketing:draft")} />
    </>
  );
}
