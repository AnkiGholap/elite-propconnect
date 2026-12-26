"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { PROPERTY_TYPES, CONSTRUCTION_STATUSES } from "@/features/projects/schema";
import { BEDROOM_OPTIONS, BUDGET_BANDS, bandFor, bandRange } from "@/features/public/budget";
import { CONSTRUCTION_LABELS, TYPE_LABELS } from "@/features/public/project-view";
import type { PublicSearch } from "@/features/public/search-params";
import type { Facets } from "@/server/services/public-projects";

const control = "w-full min-h-11 px-3 bg-surface border border-border-strong rounded-[var(--radius)] text-sm";

function Labeled({ label, children, className }: { label: string; children: (id: string) => React.ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={cn("space-y-1", className)}>
      <label htmlFor={id} className="block text-xs font-medium text-muted">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

export function FilterForm({
  value,
  onChange,
  facets,
  debounceQ = false,
  compact = false,
}: {
  value: PublicSearch;
  onChange: (next: PublicSearch) => void;
  facets: Pick<Facets, "cities" | "localities" | "builders" | "amenities">;
  debounceQ?: boolean;
  compact?: boolean;
}) {
  const [q, setQ] = useState(value.q ?? "");
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(value);
  const [prevQ, setPrevQ] = useState(value.q);
  if (value.q !== prevQ) {
    setPrevQ(value.q);
    setQ(value.q ?? "");
  }
  useEffect(() => {
    latest.current = value;
  }, [value]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const set = (patch: Partial<PublicSearch>) => onChange({ ...latest.current, ...patch });
  const localities = facets.localities.filter((l) => !value.city || l.city.toLowerCase() === value.city.toLowerCase());
  const commitQ = (v: string) => set({ q: v.trim() || undefined });

  return (
    <form
      role="search"
      aria-label="Filter projects"
      onSubmit={(e) => {
        e.preventDefault();
        window.clearTimeout(timer.current);
        commitQ(q);
      }}
      className="space-y-3"
    >
      <Labeled label="Search project, locality or builder">
        {(id) => (
          <input
            id={id}
            type="search"
            value={q}
            maxLength={100}
            onChange={(e) => {
              setQ(e.target.value);
              window.clearTimeout(timer.current);
              if (debounceQ) timer.current = window.setTimeout(() => commitQ(e.target.value), 450);
              else commitQ(e.target.value);
            }}
            onBlur={() => q.trim() !== (value.q ?? "") && commitQ(q)}
            className={control}
          />
        )}
      </Labeled>
      <div className={cn("grid gap-3", compact ? "grid-cols-3" : "grid-cols-2")}>
        <Labeled label="City">
          {(id) => (
            <select id={id} value={value.city ?? ""} onChange={(e) => set({ city: e.target.value || undefined, locality: undefined })} className={control}>
              <option value="">All cities</option>
              {facets.cities.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          )}
        </Labeled>
        <Labeled label="Locality">
          {(id) => (
            <select id={id} value={value.locality ?? ""} onChange={(e) => set({ locality: e.target.value || undefined })} className={control}>
              <option value="">All localities</option>
              {[...new Set(localities.map((l) => l.name))].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          )}
        </Labeled>
        <Labeled label="Property type">
          {(id) => (
            <select id={id} value={value.type ?? ""} onChange={(e) => set({ type: (e.target.value || undefined) as PublicSearch["type"] })} className={control}>
              <option value="">All types</option>
              {PROPERTY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          )}
        </Labeled>
        <Labeled label="Bedrooms">
          {(id) => (
            <select id={id} value={value.bedrooms ?? ""} onChange={(e) => set({ bedrooms: e.target.value ? Number(e.target.value) : undefined })} className={control}>
              <option value="">Any</option>
              {BEDROOM_OPTIONS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          )}
        </Labeled>
        <Labeled label="Budget">
          {(id) => (
            <select
              id={id}
              value={bandFor(value.budgetMin, value.budgetMax)}
              onChange={(e) => {
                const r = bandRange(e.target.value);
                set({ budgetMin: r.min, budgetMax: r.max });
              }}
              className={control}
            >
              <option value="">Any budget</option>
              {BUDGET_BANDS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          )}
        </Labeled>
        <Labeled label="Construction status">
          {(id) => (
            <select id={id} value={value.status ?? ""} onChange={(e) => set({ status: (e.target.value || undefined) as PublicSearch["status"] })} className={control}>
              <option value="">Any status</option>
              {CONSTRUCTION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {CONSTRUCTION_LABELS[s]}
                </option>
              ))}
            </select>
          )}
        </Labeled>
      </div>
      <details className="border-t border-border pt-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-burgundy">More filters</summary>
        <div className="mt-2 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Labeled label="Builder">
              {(id) => (
                <select id={id} value={value.builder ?? ""} onChange={(e) => set({ builder: e.target.value || undefined })} className={control}>
                  <option value="">All builders</option>
                  {facets.builders.map((b) => (
                    <option key={b.slug} value={b.slug}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
            </Labeled>
            <Labeled label="Possession by">
              {(id) => (
                <input id={id} type="month" value={value.possession ?? ""} onChange={(e) => set({ possession: /^\d{4}-\d{2}$/.test(e.target.value) ? e.target.value : undefined })} className={control} />
              )}
            </Labeled>
          </div>
          {facets.amenities.length > 0 && (
            <fieldset>
              <legend className="mb-1 text-xs font-medium text-muted">Amenities</legend>
              <div className="flex flex-wrap gap-2">
                {facets.amenities.map((a) => {
                  const on = value.amenities?.includes(a) ?? false;
                  return (
                    <label key={a} className={cn("inline-flex min-h-11 cursor-pointer items-center gap-2 border px-3 text-sm", on ? "border-burgundy bg-surface-2 text-burgundy" : "border-border-strong bg-surface")}>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => {
                          const cur = value.amenities ?? [];
                          const next = on ? cur.filter((x) => x !== a) : [...cur, a].slice(0, 10);
                          set({ amenities: next.length ? next : undefined });
                        }}
                        className="size-4 accent-[var(--burgundy)]"
                      />
                      {a}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
        </div>
      </details>
    </form>
  );
}
