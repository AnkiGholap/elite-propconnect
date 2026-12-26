import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Notice } from "@/components/ui/status";
import { buttonClass } from "@/components/ui/button";
import { Card, DefinitionList, PageHeader, TextLink } from "@/components/partner/ui";
import { ProjectUpdateForm } from "@/components/builder/forms";
import { PROJECT_STATUS_LABEL, RequestStatusBadge, UNIT_STATUS_LABEL } from "@/components/builder/ui";
import { orNotFound } from "@/features/builder-portal/page-utils";
import { formatDateIST, formatPaise } from "@/lib/format";
import { requireBuilder } from "@/server/auth/session";
import { getBuilderProject } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: "Project" };
export const dynamic = "force-dynamic";

const CONSTRUCTION: Record<string, string> = { UPCOMING: "Upcoming", NEW_LAUNCH: "New launch", UNDER_CONSTRUCTION: "Under construction", READY_TO_MOVE: "Ready to move" };

export default async function BuilderProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireBuilder();
  const { id } = await params;
  const p = await orNotFound(getBuilderProject(actor, id));
  const pub = p.published;
  const blocked = p.requests.some((r) => r.kind === "PROJECT_UPDATE" && r.status === "PENDING");

  return (
    <>
      <PageHeader
        eyebrow={p.builderName}
        title={p.name}
        intro={pub?.tagline || undefined}
        action={<Link href={`/builder/inventory?project=${p.id}`} className={buttonClass({ variant: "outline" })}>View inventory</Link>}
      />
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Badge tone={p.live ? "success" : "neutral"}>{p.live ? "Live on the site" : (PROJECT_STATUS_LABEL[p.status] ?? p.status)}</Badge>
        {p.publishedAt && <span className="text-sm text-muted">Published {formatDateIST(p.publishedAt)} (version {p.publishedVersion})</span>}
      </div>

      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-5">
          <Card title="Published listing">
            {pub ? (
              <>
                <DefinitionList
                  items={[
                    { label: "Construction status", value: CONSTRUCTION[pub.constructionStatus] ?? pub.constructionStatus },
                    { label: "Possession", value: pub.possessionDate },
                    { label: "Location", value: [pub.location.locality, pub.location.city, pub.location.state].filter(Boolean).join(", ") },
                    { label: "RERA number", value: pub.regulatory.reraNumber },
                  ]}
                />
                {pub.description && <p className="mt-4 whitespace-pre-line text-[15px]">{pub.description}</p>}
              </>
            ) : (
              <p className="text-muted">This project is not published yet. The listing appears here once it goes live.</p>
            )}
          </Card>
          {pub && pub.configurations.length > 0 && (
            <Card title="Configurations">
              <ul className="divide-y divide-border">
                {pub.configurations.map((c) => (
                  <li key={c.label} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span>{c.label}{c.carpetAreaSqft ? <span className="text-sm text-muted"> · {c.carpetAreaSqft} sq ft</span> : null}</span>
                    <span className="tabular-nums">{c.priceMinPaise === null ? "Price on request" : `${formatPaise(c.priceMinPaise)}${c.priceMaxPaise && c.priceMaxPaise !== c.priceMinPaise ? ` to ${formatPaise(c.priceMaxPaise)}` : ""}`}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {pub && pub.amenities.length > 0 && (
            <Card title="Amenities">
              <ul className="flex flex-wrap gap-2">{pub.amenities.map((a) => <li key={a}><Badge>{a}</Badge></li>)}</ul>
            </Card>
          )}
        </div>

        <div className="space-y-5">
          <Card title="Inventory">
            <dl className="grid grid-cols-2 gap-3">
              {(["AVAILABLE", "HOLD", "BOOKED", "UNAVAILABLE"] as const).map((k) => (
                <div key={k}><dd className="font-display text-3xl tabular-nums">{p.unitCounts[k]}</dd><dt className="text-sm text-muted">{UNIT_STATUS_LABEL[k]}</dt></div>
              ))}
            </dl>
          </Card>
          <Card title="Your requests" action={<TextLink href="/builder/requests">All</TextLink>}>
            {p.requests.length === 0 ? (
              <p className="text-sm text-muted">No requests for this project yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {p.requests.map((r) => (
                  <li key={r.id} className="py-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2"><span className="font-medium">{r.kindLabel}</span><RequestStatusBadge status={r.status} /></div>
                    <p className="text-xs text-muted">{r.summary} · {formatDateIST(r.createdAt)}</p>
                    {r.reviewNote && <p className="mt-1">Reason: {r.reviewNote}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <section id="propose" className="mt-8 border border-border bg-surface p-5" aria-labelledby="propose-h">
        <h2 id="propose-h" className="mb-1 font-display text-2xl">Propose an update</h2>
        <p className="mb-5 max-w-2xl text-sm text-muted">Tell us what should change. Nothing on the listing changes until our team reviews and approves it.</p>
        {p.editable ? <ProjectUpdateForm projectId={p.id} initial={p.editable} blocked={blocked} /> : <Notice tone="warning">This project cannot accept update requests right now. Contact your relationship manager.</Notice>}
      </section>
    </>
  );
}
