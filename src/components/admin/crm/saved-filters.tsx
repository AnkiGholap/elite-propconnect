"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { Bookmark, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inputClass } from "./shared";

type Saved = { name: string; query: string };
const STORE = "epc:admin-saved-filters:leads";

const EVENT = "epc:saved-filters";

function parse(raw: string): Saved[] {
  try {
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list) ? list.filter((s): s is Saved => typeof s?.name === "string" && typeof s?.query === "string").slice(0, 20) : [];
  } catch {
    return [];
  }
}

function snapshot(): string {
  try {
    return localStorage.getItem(STORE) ?? "[]";
  } catch {
    return "[]";
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function write(list: Saved[]) {
  try {
    localStorage.setItem(STORE, JSON.stringify(list));
  } catch {
    /* storage unavailable: saved filters are a convenience only */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function SavedFilters({ basePath, current }: { basePath: string; current: string }) {
  const raw = useSyncExternalStore(subscribe, snapshot, () => "[]");
  const list = parse(raw);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim().slice(0, 40);
    if (!n || !current) return;
    const next = [...list.filter((s) => s.name !== n), { name: n, query: current }].slice(-20);
    write(next);
    setName("");
    setNaming(false);
  };

  const remove = (n: string) => {
    const next = list.filter((s) => s.name !== n);
    write(next);
  };

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
      <span className="inline-flex items-center gap-1.5 text-muted"><Bookmark aria-hidden className="size-4" /> Saved filters</span>
      {list.length === 0 && !naming && <span className="text-muted">None yet</span>}
      {list.map((s) => (
        <span key={s.name} className="inline-flex items-center border border-border-strong bg-surface">
          <Link href={`${basePath}?${s.query}`} className="px-3 py-1.5 hover:bg-surface-2">{s.name}</Link>
          <button type="button" onClick={() => remove(s.name)} aria-label={`Remove saved filter ${s.name}`} className="grid size-8 place-items-center text-muted hover:text-danger">
            <X aria-hidden className="size-3.5" />
          </button>
        </span>
      ))}
      {naming ? (
        <form onSubmit={save} className="flex items-center gap-2">
          <label className="sr-only" htmlFor="saved-filter-name">Filter name</label>
          <input id="saved-filter-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Name this filter" className={`${inputClass} !min-h-9 w-44`} autoFocus />
          <Button type="submit" size="sm" disabled={!name.trim()}>Save</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setNaming(false)}>Cancel</Button>
        </form>
      ) : (
        <Button type="button" size="sm" variant="outline" disabled={!current} onClick={() => setNaming(true)} title={current ? undefined : "Apply a filter first"}>Save current</Button>
      )}
    </div>
  );
}
