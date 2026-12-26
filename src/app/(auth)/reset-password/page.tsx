import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/components/ui/status";
import { Heading } from "../_components/form-parts";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const sp = await searchParams;
  const token = typeof sp.token === "string" ? sp.token : "";
  return (
    <>
      <Heading title="Choose a new password" lead="Use at least 12 characters." />
      {token && !sp.error ? (
        <ResetForm token={token} />
      ) : (
        <div className="space-y-4">
          <Notice tone="danger">This reset link is invalid or has expired.</Notice>
          <Link href="/forgot-password" className="text-sm underline underline-offset-4 text-burgundy">Request a new link</Link>
        </div>
      )}
    </>
  );
}
