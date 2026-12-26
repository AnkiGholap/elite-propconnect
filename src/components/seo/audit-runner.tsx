"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/components/admin/api";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/status";

export function AuditRunner({ hasPrevious }: { hasPrevious: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  async function run() {
    setBusy(true);
    setMsg(null);
    const res = await callApi("/api/admin/seo/audit", "POST");
    setBusy(false);
    if (!res.ok) {
      setMsg({ tone: "danger", text: res.error.message });
      return;
    }
    setMsg({ tone: "success", text: "Audit finished." });
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <Button onClick={run} disabled={busy} aria-busy={busy}>{busy ? "Crawling published pages…" : hasPrevious ? "Run audit again" : "Run audit"}</Button>
      <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
    </div>
  );
}
