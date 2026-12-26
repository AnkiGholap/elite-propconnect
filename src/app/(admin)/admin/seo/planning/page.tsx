import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page";
import { EditorialCalendar, KeywordPlan } from "@/components/seo/planning-manager";
import { SeoSubnav } from "@/components/seo/subnav";
import type { CalendarItem, KeywordItem } from "@/features/seo/planning";
import { requirePermission } from "@/server/auth/session";
import { listPlan } from "@/server/services/seo";

export const metadata: Metadata = { title: "Keywords and calendar" };
export const dynamic = "force-dynamic";

export default async function PlanningPage() {
  const actor = await requirePermission("seo:manage", "/admin/seo/planning");
  const [keywords, calendar] = await Promise.all([listPlan(actor, "keywords"), listPlan(actor, "calendar")]);
  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "SEO", href: "/admin/seo" }, { label: "Keywords & calendar" }]} title="Keywords and editorial calendar" description="A working plan for what to write and which searches each page should answer." />
      <SeoSubnav current="/admin/seo/planning" />
      <div className="space-y-10">
        <KeywordPlan items={keywords as unknown as KeywordItem[]} />
        <EditorialCalendar items={calendar as unknown as CalendarItem[]} />
      </div>
    </>
  );
}
