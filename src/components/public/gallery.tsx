"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { ProjectImage } from "@/components/public/project-image";
import { MEDIA_KIND_LABELS } from "@/features/public/project-view";

type Item = { storageKey: string; alt: string; kind: string; isHero: boolean };

export function Gallery({ items, seed }: { items: Item[]; seed: string }) {
  const visual = items.filter((m) => m.kind !== "VIDEO");
  const ordered = [...visual.filter((m) => m.isHero), ...visual.filter((m) => !m.isHero)];
  const [index, setIndex] = useState(0);
  const count = Math.max(ordered.length, 1);
  const go = (n: number) => setIndex(((n % count) + count) % count);
  const current = ordered[index] ?? null;

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Project gallery"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(index + 1);
        else if (e.key === "ArrowLeft") go(index - 1);
        else if (e.key === "Home") go(0);
        else if (e.key === "End") go(count - 1);
        else return;
        e.preventDefault();
      }}
      className="space-y-2 outline-offset-4"
    >
      <div className="relative">
        <ProjectImage key={current?.storageKey ?? "plate"} media={current} seed={`${seed}-${index}`} priority={index === 0} className="aspect-[16/10]" width={1600} height={1000} />
        {ordered.length > 1 && (
          <>
            <button type="button" onClick={() => go(index - 1)} aria-label="Previous image" className="absolute left-2 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center bg-oxblood/85 text-ivory">
              <ChevronLeft aria-hidden />
            </button>
            <button type="button" onClick={() => go(index + 1)} aria-label="Next image" className="absolute right-2 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center bg-oxblood/85 text-ivory">
              <ChevronRight aria-hidden />
            </button>
          </>
        )}
      </div>
      <p role="status" aria-live="polite" className="flex flex-wrap justify-between gap-2 text-sm text-muted">
        <span>{current ? `${MEDIA_KIND_LABELS[current.kind] ?? current.kind} · ${current.alt}` : "No images supplied yet"}</span>
        {ordered.length > 1 && <span>{index + 1} / {ordered.length}</span>}
      </p>
      {ordered.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {ordered.map((m, i) => (
            <li key={`${m.storageKey}-${i}`} className="shrink-0">
              <button type="button" onClick={() => setIndex(i)} aria-label={`Show image ${i + 1}: ${m.alt}`} aria-current={i === index} className={cn("block min-h-11 w-24 border-2", i === index ? "border-burgundy" : "border-transparent")}>
                <ProjectImage media={m} seed={`${seed}-${i}`} className="aspect-[4/3]" showKind={false} width={240} height={180} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
