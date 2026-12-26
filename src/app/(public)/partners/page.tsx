import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { PageHeader, Section } from "@/components/public/section";

export const metadata: Metadata = { title: "Join as Partner", description: "Apply to become a verified channel partner with access to approved projects, lead tracking and marketing packs.", alternates: { canonical: "/partners" } };

const POINTS = [
  ["Apply and verify", "Register your firm and upload KYC documents. Each application is reviewed by our operations team before access is granted."],
  ["Approved projects only", "Approved partners see partner-only project terms and materials. Public visitors never see them."],
  ["Lead ownership you can see", "Register leads with consent, with duplicate detection and a recorded ownership window."],
  ["Transparent follow-through", "Track site visits, booking requests and any commission claims in one place. Commission rules apply only where explicitly approved for a project."],
];

export default function PartnersPage() {
  return (
    <>
      <PageHeader eyebrow="Channel partners" title="Work approved projects with a clear record" intro="For real-estate brokers and consultants who want one place to find projects, register leads and follow them through." crumbs={[{ href: "/", label: "Home" }, { label: "Join as Partner" }]} />
      <Section title="What the partner workspace offers">
        <ul className="grid gap-px border border-border bg-border md:grid-cols-2">
          {POINTS.map(([t, d]) => (
            <li key={t} className="bg-surface p-6">
              <h3 className="mb-1 font-display text-2xl">{t}</h3>
              <p className="text-muted">{d}</p>
            </li>
          ))}
        </ul>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/register" className={buttonClass({ size: "lg" })}>Apply to join</Link>
          <Link href="/login" className={buttonClass({ variant: "outline", size: "lg" })}>Partner sign in</Link>
        </div>
      </Section>
    </>
  );
}
