"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { MEDIA_KIND_LABELS } from "@/features/public/project-view";

type Media = { storageKey: string; alt: string; kind: string };

function hash(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rng(seed: string) {
  let s = hash(seed) || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Flat skyline plate drawn from the design tokens; stands in for photography that has not been supplied. */
export function Plate({ seed, className, showLabel = true }: { seed: string; className?: string; showLabel?: boolean }) {
  const r = rng(seed);
  const W = 800;
  const H = 500;
  const layers = [
    { fill: "var(--rose)", opacity: 0.18, base: 330, min: 60, max: 200 },
    { fill: "var(--champagne)", opacity: 0.22, base: 380, min: 90, max: 250 },
    { fill: "var(--oxblood)", opacity: 0.85, base: H, min: 120, max: 300 },
  ];
  const sunX = 140 + r() * 520;
  const shapes = layers.map((l, li) => {
    const rects: { x: number; w: number; h: number }[] = [];
    let x = -20 + r() * 30;
    while (x < W) {
      const w = 40 + r() * 70;
      rects.push({ x, w, h: l.min + r() * (l.max - l.min) });
      x += w + (li === 2 ? 4 : 2) + r() * 8;
    }
    return { ...l, rects };
  });
  return (
    <div className={cn("absolute inset-0 overflow-hidden", className)} style={{ background: "var(--burgundy)" }} aria-hidden>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" className="absolute inset-0 h-full w-full">
        <circle cx={sunX} cy={170} r={58} style={{ fill: "var(--champagne)", opacity: 0.28 }} />
        <line x1="0" x2={W} y1={H - 36} y2={H - 36} style={{ stroke: "var(--champagne)", opacity: 0.35 }} strokeWidth="1" />
        {shapes.map((l, i) => (
          <g key={i} style={{ fill: l.fill, opacity: l.opacity }}>
            {l.rects.map((b, j) => (
              <rect key={j} x={b.x} y={l.base - b.h + (i === 2 ? H - l.base : 0)} width={b.w} height={b.h + 200} />
            ))}
          </g>
        ))}
        {shapes[2]!.rects.slice(0, 18).map((b, j) =>
          Array.from({ length: 4 }, (_, k) => (
            <rect key={`${j}-${k}`} x={b.x + 8 + (k % 2) * (b.w / 2 - 6)} y={H - b.h + 18 + Math.floor(k / 2) * 26} width={Math.max(6, b.w / 2 - 14)} height={8} style={{ fill: "var(--champagne)", opacity: 0.22 + ((j + k) % 3) * 0.08 }} />
          )),
        )}
      </svg>
      {showLabel && (
        <span className="absolute left-2 bottom-2 text-[11px] leading-none tracking-wide text-ivory bg-oxblood/80 px-1.5 py-1 rounded-[2px]">Illustrative — development only</span>
      )}
    </div>
  );
}

export function mediaUrl(key: string) {
  return `/media/${key.split("/").map(encodeURIComponent).join("/")}`;
}

/** Renders served media when available, otherwise the generated plate. Only public/ keys are ever requested. */
export function ProjectImage({
  media,
  seed,
  className,
  priority = false,
  showKind = true,
  width = 1200,
  height = 800,
}: {
  media: Media | null;
  seed: string;
  className?: string;
  priority?: boolean;
  showKind?: boolean;
  width?: number;
  height?: number;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  const usable = media !== null && media.storageKey.startsWith("public/") && !failed;

  useEffect(() => {
    const img = ref.current;
    if (img?.complete) {
      if (img.naturalWidth === 0) setFailed(true);
      else setLoaded(true);
    }
  }, []);

  return (
    <div className={cn("relative overflow-hidden bg-burgundy", className)}>
      <Plate seed={seed} />
      {usable && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={ref}
          src={mediaUrl(media.storageKey)}
          alt={media.alt}
          width={width}
          height={height}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          onError={() => setFailed(true)}
          onLoad={() => setLoaded(true)}
          className="absolute inset-0 h-full w-full object-cover text-transparent"
        />
      )}
      {!usable && media && <span className="sr-only">{media.alt}</span>}
      {usable && loaded && showKind && media.kind !== "PHOTO" && (
        <span className="absolute left-2 bottom-2 text-[11px] leading-none tracking-wide text-ivory bg-oxblood/80 px-1.5 py-1 rounded-[2px]">
          {MEDIA_KIND_LABELS[media.kind] ?? media.kind}
        </span>
      )}
    </div>
  );
}
