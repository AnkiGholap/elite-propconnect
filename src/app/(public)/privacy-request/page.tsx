import type { Metadata } from "next";
import { PageHeader } from "@/components/public/section";
import { PrivacyRequestForm } from "@/components/privacy/request-form";

export const metadata: Metadata = {
  title: "Privacy request",
  description: "Ask for a copy of your data, request deletion, or opt out of contact.",
  alternates: { canonical: "/privacy-request" },
};

export default function PrivacyRequestPage() {
  return (
    <>
      <PageHeader title="Privacy request" intro="Ask for a copy of your data, request deletion, or opt out of contact." crumbs={[{ href: "/", label: "Home" }, { href: "/privacy", label: "Privacy notice" }, { label: "Privacy request" }]} />
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <p className="mb-8 max-w-prose text-muted">
          For your safety we show the same confirmation whether or not we hold data matching your details. Our team reviews every request before acting on it.
        </p>
        <PrivacyRequestForm />
      </div>
    </>
  );
}
