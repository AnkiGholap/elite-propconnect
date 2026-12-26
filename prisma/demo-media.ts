import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DemoProject } from "./demo-data";

// Illustrated architectural plates (SVG). Illustrative only; never presented as photography.

const W = 1600;
const H = 1000;

function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  };
}

function tower(x: number, w: number, h: number, color: string, windowLit: string, r: () => number) {
  const top = H - 180 - h;
  let out = `<rect x="${x}" y="${top}" width="${w}" height="${h + 180}" fill="${color}"/>`;
  const cols = Math.max(2, Math.floor(w / 26));
  const rows = Math.floor(h / 30);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const lit = r() > 0.55;
      out += `<rect x="${x + 10 + j * ((w - 20) / cols)}" y="${top + 14 + i * 30}" width="${(w - 20) / cols - 8}" height="16" fill="${lit ? windowLit : "rgba(255,255,255,.12)"}"/>`;
    }
  }
  return out;
}

function frame(p: DemoProject, body: string, caption: string, defs = "") {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${caption}">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.palette.sky[0]}"/><stop offset="1" stop-color="${p.palette.sky[1]}"/></linearGradient>${defs}</defs>
${body}
<text x="32" y="${H - 28}" font-family="Georgia,serif" font-size="26" fill="rgba(255,255,255,.85)" letter-spacing="1">${p.name}</text>
<text x="${W - 32}" y="${H - 28}" font-family="Arial,sans-serif" font-size="18" text-anchor="end" fill="rgba(255,255,255,.7)">Illustrative — development only</text>
</svg>`;
}

function skyline(p: DemoProject, seed: string, emphasis: "hero" | "facade") {
  const r = rng(p.name + seed);
  let s = `<rect width="${W}" height="${H}" fill="url(#sky)"/>`;
  s += `<circle cx="${1200 + r() * 200}" cy="${220 + r() * 60}" r="90" fill="${p.palette.accent}" opacity=".35"/>`;
  for (let i = 0; i < 14; i++) {
    const w = 60 + r() * 60;
    s += tower(i * 120 + r() * 40, w, 140 + r() * 260, "rgba(40,30,40,.28)", "rgba(255,230,170,.5)", r);
  }
  const n = emphasis === "hero" ? p.towers : Math.min(p.towers, 2);
  for (let i = 0; i < n; i++) {
    const w = emphasis === "hero" ? 190 : 320;
    const h = emphasis === "hero" ? 380 + r() * 180 : 520 + r() * 60;
    const x = emphasis === "hero" ? 330 + i * 300 : 330 + i * 480;
    s += tower(x, w, h, p.palette.tower, "#ffe3a8", r);
    s += `<rect x="${x - 6}" y="${H - 186 - h}" width="${w + 12}" height="8" fill="${p.palette.accent}"/>`;
  }
  s += `<rect y="${H - 180}" width="${W}" height="180" fill="#1b1416"/>`;
  s += `<rect y="${H - 180}" width="${W}" height="6" fill="${p.palette.accent}"/>`;
  for (let i = 0; i < 18; i++) s += `<ellipse cx="${60 + i * 90 + r() * 30}" cy="${H - 196}" rx="${22 + r() * 14}" ry="${34 + r() * 14}" fill="#2f5a3a" opacity=".85"/>`;
  return s;
}

function pool(p: DemoProject) {
  const r = rng(p.name + "pool");
  let s = `<rect width="${W}" height="${H}" fill="url(#sky)"/>`;
  for (let i = 0; i < 9; i++) s += tower(i * 190 + r() * 20, 120 + r() * 50, 220 + r() * 260, p.palette.tower, "#ffe3a8", r);
  s += `<rect y="560" width="${W}" height="440" fill="#d9cdbb"/>`;
  s += `<rect x="260" y="640" width="1080" height="240" rx="14" fill="#5fb3c4"/>`;
  s += `<rect x="260" y="640" width="1080" height="240" rx="14" fill="none" stroke="${p.palette.accent}" stroke-width="10"/>`;
  for (let i = 0; i < 10; i++) s += `<path d="M ${300 + i * 100} ${690 + (i % 3) * 40} q 30 -14 60 0" stroke="#fff" stroke-width="4" fill="none" opacity=".6"/>`;
  for (let i = 0; i < 6; i++) s += `<rect x="${290 + i * 180}" y="920" width="90" height="20" fill="${p.palette.accent}" opacity=".7"/>`;
  for (let i = 0; i < 8; i++) s += `<ellipse cx="${90 + i * 220}" cy="610" rx="40" ry="60" fill="#2f5a3a"/>`;
  return s;
}

function interior(p: DemoProject) {
  let s = `<rect width="${W}" height="${H}" fill="#e8ddcc"/>`;
  s += `<rect x="120" y="90" width="1360" height="560" fill="url(#sky)"/>`;
  s += `<rect x="120" y="90" width="1360" height="560" fill="none" stroke="#3a2c2c" stroke-width="14"/>`;
  for (const x of [460, 800, 1140]) s += `<rect x="${x}" y="90" width="10" height="560" fill="#3a2c2c"/>`;
  s += `<rect y="650" width="${W}" height="350" fill="#b8a48a"/>`;
  s += `<rect x="330" y="640" width="560" height="190" rx="18" fill="${p.palette.tower}"/>`;
  s += `<rect x="330" y="580" width="560" height="90" rx="18" fill="${p.palette.tower}" opacity=".85"/>`;
  s += `<rect x="1010" y="700" width="330" height="22" fill="#6e553c"/><rect x="1040" y="722" width="14" height="110" fill="#6e553c"/><rect x="1296" y="722" width="14" height="110" fill="#6e553c"/>`;
  s += `<ellipse cx="1400" cy="560" rx="60" ry="90" fill="#2f5a3a"/><rect x="1392" y="620" width="16" height="70" fill="#4a3426"/>`;
  s += `<rect x="190" y="720" width="240" height="14" fill="${p.palette.accent}"/>`;
  return s;
}

function floorPlan(p: DemoProject) {
  let s = `<rect width="${W}" height="${H}" fill="#f7f2ea"/>`;
  s += `<g fill="none" stroke="#3a2c2c" stroke-width="8">`;
  s += `<rect x="250" y="130" width="1100" height="700"/>`;
  s += `<line x1="700" y1="130" x2="700" y2="480"/><line x1="250" y1="480" x2="1000" y2="480"/><line x1="1000" y1="330" x2="1000" y2="830"/><line x1="1000" y1="330" x2="1350" y2="330"/><line x1="700" y1="480" x2="700" y2="830"/>`;
  s += `</g>`;
  const labels: [string, number, number][] = [["LIVING", 440, 330], ["DINING", 830, 330], ["MASTER BEDROOM", 420, 680], ["BEDROOM 2", 830, 680], ["KITCHEN", 1160, 590], ["BALCONY", 1160, 240]];
  for (const [t, x, y] of labels) s += `<text x="${x}" y="${y}" font-family="Arial,sans-serif" font-size="26" fill="#5c4f50" text-anchor="middle" letter-spacing="3">${t}</text>`;
  s += `<rect x="250" y="130" width="1100" height="10" fill="${p.palette.accent}"/>`;
  return s;
}

export type DemoMedia = { suffix: string; kind: "ILLUSTRATION" | "FLOOR_PLAN"; alt: (name: string) => string };

export const DEMO_MEDIA: DemoMedia[] = [
  { suffix: "hero", kind: "ILLUSTRATION", alt: (n) => `Illustration of the ${n} towers at dusk` },
  { suffix: "facade", kind: "ILLUSTRATION", alt: (n) => `Illustration of the ${n} facade` },
  { suffix: "pool", kind: "ILLUSTRATION", alt: (n) => `Illustration of the ${n} podium pool and garden` },
  { suffix: "living", kind: "ILLUSTRATION", alt: (n) => `Illustration of a living room at ${n}` },
  { suffix: "plan", kind: "FLOOR_PLAN", alt: (n) => `Illustrative floor plan of a typical home at ${n}` },
];

export function writeDemoMedia(slug: string, p: DemoProject, root: string) {
  const dir = path.resolve(root, "public", "demo");
  mkdirSync(dir, { recursive: true });
  const files: Record<string, string> = {
    hero: frame(p, skyline(p, "hero", "hero"), `${p.name} towers`),
    facade: frame(p, skyline(p, "facade", "facade"), `${p.name} facade`),
    pool: frame(p, pool(p), `${p.name} pool`),
    living: frame(p, interior(p), `${p.name} living room`),
    plan: frame(p, floorPlan(p), `${p.name} floor plan`),
  };
  for (const [suffix, svg] of Object.entries(files)) writeFileSync(path.join(dir, `${slug}-${suffix}.svg`), svg, "utf8");
}
