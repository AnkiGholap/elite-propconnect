import Link from "next/link";
import { cn } from "@/lib/utils";
import { formatPaise } from "@/lib/format";
import { Badge } from "@/components/ui/status";
import { ProjectImage } from "@/components/public/project-image";
import { CardActions } from "@/components/public/card-actions";
import { CONSTRUCTION_LABELS, TYPE_LABELS, formatPossession, priceRangeLabel, type ProjectSummary } from "@/features/public/project-view";

export const bedroomsLabel = (b: number[]) => {
  if (b.length === 0) return null;
  const label = (n: number) => (n === 0 ? "Studio" : String(n));
  return b.length === 1 ? `${label(b[0]!)} BHK` : `${label(b[0]!)}–${label(b[b.length - 1]!)} BHK`;
};

export function ProjectCard({
  project: p,
  active = false,
  priority = false,
  showActions = true,
  headingLevel = 3,
  className,
}: {
  project: ProjectSummary;
  active?: boolean;
  priority?: boolean;
  showActions?: boolean;
  headingLevel?: 2 | 3;
  className?: string;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const bhk = bedroomsLabel(p.bedrooms);
  const types = p.types.map((t) => TYPE_LABELS[t]).join(" · ");
  return (
    <article id={`card-${p.slug}`} data-slug={p.slug} data-active={active} className={cn("group relative bg-surface border border-border data-[active=true]:border-burgundy data-[active=true]:outline data-[active=true]:outline-1 data-[active=true]:outline-burgundy", className)}>
      <ProjectImage media={p.hero} seed={p.slug} priority={priority} className="aspect-[4/3]" />
      <div className="p-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={p.constructionStatus === "READY_TO_MOVE" ? "success" : "neutral"}>{CONSTRUCTION_LABELS[p.constructionStatus]}</Badge>
          <span className="text-xs text-muted">{formatPossession(p.possessionDate, p.constructionStatus)}</span>
        </div>
        <Heading className="font-display text-2xl leading-tight">
          <Link href={`/projects/${p.slug}`} className="after:absolute after:inset-0 after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-offset-2">
            {p.name}
          </Link>
        </Heading>
        <p className="text-sm text-muted">
          {p.locality}, {p.city} · by {p.builder.name}
        </p>
        <p className="text-sm">{[bhk, types].filter(Boolean).join(" · ")}</p>
        <p className="font-medium text-burgundy">{priceRangeLabel(p.priceMinPaise, p.priceMaxPaise, (n) => formatPaise(n))}</p>
      </div>
      {showActions && <CardActions slug={p.slug} name={p.name} className="relative z-10 px-4 pb-4" />}
    </article>
  );
}
