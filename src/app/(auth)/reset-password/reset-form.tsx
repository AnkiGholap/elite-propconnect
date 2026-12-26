"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "../_lib/errors";
import { PasswordField } from "../_components/form-parts";

export function ResetForm({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [pending, setPending] = useState(false);
  const router = useRouter();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const password = String(form.get("password") ?? "");
    const confirm = String(form.get("confirm") ?? "");
    const errs: typeof errors = {};
    if (password.length < 12) errs.password = "Use at least 12 characters.";
    else if (password.length > 128) errs.password = "Use at most 128 characters.";
    if (confirm !== password) errs.confirm = "Passwords do not match.";
    setErrors(errs);
    setError(null);
    if (Object.keys(errs).length) return;

    setPending(true);
    try {
      const { error: err } = await authClient.resetPassword({ newPassword: password, token });
      if (err) {
        setError(authErrorMessage(err));
        return;
      }
      router.push("/login?reset=done");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-5">
      {error && <Notice tone="danger">{error}</Notice>}
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <PasswordField label="New password" name="password" autoComplete="new-password" required error={errors.password} />
        <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required error={errors.confirm} />
        <Button type="submit" className="w-full" disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Update password"}
        </Button>
      </form>
    </div>
  );
}
