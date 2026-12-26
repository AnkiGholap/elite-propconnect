import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page";
import { EmptyState, ErrorState } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { listNotifications } from "@/server/services/notifications";
import { requireStaff } from "@/components/admin/crm/guards";
import { NotificationsList } from "@/components/admin/crm/notifications-list";

export const metadata: Metadata = { title: "Notifications" };

type SP = Promise<{ unread?: string; cursor?: string }>;

export default async function NotificationsPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("/admin/notifications");
  const sp = await searchParams;
  const unreadOnly = sp.unread === "1";
  const page = await listNotifications(actor, { unreadOnly, cursor: sp.cursor }).catch(() => null);

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Admin", href: "/admin" }, { label: "Notifications" }]}
        title="Notifications"
        description="Reminders and alerts for you."
        actions={<Link href={unreadOnly ? "/admin/notifications" : "/admin/notifications?unread=1"} className={buttonClass({ variant: "outline" })}>{unreadOnly ? "Show all" : "Unread only"}</Link>}
      />
      {page === null ? (
        <ErrorState message="Notifications could not be loaded. The cursor may be out of date; go back to the first page." />
      ) : page.items.length === 0 ? (
        <EmptyState title={unreadOnly ? "You are all caught up" : "No notifications yet"} body={unreadOnly ? "No unread notifications." : "Task reminders, new leads and approvals will show up here."} />
      ) : (
        <NotificationsList
          items={page.items.map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.href, readAt: n.readAt?.toISOString() ?? null, createdAt: n.createdAt.toISOString() }))}
          nextHref={page.nextCursor ? `/admin/notifications?${new URLSearchParams({ ...(unreadOnly ? { unread: "1" } : {}), cursor: page.nextCursor })}` : null}
        />
      )}
    </>
  );
}
