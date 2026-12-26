import type { Metadata } from "next";
import { NotificationList } from "@/components/partner/notifications";
import { PageHeader } from "@/components/partner/ui";
import { requirePartner } from "@/server/auth/session";
import { listNotifications, unreadCount } from "@/server/services/notifications";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const actor = await requirePartner();
  const [page, unread] = await Promise.all([listNotifications(actor, { limit: 50 }), unreadCount(actor)]);
  return (
    <>
      <PageHeader title="Notifications" intro="Reminders, decisions and updates on your leads." />
      <NotificationList items={page.items} unread={unread} />
    </>
  );
}
