import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Badge } from "@/components/ui/status";
import { Card, DefinitionList, PageHeader } from "@/components/partner/ui";
import { CONSTRUCTION_LABEL, priceRange } from "@/features/partners/format";
import { orNotFound } from "@/features/partners/page-utils";
import { formatPaise } from "@/lib/format";
import { requirePartner } from "@/server/auth/session";
import { getPartnerProject } from "@/server/services/partners";

export const metadata: Metadata = { title: "Project" };

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePartner();
  const p = await orNotFound(getPartnerProject(actor, id));

  return (
    <>
      <PageHeader
        eyebrow={`${p.location.locality}, ${p.location.city}`}
        title={p.name}
        intro={p.tagline || undefined}
        action={
          <div className="flex flex-wrap gap-2">
            <Link href={`/partner/leads/new?project=${p.id}`} className={buttonClass()}>Register a lead</Link>
            <Link href="/partner/referrals" className={buttonClass({ variant: "outline" })}>Referral link</Link>
          </div>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-5">
          {p.description && (
            <Card title="Overview">
              <p className="whitespace-pre-line">{p.description}</p>
            </Card>
          )}
          <Card title="Configurations">
            {p.configurations.length === 0 ? (
              <p className="text-sm text-muted">Configurations will be added by the team.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[28rem] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border-strong text-xs uppercase tracking-wider text-muted">
                      <th scope="col" className="py-2 pr-3 font-medium">Type</th>
                      <th scope="col" className="py-2 pr-3 font-medium">Carpet area</th>
                      <th scope="col" className="py-2 font-medium">Indicative price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {p.configurations.map((c, i) => (
                      <tr key={i}>
                        <th scope="row" className="py-2.5 pr-3 font-medium">{c.label}</th>
                        <td className="py-2.5 pr-3">{c.carpetAreaSqft ? `${c.carpetAreaSqft} sq ft` : "—"}</td>
                        <td className="py-2.5">{priceRange([c]) === "Price on request" ? "Price on request" : `${formatPaise(c.priceMinPaise ?? c.priceMaxPaise)}${c.priceMinPaise !== null && c.priceMaxPaise !== null && c.priceMinPaise !== c.priceMaxPaise ? ` – ${formatPaise(c.priceMaxPaise)}` : ""}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-xs text-muted">{p.pricingDisclaimer}</p>
          </Card>
          <Card title="Partner terms">
            {p.partnerTerms ? <p className="whitespace-pre-line">{p.partnerTerms}</p> : <p className="text-sm text-muted">No partner-specific terms have been published for this project.</p>}
          </Card>
          {p.amenities.length > 0 && (
            <Card title="Amenities">
              <ul className="flex flex-wrap gap-2">
                {p.amenities.map((a) => <li key={a}><Badge>{a}</Badge></li>)}
              </ul>
            </Card>
          )}
        </div>
        <div className="space-y-5">
          <Card title="At a glance">
            <DefinitionList
              items={[
                { label: "Stage", value: CONSTRUCTION_LABEL[p.constructionStatus] ?? p.constructionStatus },
                { label: "Possession", value: p.possessionDate ?? "" },
                { label: "Price range", value: priceRange(p.configurations) },
                { label: "RERA", value: p.regulatory.reraNumber ? `${p.regulatory.reraNumber}${p.regulatory.reraAuthority ? ` (${p.regulatory.reraAuthority})` : ""}` : "" },
              ]}
            />
            {p.regulatory.disclaimer && <p className="mt-4 text-xs text-muted">{p.regulatory.disclaimer}</p>}
          </Card>
          <Card title="Downloads">
            {p.documents.length === 0 ? (
              <p className="text-sm text-muted">No downloads available.</p>
            ) : (
              <ul className="divide-y divide-border">
                {p.documents.map((d) => (
                  <li key={d.index} className="flex items-center justify-between gap-3 py-2.5">
                    <span>{d.title}</span>
                    <a href={`/api/partner/projects/${p.id}/documents/${d.index}`} className="font-medium text-burgundy underline underline-offset-4" download>Download<span className="sr-only"> {d.title}</span></a>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
