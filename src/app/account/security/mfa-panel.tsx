"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/app/(auth)/_lib/errors";

type Step = "idle" | "password" | "enrol" | "codes" | "regenerate" | "disable";

function secretFromUri(uri: string): string {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}

export function MfaPanel({ enabled, staff }: { enabled: boolean; staff: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [totpUri, setTotpUri] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const secret = secretFromUri(totpUri);

  async function run(fn: () => Promise<void>) {
    setError(null);
    setPending(true);
    try {
      await fn();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  function passwordOf(form: HTMLFormElement): string | undefined {
    const value = String(new FormData(form).get("password") ?? "");
    return value ? value : undefined;
  }

  function begin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = passwordOf(e.currentTarget);
    void run(async () => {
      const { data, error: err } = await authClient.twoFactor.enable({ password: password as string });
      if (err || !data) {
        setError(authErrorMessage(err, "Could not start setup. Check your password and try again."));
        return;
      }
      if (data.method !== "totp") {
        setError("Authenticator-app setup is not available for this account.");
        return;
      }
      setTotpUri(data.totpURI);
      setCodes(data.backupCodes);
      setStep("enrol");
    });
  }

  function confirmCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code") ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code from your app.");
      return;
    }
    void run(async () => {
      const { error: err } = await authClient.twoFactor.verifyTotp({ code });
      if (err) {
        setError(authErrorMessage(err));
        return;
      }
      setStep("codes");
      router.refresh();
    });
  }

  function regenerate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = passwordOf(e.currentTarget);
    void run(async () => {
      const { data, error: err } = await authClient.twoFactor.generateBackupCodes({ password: password as string });
      if (err || !data) {
        setError(authErrorMessage(err, "Could not generate new codes."));
        return;
      }
      setCodes(data.backupCodes);
      setStep("codes");
    });
  }

  function disable(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = passwordOf(e.currentTarget);
    void run(async () => {
      const { error: err } = await authClient.twoFactor.disable({ password: password as string });
      if (err) {
        setError(authErrorMessage(err, "Could not disable multi-factor authentication."));
        return;
      }
      setStep("idle");
      setMessage("Multi-factor authentication has been turned off.");
      router.refresh();
    });
  }

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
    } catch {
      setError("Copy failed. Select the codes and copy them manually.");
    }
  }

  const passwordField = (
    <Field
      label="Current password"
      name="password"
      type="password"
      autoComplete="current-password"
      hint="Signed up with Google only and have no password? Leave this blank."
    />
  );

  return (
    <div className="space-y-5">
      {message && step === "idle" && <Notice tone="success">{message}</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}

      {step === "idle" && !enabled && (
        <>
          <p className="text-sm text-muted">
            Once enabled, you will enter a 6-digit code from your authenticator app each time you sign in. You will also receive one-time backup codes.
          </p>
          <Button onClick={() => { setStep("password"); setMessage(null); }}>Set up authenticator app</Button>
        </>
      )}

      {step === "idle" && enabled && (
        <div className="space-y-4">
          <p className="text-sm text-muted">Your account asks for an authenticator code at sign-in.</p>
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => { setStep("regenerate"); setMessage(null); }}>Generate new backup codes</Button>
            {!staff && <Button variant="outline" onClick={() => { setStep("disable"); setMessage(null); }}>Turn off</Button>}
          </div>
          {staff && <p className="text-xs text-muted">Multi-factor authentication cannot be turned off for staff accounts.</p>}
        </div>
      )}

      {step === "password" && (
        <form onSubmit={begin} className="space-y-4" noValidate>
          {passwordField}
          <div className="flex gap-3">
            <Button type="submit" disabled={pending}>{pending ? "Starting…" : "Continue"}</Button>
            <Button type="button" variant="ghost" onClick={() => { setStep("idle"); setError(null); }}>Cancel</Button>
          </div>
        </form>
      )}

      {step === "enrol" && (
        <div className="space-y-5">
          <ol className="list-decimal pl-5 space-y-3 text-sm">
            <li>
              In your authenticator app, add a new account using the setup key below (choose manual entry, time-based).
              On a phone with an authenticator installed you can also{" "}
              <a href={totpUri} className="underline underline-offset-4 text-burgundy">open the setup link</a>.
            </li>
            <li>Enter the 6-digit code the app shows to confirm.</li>
          </ol>
          <div className="border border-border-strong bg-surface-2 p-4">
            <p className="text-xs uppercase tracking-widest text-muted">Setup key</p>
            <p className="mt-1 font-mono text-lg break-all select-all" data-testid="totp-secret">{secret}</p>
          </div>
          <form onSubmit={confirmCode} className="space-y-4" noValidate>
            <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" required />
            <div className="flex gap-3">
              <Button type="submit" disabled={pending}>{pending ? "Verifying…" : "Verify and enable"}</Button>
              <Button type="button" variant="ghost" onClick={() => { setStep("idle"); setError(null); }}>Cancel</Button>
            </div>
          </form>
          <p className="text-xs text-muted">Backup codes are shown after verification.</p>
        </div>
      )}

      {step === "codes" && (
        <div className="space-y-4">
          <Notice tone="warning">Save these backup codes now. Each works once and they will not be shown again.</Notice>
          <ul className="grid grid-cols-2 gap-2 font-mono text-sm border border-border-strong bg-surface-2 p-4" aria-label="Backup codes">
            {codes.map((c) => <li key={c}>{c}</li>)}
          </ul>
          <div className="flex gap-3">
            <Button variant="outline" onClick={copyCodes}>{copied ? "Copied" : "Copy codes"}</Button>
            <Button onClick={() => { setStep("idle"); setCodes([]); setCopied(false); setMessage("Multi-factor authentication is on."); router.refresh(); }}>I have saved them</Button>
          </div>
        </div>
      )}

      {step === "regenerate" && (
        <form onSubmit={regenerate} className="space-y-4" noValidate>
          <p className="text-sm text-muted">Generating new codes invalidates all previous backup codes.</p>
          {passwordField}
          <div className="flex gap-3">
            <Button type="submit" disabled={pending}>{pending ? "Generating…" : "Generate codes"}</Button>
            <Button type="button" variant="ghost" onClick={() => { setStep("idle"); setError(null); }}>Cancel</Button>
          </div>
        </form>
      )}

      {step === "disable" && (
        <form onSubmit={disable} className="space-y-4" noValidate>
          <p className="text-sm text-muted">Your account will be protected by your password only.</p>
          {passwordField}
          <div className="flex gap-3">
            <Button type="submit" variant="danger" disabled={pending}>{pending ? "Turning off…" : "Turn off"}</Button>
            <Button type="button" variant="ghost" onClick={() => { setStep("idle"); setError(null); }}>Cancel</Button>
          </div>
        </form>
      )}
    </div>
  );
}
