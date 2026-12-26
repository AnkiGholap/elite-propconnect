import type { Metadata } from "next";
import { EnquiryForm } from "@/components/public/enquiry-form";
import { PageHeader } from "@/components/public/section";
import { listPublishedSummaries } from "@/server/services/public-projects";

export const metadata: Metadata = { title: "Contact", description: "Send an enquiry or request a site visit.", alternates: { canonical: "/contact" } };

export default async function ContactPage() {
  const projects = (await listPublishedSummaries()).map((p) => ({ slug: p.slug, name: `${p.name} — ${p.locality}, ${p.city}` }));
  return (
    <>
      <PageHeader title="Contact us" intro="Tell us what you are looking for. Our team will reply to the phone number or email you provide." crumbs={[{ href: "/", label: "Home" }, { label: "Contact" }]} />
      <div className="mx-auto grid max-w-5xl gap-12 px-4 py-12 sm:px-6 md:grid-cols-2">
        <section aria-labelledby="enq-h">
          <h2 id="enq-h" className="mb-4 font-display text-3xl">Send an enquiry</h2>
          <EnquiryForm mode="enquiry" projects={projects} />
        </section>
        <section aria-labelledby="visit-h">
          <h2 id="visit-h" className="mb-4 font-display text-3xl">Book a site visit</h2>
          {projects.length === 0 ? <p className="text-muted">Site visits can be requested once projects are published.</p> : <EnquiryForm mode="visit" projects={projects} />}
        </section>
      </div>
    </>
  );
}
