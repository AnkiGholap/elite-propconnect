import type { Metadata } from "next";
import { googleEnabled } from "@/server/auth";
import { safeNext } from "../_lib/safe-next";
import { Heading } from "../_components/form-parts";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create account" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <Heading title="Create your account" lead="Save shortlists and follow up on enquiries. Channel partners can apply for partner access after signing up." />
      <RegisterForm next={safeNext(sp.next)} showGoogle={googleEnabled} verificationRequired={process.env.APP_ENV === "production"} />
    </>
  );
}
