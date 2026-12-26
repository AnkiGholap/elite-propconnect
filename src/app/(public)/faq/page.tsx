import type { Metadata } from "next";
import { EmptyState } from "@/components/ui/status";
import { JsonLd } from "@/components/public/json-ld";
import { PageHeader } from "@/components/public/section";
import { listPublishedFaqs } from "@/server/services/public-projects";

export const metadata: Metadata = { title: "Frequently asked questions", description: "Answers to common questions about browsing projects, enquiries and site visits.", alternates: { canonical: "/faq" } };

export default async function FaqPage() {
  const faqs = await listPublishedFaqs();
  return (
    <>
      <PageHeader title="Frequently asked questions" crumbs={[{ href: "/", label: "Home" }, { label: "FAQ" }]} />
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        {faqs.length === 0 ? (
          <EmptyState title="No questions published yet" body="Use the contact page and we will answer you directly." />
        ) : (
          <div className="divide-y divide-border border-y border-border">
            {faqs.map((f) => (
              <details key={f.id} className="group py-1">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-4 py-3 font-display text-2xl [&::-webkit-details-marker]:hidden">
                  {f.question}
                  <span aria-hidden className="text-bronze group-open:rotate-45">+</span>
                </summary>
                <p className="max-w-prose whitespace-pre-line pb-4 text-muted">{f.answer}</p>
              </details>
            ))}
          </div>
        )}
      </div>
      {faqs.length > 0 && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
          }}
        />
      )}
    </>
  );
}
