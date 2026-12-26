"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/status";
import { callApi } from "@/components/admin/api";
import { formatDateTimeIST } from "@/lib/format";
import type { ProviderCard } from "@/server/services/marketing-connections";
import { IntegrationBadge } from "./ui";

type Account = { id: string; label: string; channel: string; status: string; expiresAt: string | null };
type WebhookEvent = { id: string; provider: string; eventId: string; error: string | null; receivedAt: string };

export function ConnectionsView({ providers, accounts, canConnect }: { providers: ProviderCard[]; accounts: Account[]; canConnect: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [fetchedEvents, setEvents] = useState<WebhookEvent[] | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const events = canConnect ? fetchedEvents : [];

  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!canConnect) return;
    let live = true;
    void callApi<{ events: WebhookEvent[] }>("/api/marketing/webhook-events?failed=true", "GET").then((r) => {
      if (!live) return;
      if (r.ok) setEvents(r.data.events);
      else setEventsError(r.error.message);
    });
    return () => {
      live = false;
    };
  }, [canConnect, nonce]);

  async function connect(p: ProviderCard) {
    setBusy(p.provider);
    setMsg(null);
    if (p.connect.mode === "oauth") {
      const r = await callApi<{ url: string }>("/api/marketing/connections/meta/start", "POST", {});
      if (r.ok) {
        window.location.assign(r.data.url);
        return;
      }
      setMsg({ tone: "danger", text: r.error.message });
    } else {
      const r = await callApi(`/api/marketing/connections/${p.provider}/recheck`, "POST", {});
      setMsg(r.ok ? { tone: "success", text: `${p.label} checked.` } : { tone: "danger", text: r.error.message });
      router.refresh();
    }
    setBusy(null);
  }
  async function recheck(p: ProviderCard) {
    setBusy(`re-${p.provider}`);
    const r = await callApi(`/api/marketing/connections/${p.provider}/recheck`, "POST", {});
    setMsg(r.ok ? { tone: "success", text: `${p.label} re-checked.` } : { tone: "danger", text: r.error.message });
    setBusy(null);
    router.refresh();
  }
  async function disconnect(a: Account) {
    if (!window.confirm(`Disconnect ${a.label}? Scheduled posts for this account will fail until it is reconnected.`)) return;
    setBusy(a.id);
    const r = await callApi(`/api/marketing/connections/accounts/${a.id}`, "DELETE");
    setMsg(r.ok ? { tone: "success", text: "Account disconnected." } : { tone: "danger", text: r.error.message });
    setBusy(null);
    router.refresh();
  }
  async function replay(e: WebhookEvent) {
    setBusy(e.id);
    const r = await callApi("/api/webhooks/replay", "POST", { eventId: e.id });
    setMsg(r.ok ? { tone: "success", text: "Event replayed and processed." } : { tone: "danger", text: r.error.message });
    setBusy(null);
    setNonce((n) => n + 1);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
      {providers.map((p) => {
        const mine = p.provider === "meta" ? accounts : [];
        const disabled = !p.connect.enabled || busy !== null;
        const reasonId = `reason-${p.provider}`;
        return (
          <section key={p.provider} aria-labelledby={`h-${p.provider}`} className="border border-border bg-surface">
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-5">
              <div>
                <h2 id={`h-${p.provider}`} className="text-2xl">{p.label}</h2>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                  <IntegrationBadge status={p.status} />
                  <span className="text-muted">{p.lastCheckedAt ? `Last check ${formatDateTimeIST(p.lastCheckedAt)} IST` : "Never checked"}</span>
                  {p.apiVersion && <span className="text-muted">API {p.apiVersion}</span>}
                </div>
                {p.reason && <p className="mt-2 max-w-2xl text-sm">{p.reason}</p>}
              </div>
              <div className="flex flex-col items-start gap-2 sm:items-end">
                <div className="flex gap-2">
                  <Button onClick={() => connect(p)} disabled={disabled} aria-describedby={p.connect.disabledReason ? reasonId : undefined}>
                    {busy === p.provider ? "Working…" : p.connect.label}
                  </Button>
                  {p.status !== "NOT_CONFIGURED" && p.connect.mode === "oauth" && (
                    <Button variant="outline" onClick={() => recheck(p)} disabled={!canConnect || busy !== null}>
                      {busy === `re-${p.provider}` ? "Checking…" : "Re-check"}
                    </Button>
                  )}
                </div>
                {p.connect.disabledReason && (
                  <p id={reasonId} className="max-w-xs text-xs text-muted sm:text-right">{p.connect.disabledReason}</p>
                )}
              </div>
            </header>

            <div className="grid gap-6 p-5 md:grid-cols-2">
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-medium">Required environment</h3>
                  <ul className="mt-1 space-y-0.5 font-mono text-xs text-muted">
                    {p.requiredEnv.map((e) => (
                      <li key={e} className={p.missingEnv.includes(e) ? "text-danger" : ""}>{e}{p.missingEnv.includes(e) ? " (missing)" : ""}</li>
                    ))}
                  </ul>
                </div>
                {p.scopeNotes.length > 0 && (
                  <div>
                    <h3 className="text-sm font-medium">Permissions requested</h3>
                    <dl className="mt-1 space-y-2 text-sm">
                      {p.scopeNotes.map((s) => (
                        <div key={s.purpose}>
                          <dt className="text-muted">{s.purpose}</dt>
                          <dd className="font-mono text-xs">{s.scopes.join(", ")}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
                <div>
                  <h3 className="text-sm font-medium">Capabilities available now</h3>
                  <p className="text-sm text-muted">{p.capabilities.length ? p.capabilities.join(", ") : "None until credentials are configured."}</p>
                </div>
              </div>
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-medium">App review and account notes</h3>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted">{p.reviewNotes.map((n) => <li key={n}>{n}</li>)}</ul>
                </div>
                {p.webhook && (
                  <div>
                    <h3 className="text-sm font-medium">Webhook</h3>
                    <p className="break-all font-mono text-xs">{p.webhook.url}</p>
                    <p className="mt-1 text-sm text-muted">
                      Verify token {p.webhook.verifyTokenConfigured ? "set" : "missing"} · Signing secret {p.webhook.signingSecretConfigured ? "set" : "missing"} · {p.webhook.failedEvents} failed event(s)
                    </p>
                  </div>
                )}
              </div>
            </div>

            {mine.length > 0 && (
              <div className="border-t border-border p-5">
                <h3 className="mb-2 text-sm font-medium">Connected accounts</h3>
                <ul className="divide-y divide-border">
                  {mine.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                      <span>
                        {a.label} <span className="text-muted">· {a.channel}{a.expiresAt ? ` · token expires ${formatDateTimeIST(a.expiresAt)} IST` : ""}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <IntegrationBadge status={a.status} />
                        <Button variant="outline" size="sm" disabled={!canConnect || busy !== null} onClick={() => disconnect(a)}>Disconnect</Button>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        );
      })}

      <section aria-labelledby="h-events" className="border border-border bg-surface p-5">
        <h2 id="h-events" className="text-2xl">Failed webhook events</h2>
        <p className="mb-3 text-sm text-muted">Events that were stored but could not be processed. Replay after fixing the cause, for example reconnecting a Page.</p>
        {!canConnect ? (
          <p className="text-sm text-muted">Viewing and replaying events needs marketing:connect.</p>
        ) : eventsError ? (
          <Notice tone="danger">{eventsError}</Notice>
        ) : events === null ? (
          <p className="text-sm text-muted" role="status">Loading…</p>
        ) : events.length === 0 ? (
          <p className="text-sm text-muted">No failed events.</p>
        ) : (
          <ul className="divide-y divide-border">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-mono text-xs">{e.provider} · {e.eventId}</p>
                  <p className="text-danger">{e.error}</p>
                  <p className="text-xs text-muted">Received {formatDateTimeIST(e.receivedAt)} IST</p>
                </div>
                <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => replay(e)}>{busy === e.id ? "Replaying…" : "Replay"}</Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
