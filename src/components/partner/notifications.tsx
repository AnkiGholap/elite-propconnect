"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, Notice } from "@/components/ui/status";
import { formatDateTimeIST } from "@/lib/format";
import { cn } from "@/lib/utils";
import { api } from "./api";

type Item = { id: string; title: string; body: string | null; href: string | null; readAt: Date | string | null; createdAt: Date | string };

export function NotificationList({ items, unread }: { items: Item[]; unread: number }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function mark(body: { ids: string[] } | { all: true }) {
    setBusy(true);
    setError(null);
    const res = await api("/api/partner/notifications", { body });
    setBusy(false);
    res.ok ? router.refresh() : setError(res.message);
  }

  if (items.length === 0) return <EmptyState title="You are all caught up" body="Reminders, lead updates and decisions from the team will appear here." />;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p aria-live="polite" className="text-sm text-muted">{unread === 0 ? "No unread notifications" : `${unread} unread`}</p>
        {unread > 0 && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => mark({ all: true })}>Mark all as read</Button>}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <ul className="divide-y divide-border border border-border bg-surface">
        {items.map((n) => (
          <li key={n.id} className={cn("flex flex-wrap items-start gap-3 p-4", !n.readAt && "bg-surface-2")}>
            <span aria-hidden className={cn("mt-2 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-burgundy")} />
            <div className="min-w-0 flex-1">
              <p className={cn(!n.readAt && "font-medium")}>
                {n.href ? (
                  <Link href={n.href} onClick={() => !n.readAt && void api("/api/partner/notifications", { body: { ids: [n.id] } })} className="underline decoration-border-strong underline-offset-4 hover:decoration-burgundy">{n.title}</Link>
                ) : n.title}
                {!n.readAt && <span className="sr-only"> (unread)</span>}
              </p>
              {n.body && <p className="text-sm text-muted">{n.body}</p>}
              <p className="mt-0.5 text-xs text-muted">{formatDateTimeIST(n.createdAt)}</p>
            </div>
            {!n.readAt && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => mark({ ids: [n.id] })}>Mark read<span className="sr-only">: {n.title}</span></Button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
