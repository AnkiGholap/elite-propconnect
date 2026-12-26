"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/status";
import { bedroomsLabel } from "@/components/public/project-card";
import { clearCompare, toggleCompare, useCompare, useWishlist, toggleWishlist } from "@/features/public/local-lists";
import { CONSTRUCTION_LABELS, TYPE_LABELS, formatPossession, priceRangeLabel, type ProjectSummary } from "@/features/public/project-view";
import { formatPaise } from "@/lib/format";

export function CompareView() {
  const slugs = useCompare();
  const wishlist = useWishlist();
  const [loaded, setLoaded] = useState<{ key: string; items: ProjectSummary[] } | { key: string; failed: true } | null>(null);
  const key = slugs.join(",");
  const current = loaded?.key === key ? loaded : null;
  const items = current && "items" in current ? current.items : [];
  const state = !key ? "idle" : current && "failed" in current ? "error" : current ? "idle" : "loading";

  useEffect(() => {
    if (!key) return;
    const ctl = new AbortController();
    fetch(`/api/public/projects?slugs=${encodeURIComponent(key)}&limit=3`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { items: ProjectSummary[] }) => {
        setLoaded({ key, items: key.split(",").map((s) => d.items.find((i) => i.slug === s)).filter((i): i is ProjectSummary => !!i) });
      })
      .catch((e: unknown) => {
        if (!(e instanceof DOMException && e.name === "AbortError")) setLoaded({ key, failed: true });
      });
    return () => ctl.abort();
  }, [key]);

  if (slugs.length === 0) {
    return (
      <EmptyState
        title="Nothing to compare yet"
        body="Add up to three projects with the Compare button on any project card."
        action={<Link href="/projects" className="inline-flex min-h-11 items-center bg-burgundy px-5 text-sm font-medium text-white">Browse projects</Link>}
      />
    );
  }
  if (state === "error") return <ErrorState message="The comparison could not be loaded." action={<Button size="sm" variant="outline" onClick={() => location.reload()}>Reload</Button>} />;

  const rows: [string, (p: ProjectSummary) => React.ReactNode][] = [
    ["Price", (p) => priceRangeLabel(p.priceMinPaise, p.priceMaxPaise, (n) => formatPaise(n))],
    ["Location", (p) => `${p.locality}, ${p.city}`],
    ["Builder", (p) => p.builder.name],
    ["Status", (p) => CONSTRUCTION_LABELS[p.constructionStatus]],
    ["Possession", (p) => formatPossession(p.possessionDate, p.constructionStatus)],
    ["Bedrooms", (p) => bedroomsLabel(p.bedrooms) ?? "—"],
    ["Types", (p) => p.types.map((t) => TYPE_LABELS[t]).join(", ") || "—"],
    ["RERA number", (p) => p.reraNumber ?? "Not provided"],
    ["Amenities", (p) => p.amenities.join(", ") || "—"],
  ];

  return (
    <div className="space-y-4" aria-busy={state === "loading"}>
      <div className="flex justify-between gap-3">
        <p role="status" className="text-sm text-muted">{state === "loading" ? "Loading…" : `${items.length} of 3 projects`}</p>
        <Button size="sm" variant="ghost" onClick={clearCompare}>Clear comparison</Button>
      </div>
      <div className="overflow-x-auto border border-border" role="region" aria-label="Comparison table" tabIndex={0}>
        <table className="w-full min-w-[40rem] text-left text-sm">
          <caption className="sr-only">Side-by-side comparison of selected projects</caption>
          <thead className="bg-surface-2">
            <tr>
              <td className="px-4 py-3" />
              {items.map((p) => (
                <th key={p.slug} scope="col" className="px-4 py-3 align-top">
                  <Link href={`/projects/${p.slug}`} className="font-display text-2xl underline-offset-4 hover:underline">{p.name}</Link>
                  <div className="mt-2 flex flex-wrap gap-2 font-sans text-xs font-normal">
                    <button type="button" className="min-h-11 underline underline-offset-4" onClick={() => toggleCompare(p.slug)}>Remove</button>
                    <button type="button" className="min-h-11 underline underline-offset-4" aria-pressed={wishlist.includes(p.slug)} onClick={() => toggleWishlist(p.slug)}>
                      {wishlist.includes(p.slug) ? "Saved" : "Save"}
                    </button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, cell]) => (
              <tr key={label} className="border-t border-border bg-surface">
                <th scope="row" className="px-4 py-3 font-medium text-muted">{label}</th>
                {items.map((p) => (
                  <td key={p.slug} className="px-4 py-3 align-top">{cell(p)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Prices are indicative and subject to change. Confirm details with the builder before deciding.</p>
    </div>
  );
}
