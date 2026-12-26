"use client";

import { useState } from "react";
import { Field } from "@/components/ui/field";

type PasswordFieldProps = Omit<React.ComponentProps<typeof Field>, "type">;

export function PasswordField(props: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-2">
      <Field {...props} type={visible ? "text" : "password"} />
      <label className="flex items-center gap-2 text-xs text-muted cursor-pointer w-fit">
        <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} className="size-4 accent-burgundy" />
        Show password
      </label>
    </div>
  );
}

export function Heading({ title, lead }: { title: string; lead?: string }) {
  return (
    <header className="mb-8">
      <h1 className="text-4xl leading-tight">{title}</h1>
      {lead && <p className="mt-3 text-muted">{lead}</p>}
    </header>
  );
}

export function Divider({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 my-6 text-xs uppercase tracking-widest text-muted" role="separator">
      <span className="h-px flex-1 bg-border-strong" />
      {children}
      <span className="h-px flex-1 bg-border-strong" />
    </div>
  );
}
