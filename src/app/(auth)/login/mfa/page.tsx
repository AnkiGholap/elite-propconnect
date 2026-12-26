import type { Metadata } from "next";
import { safeNext } from "../../_lib/safe-next";
import { Heading } from "../../_components/form-parts";
import { MfaForm } from "./mfa-form";

export const metadata: Metadata = { title: "Verify your sign-in" };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <Heading title="Verify your sign-in" lead="Enter the 6-digit code from your authenticator app to finish signing in." />
      <MfaForm next={safeNext(sp.next)} />
    </>
  );
}
