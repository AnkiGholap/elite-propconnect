"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Badge, EmptyState, Notice } from "@/components/ui/status";
import { formatDateIST } from "@/lib/format";
import { api } from "./api";

type Link = { id: string; token: string; projectName: string | null; campaign: string | null; clicks: number; revokedAt: Date | string | null; createdAt: Date | string };

export function ReferralPanel({ links, projects, origin }: { links: Link[]; projects: { id: string; name: string }[]; origin: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [state, setState] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const urlOf = (token: string) => `${origin}/r/${token}`;

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy("create");
    setState(null);
    const res = await api("/api/partner/referral-links", { body: { projectId: f.get("projectId") || null, campaign: f.get("campaign") ?? "" } });
    setBusy(null);
    if (res.ok) {
      form.reset();
      setState({ tone: "success", text: "Link created." });
      router.refresh();
    } else setState({ tone: "danger", text: res.message });
  }

  async function revoke(id: string) {
    setBusy(id);
    const res = await api(`/api/partner/referral-links/${id}`, { method: "DELETE" });
    setBusy(null);
    if (res.ok) router.refresh();
    else setState({ tone: "danger", text: res.message });
  }

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(urlOf(token));
      setState({ tone: "success", text: "Link copied." });
    } catch {
      setState({ tone: "danger", text: "Copy is not available in this browser. Select the link and copy it manually." });
    }
  }

  function download(l: Link) {
    const text = `ElitePropConnect referral link\n${l.projectName ? `Project: ${l.projectName}\n` : ""}${urlOf(l.token)}\n`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = `referral-${l.token}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={create} className="grid gap-4 border border-border bg-surface p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <SelectField name="projectId" label="Project (optional)" defaultValue="">
          <option value="">All projects</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </SelectField>
        <Field name="campaign" label="Label (optional)" maxLength={60} hint="For your own tracking, such as a channel name." />
        <Button type="submit" disabled={busy === "create"}>{busy === "create" ? "Creating..." : "Create link"}</Button>
      </form>
      {state && <Notice tone={state.tone}>{state.text}</Notice>}
      {links.length === 0 ? (
        <EmptyState title="No referral links yet" body="Create a link to share with prospects. Visits through your link are attributed to you." />
      ) : (
        <ul className="divide-y divide-border border border-border bg-surface">
          {links.map((l) => (
            <li key={l.id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{l.projectName ?? "All projects"}</span>
                {l.campaign && <span className="text-sm text-muted">· {l.campaign}</span>}
                {l.revokedAt ? <Badge tone="danger">Revoked</Badge> : <Badge tone="success">Active</Badge>}
                <span className="ml-auto text-sm text-muted">{l.clicks} {l.clicks === 1 ? "visit" : "visits"} · created {formatDateIST(l.createdAt)}</span>
              </div>
              <p className="break-all bg-surface-2 px-3 py-2 font-mono text-sm">{urlOf(l.token)}</p>
              {!l.revokedAt && (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => copy(l.token)}>Copy link</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => download(l)}>Download as text</Button>
                  <Button type="button" size="sm" variant="ghost" disabled={busy === l.id} onClick={() => revoke(l.id)}>Revoke<span className="sr-only"> link for {l.projectName ?? "all projects"}</span></Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
