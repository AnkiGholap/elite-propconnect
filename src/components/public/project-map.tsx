"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { LngLatBounds, Map as MapLibreMap, Marker, NavigationControl, Popup } from "maplibre-gl";
import { formatPaise } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MapPin } from "@/features/public/project-view";

const STYLE_URL = process.env.NEXT_PUBLIC_MAP_STYLE_URL;
const LOAD_TIMEOUT_MS = 12_000;

type ClusterSource = {
  setData: (d: unknown) => void;
  getClusterExpansionZoom: (id: number) => Promise<number>;
};

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function MapFallback({ reason }: { reason: string }) {
  return (
    <div role="status" className="flex h-full min-h-64 flex-col items-center justify-center gap-2 border border-dashed border-border-strong bg-surface-2 p-8 text-center">
      <p className="font-display text-2xl">Map unavailable — list view is fully functional</p>
      <p className="max-w-sm text-sm text-muted">{reason}</p>
    </div>
  );
}

export default function ProjectMap({
  pins,
  highlightSlug,
  selectedSlug,
  onSelect,
  onSearchArea,
  fitToPins,
  className,
}: {
  pins: MapPin[];
  highlightSlug: string | null;
  selectedSlug: string | null;
  onSelect: (slug: string | null) => void;
  onSearchArea: (bbox: [number, number, number, number]) => void;
  fitToPins: boolean;
  className?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const popupRef = useRef<Popup | null>(null);
  const pinsRef = useRef(pins);
  const onSelectRef = useRef(onSelect);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">(STYLE_URL ? "loading" : "failed");
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    pinsRef.current = pins;
    onSelectRef.current = onSelect;
  });

  useEffect(() => {
    if (!STYLE_URL || !container.current) return;
    let map: MapLibreMap;
    try {
      map = new MapLibreMap({ container: container.current, style: STYLE_URL, center: [78.96, 22.6], zoom: 3.6, attributionControl: { compact: true } });
    } catch {
      queueMicrotask(() => setStatus("failed"));
      return;
    }
    mapRef.current = map;
    let loaded = false;
    const clusterMarkers = new globalThis.Map<number, Marker>();
    const fail = () => {
      if (!loaded) setStatus("failed");
    };
    const timer = window.setTimeout(fail, LOAD_TIMEOUT_MS);
    map.on("error", fail);
    map.addControl(new NavigationControl({ showCompass: false }), "top-right");

    const burgundy = css("--burgundy");
    const champagne = css("--champagne");
    const ivory = css("--ivory");

    const syncClusters = () => {
      if (!map.getSource("pins") || !map.isSourceLoaded("pins")) return;
      const seen = new Set<number>();
      for (const f of map.querySourceFeatures("pins", { filter: ["has", "point_count"] })) {
        const id = f.properties?.cluster_id as number;
        if (id === undefined || seen.has(id)) continue;
        seen.add(id);
        if (clusterMarkers.has(id)) continue;
        const count = f.properties?.point_count as number;
        const size = Math.min(52, 34 + Math.log2(count) * 5);
        const el = document.createElement("button");
        el.type = "button";
        el.textContent = String(count);
        el.setAttribute("aria-label", `${count} projects in this area. Zoom in`);
        Object.assign(el.style, {
          width: `${size}px`, height: `${size}px`, borderRadius: "50%", background: burgundy, color: ivory,
          border: `2px solid ${champagne}`, fontWeight: "600", fontSize: "13px", cursor: "pointer",
        });
        const [lng, lat] = (f.geometry as unknown as { coordinates: [number, number] }).coordinates;
        el.addEventListener("click", () => {
          const src = map.getSource("pins") as unknown as ClusterSource;
          void src.getClusterExpansionZoom(id).then((zoom) => map.easeTo({ center: [lng, lat], zoom: zoom + 0.3 }));
        });
        clusterMarkers.set(id, new Marker({ element: el }).setLngLat([lng, lat]).addTo(map));
      }
      for (const [id, marker] of clusterMarkers) {
        if (!seen.has(id)) {
          marker.remove();
          clusterMarkers.delete(id);
        }
      }
    };

    map.on("load", () => {
      loaded = true;
      window.clearTimeout(timer);
      map.addSource("pins", { type: "geojson", data: { type: "FeatureCollection", features: [] }, cluster: true, clusterRadius: 48, clusterMaxZoom: 13 });
      map.addLayer({
        id: "pin",
        type: "circle",
        source: "pins",
        filter: ["!", ["has", "point_count"]],
        paint: { "circle-radius": 9, "circle-color": burgundy, "circle-stroke-width": 2, "circle-stroke-color": champagne },
      });
      map.addLayer({
        id: "pin-active",
        type: "circle",
        source: "pins",
        filter: ["==", ["get", "slug"], ""],
        paint: { "circle-radius": 14, "circle-color": champagne, "circle-stroke-width": 3, "circle-stroke-color": burgundy },
      });
      map.on("click", "pin", (e) => {
        const slug = e.features?.[0]?.properties?.slug as string | undefined;
        if (slug) onSelectRef.current(slug);
      });
      map.on("mouseenter", "pin", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "pin", () => (map.getCanvas().style.cursor = ""));
      map.on("sourcedata", (e) => {
        if (e.sourceId === "pins" && e.isSourceLoaded) syncClusters();
      });
      map.on("moveend", (e) => {
        syncClusters();
        if ((e as { originalEvent?: unknown }).originalEvent) setMoved(true);
      });
      setStatus("ready");
    });

    return () => {
      window.clearTimeout(timer);
      clusterMarkers.forEach((m) => m.remove());
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (status !== "ready" || !map) return;
    const src = map.getSource("pins") as unknown as ClusterSource | undefined;
    src?.setData({
      type: "FeatureCollection",
      features: pins.map((p) => ({ type: "Feature", properties: { slug: p.slug }, geometry: { type: "Point", coordinates: [p.lng, p.lat] } })),
    });
    if (fitToPins && pins.length > 0) {
      const b = new LngLatBounds([pins[0]!.lng, pins[0]!.lat], [pins[0]!.lng, pins[0]!.lat]);
      pins.forEach((p) => b.extend([p.lng, p.lat]));
      map.fitBounds(b, { padding: 64, maxZoom: 13, duration: 0 });
    }
    setMoved(false);
  }, [pins, status, fitToPins]);

  useEffect(() => {
    const map = mapRef.current;
    if (status !== "ready" || !map?.getLayer("pin-active")) return;
    map.setFilter("pin-active", ["==", ["get", "slug"], highlightSlug ?? selectedSlug ?? ""]);
  }, [highlightSlug, selectedSlug, status]);

  useEffect(() => {
    const map = mapRef.current;
    popupRef.current?.remove();
    popupRef.current = null;
    if (status !== "ready" || !map || !selectedSlug) return;
    const pin = pinsRef.current.find((p) => p.slug === selectedSlug);
    if (!pin) return;
    const box = document.createElement("div");
    box.style.minWidth = "180px";
    const name = document.createElement("strong");
    name.textContent = pin.name;
    const meta = document.createElement("div");
    meta.textContent = `${pin.locality} · ${pin.priceMinPaise !== null ? `From ${formatPaise(pin.priceMinPaise)}` : "Price on request"}`;
    meta.style.fontSize = "13px";
    const a = document.createElement("a");
    a.href = `/projects/${encodeURIComponent(pin.slug)}`;
    a.textContent = "View project";
    Object.assign(a.style, { display: "inline-block", marginTop: "6px", textDecoration: "underline", color: "inherit", minHeight: "24px" });
    box.append(name, meta, a);
    const popup = new Popup({ offset: 14, closeButton: true }).setLngLat([pin.lng, pin.lat]).setDOMContent(box).addTo(map);
    popup.on("close", () => onSelectRef.current(null));
    popupRef.current = popup;
    if (!map.getBounds().contains([pin.lng, pin.lat])) map.easeTo({ center: [pin.lng, pin.lat], duration: 400 });
  }, [selectedSlug, status]);

  if (status === "failed") {
    return <MapFallback reason={STYLE_URL ? "The map style could not be loaded. Results are still listed alongside." : "No map style is configured for this environment, so pins cannot be drawn."} />;
  }

  return (
    <div className={cn("relative h-full min-h-64", className)}>
      <div ref={container} className="absolute inset-0" role="region" aria-label="Map of matching projects. The list shows the same projects." />
      {status === "loading" && <p role="status" className="absolute inset-0 flex items-center justify-center bg-surface-2 text-sm text-muted">Loading map…</p>}
      {status === "ready" && pins.length === 0 && (
        <p role="status" className="absolute left-1/2 top-4 -translate-x-1/2 border border-border-strong bg-surface px-3 py-2 text-sm">
          No mapped projects match these filters.
        </p>
      )}
      {status === "ready" && moved && (
        <button
          type="button"
          onClick={() => {
            const b = mapRef.current?.getBounds();
            if (b) onSearchArea([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
          }}
          className="absolute bottom-6 left-1/2 -translate-x-1/2 min-h-11 border border-burgundy bg-burgundy px-5 text-sm font-medium text-white hover:bg-oxblood"
        >
          Search this area
        </button>
      )}
    </div>
  );
}
