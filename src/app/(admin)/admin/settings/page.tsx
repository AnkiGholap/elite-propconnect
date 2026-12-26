import type { Metadata } from "next";
import { PageHeader, Panel } from "@/components/admin/page";
import { ErrorState } from "@/components/ui/status";
import { requirePermission } from "@/server/auth/session";
import { getSettings } from "@/server/services/settings";
import { getJobStats } from "@/server/services/jobs";
import { JobsPanel, SettingsForm } from "@/components/admin/crm/settings-panels";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const actor = await requirePermission("settings:manage", "/admin/settings");
  const [settings, jobs] = await Promise.all([getSettings(actor).catch(() => null), getJobStats(actor).catch(() => null)]);

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", href: "/admin" }, { label: "Settings" }]} title="Settings" description="Business rules and background work. Every change is recorded in the audit log." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Business rules">
          {settings ? (
            <SettingsForm initial={{ lockDays: settings.values["lead.lockDays"], slaHours: settings.values["lead.slaHours"], kycRequired: settings.values["partner.kycRequired"] }} />
          ) : (
            <ErrorState message="Settings could not be loaded." />
          )}
        </Panel>
        <Panel title="Background jobs">
          {jobs ? (
            <JobsPanel
              stats={{
                counts: jobs.counts,
                unhandledPending: jobs.unhandledPending,
                oldestDueAt: jobs.oldestDueAt?.toISOString() ?? null,
                recent: jobs.recent.map((j) => ({ id: j.id, type: j.type, status: j.status, attempts: j.attempts, lastError: j.lastError, nextRunAt: j.nextRunAt.toISOString() })),
              }}
            />
          ) : (
            <ErrorState message="Job statistics could not be loaded." />
          )}
        </Panel>
      </div>
    </>
  );
}
