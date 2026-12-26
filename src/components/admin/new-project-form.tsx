"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { callApi } from "./api";

export function NewProjectForm({ builders }: { builders: { id: string; name: string }[] }) {
  const router = useRouter();
  const [builderId, setBuilderId] = useState("");
  const [name, setName] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    const res = await callApi<{ id: string }>("/api/admin/projects", "POST", { builderId, name });
    setBusy(false);
    if (!res.ok) {
      setFields(res.error.fields ?? {});
      return setError(res.error.message);
    }
    router.push(`/admin/projects/${res.data.id}/edit`);
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-5" noValidate>
      <SelectField label="Builder" required value={builderId} onChange={(e) => setBuilderId(e.target.value)} error={fields.builderId}>
        <option value="">Select a builder</option>
        {builders.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </SelectField>
      <Field label="Project name" required value={name} onChange={(e) => setName(e.target.value)} error={fields.name} maxLength={140} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Button type="submit" disabled={busy || !builderId || name.trim().length < 2}>{busy ? "Creating…" : "Create draft"}</Button>
    </form>
  );
}
