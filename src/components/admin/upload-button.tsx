"use client";

import { useId, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { uploadFile, type UploadResult } from "./api";

export function UploadButton({
  purpose,
  accept,
  label,
  multiple = false,
  disabled,
  onUploaded,
}: {
  purpose: string;
  accept: string;
  label: string;
  multiple?: boolean;
  disabled?: boolean;
  onUploaded: (result: UploadResult, file: File) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    for (const f of files) {
      const res = await uploadFile(f, purpose);
      if (res.ok) onUploaded(res.data, f);
      else {
        setError(`${f.name}: ${res.error.message}`);
        break;
      }
    }
    setBusy(false);
  }

  return (
    <div>
      <input ref={input} id={id} type="file" accept={accept} multiple={multiple} className="sr-only" onChange={onChange} disabled={busy || disabled} aria-describedby={error ? `${id}-e` : undefined} />
      <Button type="button" variant="outline" size="sm" disabled={busy || disabled} onClick={() => input.current?.click()}>
        <Upload aria-hidden className="size-4" />
        {busy ? "Uploading…" : label}
      </Button>
      <p aria-live="polite" id={`${id}-e`} role={error ? "alert" : undefined} className="mt-1 text-xs text-danger">{error}</p>
    </div>
  );
}
