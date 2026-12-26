import { LEGAL_REVIEW_NOTICE, PRIVACY_NOTICE_VERSION } from "@/features/public/privacy";
import { PageHeader } from "@/components/public/section";

export function LegalPage({ title, intro, children, versioned = false }: { title: string; intro: string; children: React.ReactNode; versioned?: boolean }) {
  return (
    <>
      <PageHeader title={title} intro={intro} crumbs={[{ href: "/", label: "Home" }, { label: title }]} />
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <p role="note" className="mb-10 border border-warning bg-surface-2 p-4 text-sm text-warning">
          <strong>Legal review pending.</strong> {LEGAL_REVIEW_NOTICE}
          {versioned && <span className="mt-1 block text-text">Notice version: {PRIVACY_NOTICE_VERSION}</span>}
        </p>
        <div className="space-y-8 [&_h2]:font-display [&_h2]:text-3xl [&_h2]:mb-2 [&_p]:max-w-prose [&_p]:leading-relaxed [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:space-y-1">{children}</div>
      </div>
    </>
  );
}

export function LegalSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}
