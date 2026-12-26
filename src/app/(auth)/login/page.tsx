import type { Metadata } from "next";
import { googleEnabled } from "@/server/auth";
import { safeNext } from "../_lib/safe-next";
import { Heading } from "../_components/form-parts";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <Heading title="Welcome back" lead="Sign in to your ElitePropConnect account." />
      <LoginForm next={safeNext(sp.next)} showGoogle={googleEnabled} passwordReset={sp.reset === "done"} />
    </>
  );
}
