"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "../_lib/errors";

export function ForgotForm() {
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim().toLowerCase();
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFieldError("Enter a valid email address.");
      return;
    }
    setFieldError(undefined);
    setPending(true);
    try {
      const { error: err } = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
      if (err && (err.status === 429 || (err.status ?? 0) >= 500)) {
        setError(authErrorMessage(err));
        return;
      }
      setDone(true);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <div className="space-y-4">
        <Notice tone="success">If an account exists for that address, a reset link is on its way. The link expires in one hour.</Notice>
        <Link href="/login" className="text-sm underline underline-offset-4 text-burgundy">Back to sign in</Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && <Notice tone="danger">{error}</Notice>}
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <Field label="Email" name="email" type="email" autoComplete="email" required error={fieldError} />
        <Button type="submit" className="w-full" disabled={pending} aria-busy={pending}>
          {pending ? "Sending…" : "Send reset link"}
        </Button>
      </form>
      <Link href="/login" className="text-sm underline underline-offset-4 text-muted">Back to sign in</Link>
    </div>
  );
}
