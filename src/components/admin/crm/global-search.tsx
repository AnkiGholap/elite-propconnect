"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

type Hit = { id: string; title: string; subtitle: string; href: string };
type Results = { projects: Hit[]; leads: Hit[]; partners: Hit[] };
type State = { status: "idle" | "loading" | "ready" | "error"; data: Results | null };

const SECTIONS: { key: keyof Results; label: string }[] = [
  { key: "leads", label: "Leads" },
  { key: "partners", label: "Partners" },
  { key: "projects", label: "Projects" },
];

/**
 * Header search box for the admin area. Mount once inside the admin shell header; results are fetched from
 * /api/admin/search, which only returns sections the viewer is permitted to see.
 */
export function GlobalSearch({ className }: { className?: string }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ status: "idle", data: null });
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setState((s) => ({ status: "loading", data: s.data }));
      try {
        const res = await fetch(`/api/admin/search?q=${encodeURIComponent(term)}`, { signal: ctl.signal, credentials: "same-origin" });
        if (!res.ok) throw new Error("search failed");
        setState({ status: "ready", data: (await res.json()) as Results });
      } catch (e) {
        if ((e as Error).name !== "AbortError") setState({ status: "error", data: null });
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const term = q.trim();
  const active = term.length >= 2;
  const total = state.data ? SECTIONS.reduce((n, s) => n + state.data![s.key].length, 0) : 0;

  return (
    <div ref={box} className={cn("relative", className)}>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (active) {
            setOpen(false);
            router.push(`/admin/search?q=${encodeURIComponent(term)}`);
          }
        }}
      >
        <label htmlFor={`${listId}-input`} className="sr-only">Search leads, partners and projects</label>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            id={`${listId}-input`}
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
            placeholder="Search leads, partners, projects"
            autoComplete="off"
            className="min-h-11 w-full rounded-[var(--radius)] border border-border-strong bg-surface pl-9 pr-3 text-sm text-text placeholder:text-muted"
          />
        </div>
      </form>
      {open && active && (
        <div id={listId} className="absolute left-0 right-0 z-50 mt-1 max-h-[70vh] overflow-y-auto border border-border-strong bg-surface text-text shadow-lg sm:min-w-[24rem]">
          {state.status === "loading" && !state.data && <p className="p-3 text-sm text-muted" role="status">Searching…</p>}
          {state.status === "error" && <p className="p-3 text-sm text-danger" role="alert">Search is unavailable right now.</p>}
          {state.data && state.status !== "error" && total === 0 && <p className="p-3 text-sm text-muted" role="status">No matches for “{term}”.</p>}
          {state.data && state.status !== "error" &&
            SECTIONS.map(({ key, label }) =>
              state.data![key].length === 0 ? null : (
                <section key={key} aria-label={label}>
                  <h3 className="bg-surface-2 px-3 py-1.5 text-[11px] font-medium uppercase tracking-wider text-muted">{label}</h3>
                  <ul>
                    {state.data![key].map((h) => (
                      <li key={h.id}>
                        <Link href={h.href} onClick={() => setOpen(false)} className="block px-3 py-2 text-sm hover:bg-surface-2">
                          <span className="block font-medium">{h.title}</span>
                          <span className="block text-xs text-muted">{h.subtitle}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ),
            )}
          <Link href={`/admin/search?q=${encodeURIComponent(term)}`} onClick={() => setOpen(false)} className="block border-t border-border px-3 py-2 text-sm underline-offset-2 hover:underline">
            See all results
          </Link>
        </div>
      )}
    </div>
  );
}
