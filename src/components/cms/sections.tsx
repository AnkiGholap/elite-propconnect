import Link from "next/link";
import type { Section } from "@/features/cms/schema";
import { isExternalHref } from "@/features/cms/markdown";
import { buttonClass } from "@/components/ui/button";
import { Markdown } from "./markdown";

/** Renders typed CMS sections. The page header provides the h1. */
export function Sections({ sections }: { sections: Section[] }) {
  return (
    <div className="space-y-12">
      {sections.map((s, i) => {
        switch (s.type) {
          case "hero":
            return (
              <section key={i}>
                <h2 className="font-display text-4xl sm:text-5xl">{s.heading}</h2>
                {s.subheading && <p className="mt-3 max-w-2xl text-lg text-muted">{s.subheading}</p>}
              </section>
            );
          case "text":
            return (
              <section key={i}>
                {s.heading && <h2 className="mb-3 font-display text-3xl">{s.heading}</h2>}
                <Markdown source={s.body} />
              </section>
            );
          case "list":
            return (
              <section key={i}>
                {s.heading && <h2 className="mb-3 font-display text-3xl">{s.heading}</h2>}
                <ul className="list-disc space-y-1 pl-6">{s.items.map((it, j) => <li key={j}>{it}</li>)}</ul>
              </section>
            );
          case "faq":
            return (
              <section key={i}>
                {s.heading && <h2 className="mb-3 font-display text-3xl">{s.heading}</h2>}
                <div className="divide-y divide-border border-y border-border">
                  {s.items.map((it, j) => (
                    <details key={j} className="group py-1">
                      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-4 py-3 font-display text-2xl [&::-webkit-details-marker]:hidden">
                        {it.question}
                        <span aria-hidden className="text-bronze group-open:rotate-45">+</span>
                      </summary>
                      <p className="max-w-prose whitespace-pre-line pb-4 text-muted">{it.answer}</p>
                    </details>
                  ))}
                </div>
              </section>
            );
          case "cta":
            return (
              <section key={i} className="border border-border bg-surface-2 p-6">
                <h2 className="font-display text-3xl">{s.heading}</h2>
                {s.body && <p className="mt-2 max-w-prose text-muted">{s.body}</p>}
                {isExternalHref(s.href) ? (
                  <a href={s.href} rel="noopener noreferrer" className={`${buttonClass()} mt-4`}>{s.label}</a>
                ) : (
                  <Link href={s.href} className={`${buttonClass()} mt-4`}>{s.label}</Link>
                )}
              </section>
            );
        }
      })}
    </div>
  );
}
