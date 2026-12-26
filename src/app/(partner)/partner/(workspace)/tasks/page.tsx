import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Card } from "@/components/partner/ui";
import { TaskForm, TaskList } from "@/components/partner/tasks";
import { one } from "@/features/partners/page-utils";
import { listTasks } from "@/features/partners/workspace";
import { cn } from "@/lib/utils";
import { requirePartner } from "@/server/auth/session";
import { listPartnerLeads } from "@/server/services/leads";

export const metadata: Metadata = { title: "Tasks" };

export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const done = one(sp.filter) === "done";
  const actor = await requirePartner();
  const [tasks, leads] = await Promise.all([listTasks(actor, { filter: done ? "done" : "open" }), listPartnerLeads(actor, { limit: 50 })]);
  const tab = (active: boolean) => cn("inline-flex min-h-11 items-center border px-4 text-sm", active ? "border-burgundy bg-burgundy text-white" : "border-border-strong hover:bg-surface-2");

  return (
    <>
      <PageHeader title="Tasks" intro="Follow-ups and reminders. Times are shown in India Standard Time." />
      <Card title="New task" className="mb-6">
        <TaskForm leads={leads.items.map((l) => ({ id: l.id, name: l.name }))} defaultLeadId={one(sp.lead)} />
      </Card>
      <nav aria-label="Task filter" className="mb-4 flex gap-2">
        <Link href="/partner/tasks" className={tab(!done)} aria-current={!done ? "true" : undefined}>Open</Link>
        <Link href="/partner/tasks?filter=done" className={tab(done)} aria-current={done ? "true" : undefined}>Completed</Link>
      </nav>
      <TaskList tasks={tasks} doneView={done} />
    </>
  );
}
