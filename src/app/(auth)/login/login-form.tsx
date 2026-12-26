"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "../_lib/errors";
import { Divider, PasswordField } from "../_components/form-parts";

export function LoginForm({ next, showGoogle, passwordReset }: { next: string; showGoogle: boolean; passwordReset: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [pending, setPending] = useState(false);
  const router = useRouter();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const errs: typeof fieldErrors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = "Enter a valid email address.";
    if (!password) errs.password = "Enter your password.";
    setFieldErrors(errs);
    setError(null);
    if (Object.keys(errs).length) return;

    setPending(true);
    try {
      const { data, error: err } = await authClient.signIn.email({ email, password });
      if (err) {
        setError(authErrorMessage(err));
        return;
      }
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
        router.push(`/login/mfa?next=${encodeURIComponent(next)}`);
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

  return (
    <div className="space-y-5">
      {passwordReset && <Notice tone="success">Your password was updated. Sign in with the new password.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <Field label="Email" name="email" type="email" autoComplete="username" required error={fieldErrors.email} />
        <PasswordField label="Password" name="password" autoComplete="current-password" required error={fieldErrors.password} />
        <div className="flex justify-end -mt-2">
          <Link href="/forgot-password" className="text-sm underline underline-offset-4 text-burgundy">Forgot password?</Link>
        </div>
        <Button type="submit" className="w-full" disabled={pending} aria-busy={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      {showGoogle && (
        <>
          <Divider>or</Divider>
          <Button type="button" variant="outline" className="w-full" onClick={onGoogle} disabled={pending}>Continue with Google</Button>
        </>
      )}
      <p className="text-sm text-muted pt-2">
        New here?{" "}
        <Link href={`/register?next=${encodeURIComponent(next)}`} className="underline underline-offset-4 text-burgundy">Create an account</Link>
      </p>
    </div>
  );
}
