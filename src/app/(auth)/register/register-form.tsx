"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "../_lib/errors";
import { Divider, PasswordField } from "../_components/form-parts";

type Errors = Partial<Record<"name" | "email" | "password" | "confirm", string>>;

export function RegisterForm({ next, showGoogle, verificationRequired }: { next: string; showGoogle: boolean; verificationRequired: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    const confirm = String(form.get("confirm") ?? "");
    const errs: Errors = {};
    if (name.length < 2) errs.name = "Enter your full name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = "Enter a valid email address.";
    if (password.length < 12) errs.password = "Use at least 12 characters.";
    else if (password.length > 128) errs.password = "Use at most 128 characters.";
    if (confirm !== password) errs.confirm = "Passwords do not match.";
    setErrors(errs);
    setError(null);
    if (Object.keys(errs).length) return;

    setPending(true);
    try {
      const { error: err } = await authClient.signUp.email({ name, email, password });
      if (err) {
        setError(authErrorMessage(err, "We could not create your account. Please try again."));
        return;
      }
      if (verificationRequired) {
        setSentTo(email);
        return;
      }
      window.location.assign(next);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function onGoogle() {
    setError(null);
    setPending(true);
    try {
      const { error: err } = await authClient.signIn.social({ provider: "google", callbackURL: next });
      if (err) setError(authErrorMessage(err, "Google sign-in is unavailable right now."));
    } catch {
      setError("Google sign-in is unavailable right now.");
    } finally {
      setPending(false);
    }
  }

  if (sentTo) {
    return (
      <div className="space-y-4">
        <Notice tone="success">
          If this address can be registered, we have sent a verification link to <strong>{sentTo}</strong>. Open it to activate your account, then sign in.
        </Notice>
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="text-sm underline underline-offset-4 text-burgundy">Go to sign in</Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && <Notice tone="danger">{error}</Notice>}
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <Field label="Full name" name="name" autoComplete="name" required error={errors.name} />
        <Field label="Email" name="email" type="email" autoComplete="email" required error={errors.email} />
        <PasswordField label="Password" name="password" autoComplete="new-password" required hint="At least 12 characters." error={errors.password} />
        <Field label="Confirm password" name="confirm" type="password" autoComplete="new-password" required error={errors.confirm} />
        <p className="text-xs text-muted">By creating an account you agree to our terms and acknowledge the privacy notice.</p>
        <Button type="submit" className="w-full" disabled={pending} aria-busy={pending}>
          {pending ? "Creating account…" : "Create account"}
        </Button>
      </form>
      {showGoogle && (
        <>
          <Divider>or</Divider>
          <Button type="button" variant="outline" className="w-full" onClick={onGoogle} disabled={pending}>Continue with Google</Button>
        </>
      )}
      <p className="text-sm text-muted pt-2">
        Already registered?{" "}
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="underline underline-offset-4 text-burgundy">Sign in</Link>
      </p>
    </div>
  );
}
