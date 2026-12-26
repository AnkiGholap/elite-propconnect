import { Badge } from "@/components/ui/status";
import { fileUrl } from "./api";
import { formatPaise } from "@/lib/format";
import type { DraftInput } from "@/features/projects/draft";

type Preview = Omit<DraftInput, "partnerTerms" | "privateNotes"> & { partnerTerms?: string; privateNotes?: string };

const label = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-border py-2.5 text-sm sm:grid-cols-[11rem_1fr]">
      <dt className="text-muted">{k}</dt>
      <dd>{children || "—"}</dd>
    </div>
  );
}

export function SnapshotView({ data }: { data: Preview }) {
  const hero = data.media.find((m) => m.isHero) ?? data.media[0];
  return (
    <article className="space-y-8">
      <header className="grid gap-6 md:grid-cols-[1fr_1.1fr]">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-bronze">{label(data.constructionStatus)}</p>
          <h2 className="mt-1 text-5xl leading-none">{data.name}</h2>
          {data.tagline && <p className="mt-3 text-lg text-muted">{data.tagline}</p>}
          <p className="mt-3 text-sm">{[data.location.locality, data.location.city, data.location.state].filter(Boolean).join(", ")}</p>
        </div>
        {hero ? (
          <figure className="border border-border bg-surface-2 p-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fileUrl(hero.storageKey)} alt={hero.alt} className="aspect-[16/10] w-full object-cover" />
            <figcaption className="px-1 pt-1.5 text-xs text-muted">{hero.kind === "PHOTO" ? "Photograph" : label(hero.kind)}</figcaption>
          </figure>
        ) : (
          <div className="grid aspect-[16/10] place-items-center border border-dashed border-border-strong text-sm text-muted">No hero image</div>
        )}
      </header>

      {data.description && <p className="max-w-3xl whitespace-pre-line leading-relaxed">{data.description}</p>}

      <section aria-labelledby="pv-cfg">
        <h3 id="pv-cfg" className="mb-2 text-2xl">Configurations</h3>
        {data.configurations.length === 0 ? (
          <p className="text-sm text-muted">None added.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {data.configurations.map((c, i) => (
              <li key={`${c.label}-${i}`} className="border border-border bg-surface p-4">
                <p className="font-medium">{c.label || "Unnamed"} <span className="font-normal text-muted">· {label(c.type)}</span></p>
                <p className="mt-1 text-sm text-muted">{c.carpetAreaSqft ? `${c.carpetAreaSqft} sq ft carpet` : "Area on request"}</p>
                <p className="mt-2 tabular-nums">
                  {c.priceMinPaise === null && c.priceMaxPaise === null
                    ? "Price on request"
                    : [formatPaise(c.priceMinPaise), formatPaise(c.priceMaxPaise)].filter((x, j, a) => j === 0 || x !== a[0]).join(" – ")}
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">{data.pricing.disclaimer}</p>
      </section>

      <section aria-labelledby="pv-facts">
        <h3 id="pv-facts" className="mb-2 text-2xl">Details</h3>
        <dl>
          <Row k="Possession">{data.possessionDate ?? ""}</Row>
          <Row k="Total area">{data.totalAreaAcres ? `${data.totalAreaAcres} acres` : ""}</Row>
          <Row k="RERA">{[data.regulatory.reraNumber, data.regulatory.reraAuthority].filter(Boolean).join(" · ")}</Row>
          <Row k="Amenities">{data.amenities.join(", ")}</Row>
          <Row k="Address">{[data.location.addressLine, data.location.pincode].filter(Boolean).join(" ")}</Row>
          <Row k="Coordinates">
            {data.location.latitude !== null ? `${data.location.latitude}, ${data.location.longitude}` : ""}
            {data.location.latitude !== null && (data.location.coordsVerified ? <Badge tone="success">Verified</Badge> : <Badge tone="warning">Unverified</Badge>)}
          </Row>
          <Row k="Landmarks">{data.location.landmarks.map((l) => `${l.name} (${l.distanceKm} km)`).join(", ")}</Row>
          <Row k="Disclaimer">{data.regulatory.disclaimer}</Row>
          <Row k="Search listing">{data.seo.title ? `${data.seo.title} — ${data.seo.description}` : ""}{data.seo.noindex ? " (noindex)" : ""}</Row>
        </dl>
      </section>

      {data.media.length > 1 && (
        <section aria-labelledby="pv-media">
          <h3 id="pv-media" className="mb-2 text-2xl">Media</h3>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {data.media.map((m, i) => (
              <li key={`${m.storageKey}-${i}`} className="border border-border bg-surface p-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fileUrl(m.storageKey)} alt={m.alt} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                <p className="px-1 py-1 text-xs text-muted">{label(m.kind)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.documents.length > 0 && (
        <section aria-labelledby="pv-docs">
          <h3 id="pv-docs" className="mb-2 text-2xl">Documents</h3>
          <ul className="space-y-1 text-sm">
            {data.documents.map((d, i) => (
              <li key={`${d.storageKey}-${i}`} className="flex items-center gap-2">
                <a href={fileUrl(d.storageKey)} className="underline underline-offset-2" target="_blank" rel="noopener noreferrer">{d.title}</a>
                <Badge tone={d.visibility === "PUBLIC" ? "success" : d.visibility === "PARTNER" ? "info" : "warning"}>{label(d.visibility)}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(data.partnerTerms !== undefined || data.privateNotes !== undefined) && (
        <section aria-labelledby="pv-internal" className="border border-border-strong bg-surface-2 p-4">
          <h3 id="pv-internal" className="mb-2 text-2xl">Restricted content</h3>
          {data.partnerTerms !== undefined && <Row k="Partner terms">{data.partnerTerms}</Row>}
          {data.privateNotes !== undefined && <Row k="Internal notes">{data.privateNotes}</Row>}
        </section>
      )}
    </article>
  );
}
