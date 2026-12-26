"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useSyncExternalStore, useTransition } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Filter, Map as MapIcon, List, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/status";
import { FilterForm } from "@/components/public/filter-form";
import { ProjectCard } from "@/components/public/project-card";
import { useCompare } from "@/features/public/local-lists";
import { BUDGET_BANDS, bandFor } from "@/features/public/budget";
import { CONSTRUCTION_LABELS, TYPE_LABELS, type MapPin, type ProjectSummary } from "@/features/public/project-view";
import { FILTER_KEYS, SORTS, SORT_LABELS, hasActiveFilters, serializeSearch, type PublicSearch, type Sort } from "@/features/public/search-params";
import type { Facets } from "@/server/services/public-projects";
import { formatPaise } from "@/lib/format";

const ProjectMap = dynamic(() => import("@/components/public/project-map"), {
  ssr: false,
  loading: () => <p role="status" className="flex h-full min-h-64 items-center justify-center bg-surface-2 text-sm text-muted">Loading map…</p>,
});

type Result = { items: ProjectSummary[]; pins: MapPin[]; total: number; nextCursor: string | null };

const subscribeDesktop = (cb: () => void) => {
  const mq = window.matchMedia("(min-width: 1024px)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
const useIsDesktop = () => useSyncExternalStore(subscribeDesktop, () => window.matchMedia("(min-width: 1024px)").matches, () => false);

function chipsFor(s: PublicSearch, builders: Facets["builders"]): { key: (typeof FILTER_KEYS)[number]; label: string; amenity?: string }[] {
  const out: { key: (typeof FILTER_KEYS)[number]; label: string; amenity?: string }[] = [];
  if (s.q) out.push({ key: "q", label: `“${s.q}”` });
  if (s.city) out.push({ key: "city", label: s.city });
  if (s.locality) out.push({ key: "locality", label: s.locality });
  if (s.type) out.push({ key: "type", label: TYPE_LABELS[s.type] });
  if (s.bedrooms !== undefined) out.push({ key: "bedrooms", label: s.bedrooms >= 4 ? "4+ BHK" : `${s.bedrooms} BHK` });
  if (s.budgetMin !== undefined || s.budgetMax !== undefined) {
    const band = BUDGET_BANDS.find((b) => b.id === bandFor(s.budgetMin, s.budgetMax));
    const label = band?.label ?? [s.budgetMin !== undefined ? formatPaise(s.budgetMin) : "", s.budgetMax !== undefined ? formatPaise(s.budgetMax) : ""].join(" – ");
    out.push({ key: "budgetMin", label });
  }
  if (s.status) out.push({ key: "status", label: CONSTRUCTION_LABELS[s.status] });
  if (s.possession) out.push({ key: "possession", label: `Possession by ${s.possession}` });
  if (s.builder) out.push({ key: "builder", label: builders.find((b) => b.slug === s.builder)?.name ?? s.builder });
  s.amenities?.forEach((a) => out.push({ key: "amenities", label: a, amenity: a }));
  if (s.bbox) out.push({ key: "bbox", label: "Map area" });
  return out;
}

export function SearchExperience({ search, result, facets }: { search: PublicSearch; result: Result; facets: Facets }) {
  const stateKey = serializeSearch(search, ["cursor", "limit"]).toString();
  return <Inner key={stateKey} search={search} result={result} facets={facets} />;
}

function Inner({ search, result, facets }: { search: PublicSearch; result: Result; facets: Facets }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const isDesktop = useIsDesktop();
  const compare = useCompare();
  const [view, setView] = useState<"list" | "map">("list");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState<PublicSearch>(search);
  const [extra, setExtra] = useState<ProjectSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(result.nextCursor);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const go = useCallback(
    (next: PublicSearch) => {
      const p = serializeSearch({ ...next, cursor: undefined, limit: undefined });
      startTransition(() => router.replace(p.size ? `/projects?${p}` : "/projects", { scroll: false }));
    },
    [router],
  );

  const items = [...result.items, ...extra];
  const chips = chipsFor(search, facets.builders);
  const clearAll = () => go({ sort: search.sort });

  const removeChip = (c: (typeof chips)[number]) => {
    const next = { ...search };
    if (c.key === "budgetMin") {
      delete next.budgetMin;
      delete next.budgetMax;
    } else if (c.key === "amenities") {
      const rest = (next.amenities ?? []).filter((a) => a !== c.amenity);
      if (rest.length) next.amenities = rest;
      else delete next.amenities;
    } else delete next[c.key];
    go(next);
  };

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    setLoadError(false);
    try {
      const p = serializeSearch({ ...search, cursor, limit: undefined });
      const res = await fetch(`/api/public/projects?${p}`);
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as Result;
      setExtra((e) => [...e, ...data.items]);
      setCursor(data.nextCursor);
    } catch {
      setLoadError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  function selectOnMap(slug: string | null) {
    setSelected(slug);
    if (slug) document.getElementById(`card-${slug}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  const showMap = isDesktop || view === "map";
  const filterCount = FILTER_KEYS.filter((k) => search[k] !== undefined).length;

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,46rem)_minmax(0,1fr)]">
      <div className={cn("min-w-0", view === "map" && "hidden lg:block")}>
        <div className="z-20 border-b border-border bg-bg px-4 py-4 sm:px-6 lg:sticky lg:top-0">
          <div className="flex items-baseline justify-between gap-3">
            <h1 className="font-display text-3xl">Find your project</h1>
          </div>
          <div className="mt-3 hidden lg:block">
            <FilterForm value={search} onChange={go} facets={facets} debounceQ compact />
          </div>
          <div className="mt-3 flex gap-2 lg:hidden">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => {
                setDraft(search);
                setSheetOpen(true);
              }}
            >
              <Filter size={16} aria-hidden /> Filters{filterCount ? ` (${filterCount})` : ""}
            </Button>
            <Button type="button" variant="outline" aria-pressed={view === "map"} onClick={() => setView("map")}>
              <MapIcon size={16} aria-hidden /> Map
            </Button>
          </div>
          {chips.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Active filters">
              {chips.map((c) => (
                <li key={`${c.key}-${c.label}`}>
                  <button type="button" onClick={() => removeChip(c)} aria-label={`Remove filter ${c.label}`} className="inline-flex min-h-9 items-center gap-1.5 border border-burgundy bg-surface-2 px-3 text-sm text-burgundy">
                    {c.label} <X size={14} aria-hidden />
                  </button>
                </li>
              ))}
              <li>
                <button type="button" onClick={clearAll} className="inline-flex min-h-9 items-center px-2 text-sm underline underline-offset-4">
                  Clear all
                </button>
              </li>
            </ul>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p role="status" aria-live="polite" className="text-sm text-muted">
              {pending ? "Updating results…" : `${result.total} ${result.total === 1 ? "project" : "projects"}${result.pins.length < result.total ? ` · ${result.pins.length} on map` : ""}`}
            </p>
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted">Sort</span>
              <select value={search.sort ?? "relevance"} onChange={(e) => go({ ...search, sort: e.target.value as Sort })} className="min-h-11 border border-border-strong bg-surface px-2 text-sm">
                {SORTS.map((s) => (
                  <option key={s} value={s}>
                    {SORT_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className={cn("px-4 py-6 sm:px-6", pending && "opacity-60")} aria-busy={pending}>
          {items.length === 0 ? (
            <EmptyState
              title="No projects match these filters"
              body="Try widening the budget, removing a filter, or clearing the map area."
              action={hasActiveFilters(search) ? <Button onClick={clearAll}>Clear all filters</Button> : undefined}
            />
          ) : (
            <ul className="grid gap-5 sm:grid-cols-2">
              {items.map((p) => (
                <li key={p.slug} onMouseEnter={() => setHovered(p.slug)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(p.slug)} onBlur={() => setHovered(null)} className="flex flex-col">
                  <ProjectCard project={p} active={hovered === p.slug || selected === p.slug} className="flex-1" />
                  {p.coords && (
                    <button type="button" onClick={() => { setSelected(p.slug); if (!isDesktop) setView("map"); }} className="mt-1 inline-flex min-h-11 items-center self-start text-sm text-burgundy underline underline-offset-4">
                      Show on map
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {loadError && <div className="mt-6"><ErrorState message="More results could not be loaded." action={<Button size="sm" variant="outline" onClick={loadMore}>Retry</Button>} /></div>}
          {cursor && !loadError && (
            <div className="mt-8 text-center">
              <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Loading…" : "Load more projects"}
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className={cn("h-[calc(100dvh-8rem)] lg:sticky lg:top-0 lg:h-dvh border-l border-border", view === "list" && "hidden lg:block")}>
        {view === "map" && (
          <div className="flex items-center justify-between border-b border-border bg-bg px-4 py-2 lg:hidden">
            <p className="text-sm text-muted">{result.pins.length} on map</p>
            <Button size="sm" variant="outline" onClick={() => setView("list")}>
              <List size={16} aria-hidden /> List
            </Button>
          </div>
        )}
        <div className="h-full">
          {showMap ? (
            <ProjectMap
              pins={result.pins}
              highlightSlug={hovered}
              selectedSlug={selected}
              onSelect={selectOnMap}
              onSearchArea={(bbox) => go({ ...search, bbox })}
              fitToPins={!search.bbox}
            />
          ) : (
            <p role="status" className="flex h-full min-h-64 items-center justify-center bg-surface-2 text-sm text-muted">Loading map…</p>
          )}
        </div>
      </div>

      {compare.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-burgundy bg-burgundy px-4 py-2 text-ivory" data-surface="dark">
          <p role="status" className="text-sm">{compare.length} of 3 selected to compare</p>
          <Link href="/compare" className="inline-flex min-h-11 items-center bg-champagne px-5 text-sm font-medium text-oxblood">
            Compare
          </Link>
        </div>
      )}

      <Dialog.Root open={sheetOpen} onOpenChange={setSheetOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-charcoal/50" />
          <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col border-t border-border-strong bg-bg" aria-describedby={undefined}>
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <Dialog.Title className="font-display text-2xl">Filters</Dialog.Title>
              <Dialog.Close className="inline-flex min-h-11 min-w-11 items-center justify-center" aria-label="Close filters">
                <X aria-hidden />
              </Dialog.Close>
            </div>
            <div className="overflow-y-auto px-4 py-4">
              <FilterForm value={draft} onChange={setDraft} facets={facets} />
            </div>
            <div className="flex gap-3 border-t border-border bg-bg px-4 py-3">
              <Button variant="outline" className="flex-1" onClick={() => { setSheetOpen(false); go({ sort: search.sort }); }}>
                Reset
              </Button>
              <Button className="flex-1" onClick={() => { setSheetOpen(false); go({ ...draft, sort: search.sort, bbox: search.bbox }); }}>
                Apply
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
