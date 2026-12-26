"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SelectField, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/status";
import { CREATIVE_FORMATS, type CreativeFormat } from "@/features/marketing/constants";

export type MediaSource = { storageKey: string; kind: string; alt: string };
export type Exported = { blob: Blob; mime: "image/png" | "image/jpeg"; name: string; previewUrl: string };

const KIND_LABEL: Record<string, string> = { ILLUSTRATION: "Illustrative image", RENDER: "Artist's impression" };
const KIND_OPTIONS = [
  { value: "PHOTO", label: "Photograph of the real project" },
  { value: "RENDER", label: "Render (artist's impression)" },
  { value: "ILLUSTRATION", label: "Illustration or placeholder" },
];

/** Safe areas as fractions of the canvas: [top, bottom]. Story placements keep the platform UI zones clear. */
const SAFE: Record<CreativeFormat, [number, number]> = { "1080x1080": [0.08, 0.08], "1080x1350": [0.08, 0.08], "1080x1920": [0.14, 0.2] };

function token(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

export function Composer({ format, headline, subline, sources, onExport }: { format: CreativeFormat; headline: string; subline: string; sources: MediaSource[]; onExport: (e: Exported | null) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileUrl = useRef<string | null>(null);
  const { width, height } = CREATIVE_FORMATS[format];
  const [sourceKey, setSourceKey] = useState<string>(sources[0]?.storageKey ?? "");
  const [uploadUrl, setUploadUrl] = useState<string | null>(null);
  const [uploadKind, setUploadKind] = useState("");
  const [loaded, setLoaded] = useState<{ src: string; im: HTMLImageElement } | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [position, setPosition] = useState<"top" | "bottom">("bottom");
  const [title, setTitle] = useState(headline);
  const [sub, setSub] = useState(subline);
  const [guides, setGuides] = useState(true);
  const [mime, setMime] = useState<"image/png" | "image/jpeg">("image/jpeg");
  const [error, setError] = useState<string | null>(null);

  const kind = uploadUrl ? uploadKind : (sources.find((s) => s.storageKey === sourceKey)?.kind ?? "");
  const src = uploadUrl ?? (sourceKey ? `/api/uploads/${sourceKey}` : null);
  const label = KIND_LABEL[kind] ?? null;

  const img = src && loaded?.src === src ? loaded.im : null;
  const loadError = src && failedSrc === src ? "This image could not be loaded." : null;

  useEffect(() => {
    if (!src) return;
    const im = new Image();
    im.onload = () => setLoaded({ src, im });
    im.onerror = () => setFailedSrc(src);
    im.src = src;
  }, [src]);

  const draw = useCallback(
    (withGuides: boolean) => {
      const c = canvasRef.current;
      const ctx = c?.getContext("2d");
      if (!c || !ctx) return;
      const ink = token("--oxblood", "black");
      const paper = token("--ivory", "white");
      const accent = token("--champagne", "white");
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = ink;
      ctx.fillRect(0, 0, width, height);
      if (img) {
        const s = Math.max(width / img.naturalWidth, height / img.naturalHeight);
        const w = img.naturalWidth * s;
        const h = img.naturalHeight * s;
        ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
      }
      const [top, bottom] = SAFE[format];
      const mx = width * 0.08;
      const bodyFont = getComputedStyle(document.body).fontFamily;
      const displayFont = getComputedStyle(document.body).getPropertyValue("--font-display") || bodyFont;
      const hSize = Math.round(width * 0.062);
      const sSize = Math.round(width * 0.032);
      ctx.textBaseline = "top";
      ctx.font = `600 ${hSize}px ${displayFont}`;
      const hLines = wrap(ctx, title, width - mx * 2).slice(0, 4);
      ctx.font = `500 ${sSize}px ${bodyFont}`;
      const sLines = wrap(ctx, sub, width - mx * 2).slice(0, 3);
      const blockH = hLines.length * hSize * 1.12 + (sLines.length ? sSize * 0.6 + sLines.length * sSize * 1.3 : 0);
      const pad = width * 0.03;
      const yStart = position === "top" ? height * top : height * (1 - bottom) - blockH;
      if (hLines.length || sLines.length) {
        ctx.fillStyle = ink;
        ctx.globalAlpha = 0.78;
        ctx.fillRect(0, yStart - pad, width, blockH + pad * 2);
        ctx.globalAlpha = 1;
        ctx.fillStyle = accent;
        ctx.fillRect(mx, yStart - pad, width * 0.08, 4);
        let y = yStart;
        ctx.fillStyle = paper;
        ctx.font = `600 ${hSize}px ${displayFont}`;
        for (const l of hLines) {
          ctx.fillText(l, mx, y);
          y += hSize * 1.12;
        }
        y += sSize * 0.6;
        ctx.font = `500 ${sSize}px ${bodyFont}`;
        for (const l of sLines) {
          ctx.fillText(l, mx, y);
          y += sSize * 1.3;
        }
      }
      if (label) {
        const fs = Math.round(width * 0.024);
        ctx.font = `600 ${fs}px ${bodyFont}`;
        const tw = ctx.measureText(label).width;
        const lx = width - mx - tw - fs;
        const ly = position === "top" ? height * (1 - bottom) - fs * 2 : height * top;
        ctx.fillStyle = paper;
        ctx.fillRect(lx, ly, tw + fs, fs * 1.8);
        ctx.fillStyle = ink;
        ctx.fillText(label, lx + fs / 2, ly + fs * 0.4);
      }
      if (withGuides) {
        ctx.save();
        ctx.setLineDash([12, 10]);
        ctx.lineWidth = 3;
        ctx.strokeStyle = accent;
        ctx.strokeRect(mx, height * top, width - mx * 2, height * (1 - top - bottom));
        ctx.restore();
      }
    },
    [img, width, height, format, title, sub, position, label],
  );

  useEffect(() => {
    draw(guides);
    onExport(null);
  }, [draw, guides, onExport]);

  useEffect(
    () => () => {
      if (fileUrl.current) URL.revokeObjectURL(fileUrl.current);
    },
    [],
  );

  const canExport = !!img && (!uploadUrl || !!uploadKind);
  const ext = mime === "image/png" ? "png" : "jpg";

  function doExport() {
    setError(null);
    draw(false);
    const c = canvasRef.current;
    if (!c) return;
    c.toBlob(
      (blob) => {
        draw(guides);
        if (!blob) return setError("The browser could not export this image.");
        onExport({ blob, mime, name: `creative-${format}.${ext}`, previewUrl: URL.createObjectURL(blob) });
      },
      mime,
      0.92,
    );
  }

  function onFile(f: File | undefined) {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return setError("Choose a PNG, JPEG or WebP image.");
    if (f.size > 15 * 1024 * 1024) return setError("Choose an image under 15 MB.");
    setError(null);
    if (fileUrl.current) URL.revokeObjectURL(fileUrl.current);
    fileUrl.current = URL.createObjectURL(f);
    setUploadUrl(fileUrl.current);
    setUploadKind("");
  }

  const mediaOptions = useMemo(() => sources.map((s) => ({ value: s.storageKey, label: `${s.kind.toLowerCase()} · ${s.alt.slice(0, 50)}` })), [sources]);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div>
        <div className="mx-auto w-full max-w-md border border-border-strong bg-surface-2 p-2 lg:max-w-none">
          <canvas
            ref={canvasRef}
            width={width}
            height={height}
            role="img"
            aria-label={`Creative preview at ${width} by ${height} pixels`}
            className="mx-auto block h-auto max-h-[70vh] w-auto max-w-full"
          />
        </div>
        <p className="mt-2 text-xs text-muted">{width} × {height}px. Dashed frame marks the safe area and is not exported.</p>
      </div>
      <div className="space-y-4">
        {sources.length > 0 && (
          <SelectField
            label="Project image"
            value={uploadUrl ? "" : sourceKey}
            onChange={(e) => {
              setUploadUrl(null);
              setSourceKey(e.target.value);
            }}
          >
            {uploadUrl && <option value="">Uploaded file</option>}
            {mediaOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </SelectField>
        )}
        <div className="space-y-1.5">
          <label htmlFor="mk-own-image" className="text-sm font-medium">Or use your own brand asset</label>
          <input id="mk-own-image" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => onFile(e.target.files?.[0])} className="block min-h-11 w-full text-sm" />
        </div>
        {uploadUrl && (
          <SelectField label="What does this image show?" value={uploadKind} onChange={(e) => setUploadKind(e.target.value)} hint="Needed so the correct disclosure is printed on the image.">
            <option value="">Select…</option>
            {KIND_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </SelectField>
        )}
        {sources.length === 0 && !uploadUrl && <Notice tone="warning">This project has no usable imagery. Upload a brand asset.</Notice>}
        {label && <Notice tone="info">The label “{label}” is printed on the image and cannot be removed.</Notice>}
        <TextArea label="Headline on image" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} className="[&_textarea]:min-h-16" />
        <TextArea label="Supporting line" value={sub} maxLength={160} onChange={(e) => setSub(e.target.value)} className="[&_textarea]:min-h-16" />
        <SelectField label="Text position" value={position} onChange={(e) => setPosition(e.target.value as "top" | "bottom")}>
          <option value="bottom">Bottom</option>
          <option value="top">Top</option>
        </SelectField>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} className="size-4" /> Show safe-area guide
        </label>
        <SelectField label="Export format" value={mime} onChange={(e) => setMime(e.target.value as "image/png" | "image/jpeg")}>
          <option value="image/jpeg">JPG (smaller)</option>
          <option value="image/png">PNG (lossless)</option>
        </SelectField>
        {loadError && <Notice tone="danger">{loadError}</Notice>}
        {error && <Notice tone="danger">{error}</Notice>}
        <Button type="button" onClick={doExport} disabled={!canExport}>Export image</Button>
        {!canExport && <p className="text-xs text-muted">{uploadUrl && !uploadKind ? "Say what the uploaded image shows to enable export." : "Pick an image to enable export."}</p>}
      </div>
    </div>
  );
}
