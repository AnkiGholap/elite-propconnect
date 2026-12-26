import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { PageHeader, Section } from "@/components/public/section";

export const metadata: Metadata = { title: "About", description: "What ElitePropConnect is and how it works with builders and channel partners.", alternates: { canonical: "/about" } };

export default function AboutPage() {
  return (
    <>
      <PageHeader eyebrow="About" title="A curated network for buying homes" intro="ElitePropConnect brings builders, channel partners and home seekers onto one set of project facts." crumbs={[{ href: "/", label: "Home" }, { label: "About" }]} />
      <Section title="How we work">
        <div className="grid gap-8 md:grid-cols-3">
          {[
            ["One source of truth", "Every project page, partner pack and campaign is generated from the same approved project record, so a price or date is never different in two places."],
            ["Disclosed by default", "RERA registration, a price disclaimer and the last price update date are required before a project can be published."],
            ["Humans approve", "Projects are published by the editorial team. Nothing goes live automatically and nothing is shown that has not been approved."],
          ].map(([t, d]) => (
            <div key={t} className="border-t-2 border-burgundy pt-4">
              <h3 className="mb-2 font-display text-2xl">{t}</h3>
              <p className="text-muted">{d}</p>
            </div>
          ))}
        </div>
        <div className="mt-10 flex flex-wrap gap-3">
          <Link href="/projects" className={buttonClass({ size: "lg" })}>Explore projects</Link>
          <Link href="/partners" className={buttonClass({ variant: "outline", size: "lg" })}>Join as Partner</Link>
        </div>
      </Section>
    </>
  );
}
