"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "../../_lib/errors";

export function MfaForm({ next }: { next: string }) {
  const [useBackup, setUseBackup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s/g, "");
    setError(null);
    if (useBackup ? code.length < 6 : !/^\d{6}$/.test(code)) {
      setFieldError(useBackup ? "Enter one of your backup codes." : "Enter the 6-digit code.");
      return;
    }
    setFieldError(undefined);
    setPending(true);
    try {
      const { error: err } = useBackup
        ? await authClient.twoFactor.verifyBackupCode({ code })
        : await authClient.twoFactor.verifyTotp({ code });
      if (err) {
        setError(authErrorMessage(err));
        return;
      }
      window.location.assign(next);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-5">
      {error && <Notice tone="danger">{error}</Notice>}
      <form onSubmit={onSubmit} noValidate className="space-y-5" key={useBackup ? "backup" : "totp"}>
        <Field
          label={useBackup ? "Backup code" : "Authentication code"}
          name="code"
          inputMode={useBackup ? "text" : "numeric"}
          autoComplete="one-time-code"
          autoFocus
          required
          error={fieldError}
          hint={useBackup ? "Each backup code works once." : undefined}
        />
        <Button type="submit" className="w-full" disabled={pending} aria-busy={pending}>
          {pending ? "Verifying…" : "Verify and continue"}
        </Button>
      </form>
      <div className="flex flex-col gap-2 text-sm">
        <button
          type="button"
          onClick={() => {
            setUseBackup((v) => !v);
            setError(null);
            setFieldError(undefined);
          }}
          className="underline underline-offset-4 text-burgundy w-fit"
        >
          {useBackup ? "Use an authenticator code instead" : "Use a backup code instead"}
        </button>
        <Link href="/login" className="text-muted underline underline-offset-4 w-fit">Back to sign in</Link>
      </div>
    </div>
  );
}
