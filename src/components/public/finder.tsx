"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Search } from "lucide-react";
import { BEDROOM_OPTIONS, BUDGET_BANDS, bandRange } from "@/features/public/budget";
import { PROPERTY_TYPES } from "@/features/projects/schema";
import { TYPE_LABELS } from "@/features/public/project-view";

const sel =
  "w-full min-h-11 bg-transparent px-3 text-sm text-ivory border border-champagne/30 rounded-[var(--radius)] [&>option]:text-charcoal";

export function Finder({ cities }: { cities: string[] }) {
  const router = useRouter();
  const id = useId();
  const [q, setQ] = useState("");
  const [city, setCity] = useState("");
  const [type, setType] = useState("");
  const [budget, setBudget] = useState("");
  const [bedrooms, setBedrooms] = useState("");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (city) p.set("city", city);
    if (type) p.set("type", type);
    if (bedrooms) p.set("bedrooms", bedrooms);
    const { min, max } = bandRange(budget);
    if (min !== undefined) p.set("budgetMin", String(min));
    if (max !== undefined) p.set("budgetMax", String(max));
    router.push(`/projects${p.size ? `?${p}` : ""}`);
  }

  return (
    <form
      onSubmit={submit}
      action="/projects"
      role="search"
      aria-label="Find a project"
      data-surface="dark"
      className="border border-champagne/40 bg-oxblood/60 p-3 grid gap-3 md:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr_0.8fr_auto] items-end"
    >
      <div>
        <label htmlFor={`${id}-q`} className="block text-xs tracking-wide text-champagne mb-1">Project, locality or builder</label>
        <div className="relative">
          <Search aria-hidden size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-champagne" />
          <input id={`${id}-q`} name="q" value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} placeholder="Search" className={`${sel} pl-9 placeholder:text-ivory/60`} />
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-c`} className="block text-xs tracking-wide text-champagne mb-1">Location</label>
        <select id={`${id}-c`} name="city" value={city} onChange={(e) => setCity(e.target.value)} className={sel}>
          <option value="">All cities</option>
          {cities.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-t`} className="block text-xs tracking-wide text-champagne mb-1">Property type</label>
        <select id={`${id}-t`} name="type" value={type} onChange={(e) => setType(e.target.value)} className={sel}>
          <option value="">All types</option>
          {PROPERTY_TYPES.map((t) => (
            <option key={t} value={t}>{TYPE_LABELS[t]}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-b`} className="block text-xs tracking-wide text-champagne mb-1">Budget</label>
        <select id={`${id}-b`} value={budget} onChange={(e) => setBudget(e.target.value)} className={sel}>
          <option value="">Any budget</option>
          {BUDGET_BANDS.map((b) => (
            <option key={b.id} value={b.id}>{b.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-h`} className="block text-xs tracking-wide text-champagne mb-1">BHK</label>
        <select id={`${id}-h`} name="bedrooms" value={bedrooms} onChange={(e) => setBedrooms(e.target.value)} className={sel}>
          <option value="">Any</option>
          {BEDROOM_OPTIONS.map((b) => (
            <option key={b.value} value={b.value}>{b.label}</option>
          ))}
        </select>
      </div>
      <button type="submit" className="min-h-11 px-6 bg-champagne text-oxblood text-sm font-medium tracking-wide hover:brightness-110 rounded-[var(--radius)] md:col-span-2 lg:col-span-1">
        Search properties
      </button>
    </form>
  );
}
