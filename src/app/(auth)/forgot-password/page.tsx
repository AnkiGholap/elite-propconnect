import type { Metadata } from "next";
import { Heading } from "../_components/form-parts";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return (
    <>
      <Heading title="Reset your password" lead="Enter your account email and we will send you a reset link." />
      <ForgotForm />
    </>
  );
}
