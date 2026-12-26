"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callApi } from "@/components/admin/api";
import { formatDateTimeIST } from "@/lib/format";
import { FormMessage, type Feedback } from "./shared";

export type NotificationRow = { id: string; title: string; body: string | null; href: string | null; readAt: string | null; createdAt: string };

export function NotificationsList({ items, nextHref }: { items: NotificationRow[]; nextHref: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const unread = items.filter((i) => !i.readAt).length;

  async function mark(body: { all: true } | { ids: string[] }) {
    setBusy(true);
    setFeedback(null);
    const res = await callApi("/api/admin/notifications", "POST", body);
    setBusy(false);
    if (res.ok) router.refresh();
    else setFeedback({ tone: "danger", text: res.error.message });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted" aria-live="polite">{unread} unread on this page</p>
        <Button variant="outline" size="sm" onClick={() => mark({ all: true })} disabled={busy}>Mark all as read</Button>
      </div>
      <FormMessage feedback={feedback} />
      <ul className="divide-y divide-border border border-border bg-surface">
        {items.map((n) => (
          <li key={n.id} className={`flex items-start gap-3 p-4 ${n.readAt ? "" : "bg-surface-2"}`}>
            <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-burgundy"}`} />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">{n.href ? <Link href={n.href} onClick={() => !n.readAt && mark({ ids: [n.id] })} className="underline-offset-2 hover:underline">{n.title}</Link> : n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</p>
              {n.body && <p className="mt-0.5 break-words text-muted">{n.body}</p>}
              <p className="mt-1 text-xs text-muted">{formatDateTimeIST(n.createdAt)}</p>
            </div>
            {!n.readAt && <Button variant="ghost" size="sm" onClick={() => mark({ ids: [n.id] })} disabled={busy}>Mark read</Button>}
          </li>
        ))}
      </ul>
      {nextHref && <div className="flex justify-end"><Link href={nextHref} className="inline-flex min-h-9 items-center rounded-[var(--radius)] border border-border-strong px-3 text-sm hover:bg-surface-2">Older notifications</Link></div>}
    </div>
  );
}
