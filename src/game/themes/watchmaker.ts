import type { SiteDef, Vec2 } from "../../types";
import { withAlpha } from "../bobRenderUtils";
import { drawStaticLayer, vignette } from "./artUtils";
import type { BackdropCamera, RenderTheme } from "./types";

/**
 * "Watchmaker's Bench" theme (ported from the experiment/visual-watchmaker
 * draft): warm wood backdrop with parallax gear silhouettes, a lamp pool and a
 * vignette, a brass pivot bracket with a ruby bearing, and watch-jewel circles
 * in brass bezels. Pure canvas drawing, no gameplay state.
 */

const BACKDROPS: Record<string, { top: string; bottom: string; grain: string; gear: string }> = {
  workshop: { top: "#3b2a1b", bottom: "#140d08", grain: "#e9c25a", gear: "#dcaa36" },
  "bumper-cage": { top: "#3a1914", bottom: "#130605", grain: "#f2b28f", gear: "#e08a5a" },
  "bumper-arena": { top: "#1d322d", bottom: "#08130f", grain: "#9fd6b8", gear: "#b8cf8f" },
  "bumper-colosseum": { top: "#3f2d16", bottom: "#170f06", grain: "#f2d98f", gear: "#e9c25a" },
  layers: { top: "#1a2b29", bottom: "#081110", grain: "#b9e0d4", gear: "#cdb46e" },
  "black-hole": { top: "#141019", bottom: "#030204", grain: "#b8a6d9", gear: "#9d86c9" },
  "moon-base": { top: "#2b2f3b", bottom: "#0b0d13", grain: "#c9d0e6", gear: "#a9b4cf" },
  "conveyor-yard": { top: "#42300f", bottom: "#161005", grain: "#f5d27a", gear: "#e5ad3a" },
  "magnet-storm": { top: "#3a1a30", bottom: "#130710", grain: "#e8a9cf", gear: "#cf7ba8" },
  "powder-works": { top: "#421b12", bottom: "#160705", grain: "#f5a987", gear: "#e5743a" },
};

const baseSlot = { key: "", canvas: null as HTMLCanvasElement | null };
const vignetteSlot = { key: "", canvas: null as HTMLCanvasElement | null };

let grainCache: { key: string; canvas: HTMLCanvasElement } | null = null;

function grainLayer(width: number, height: number, color: string): HTMLCanvasElement {
  const key = `${width}x${height}:${color}`;
  if (grainCache?.key === key) return grainCache.canvas;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(width));
  c.height = Math.max(1, Math.ceil(height));
  const g = c.getContext("2d")!;
  // Deterministic pseudo-random so the grain doesn't shimmer between rebuilds.
  let seed = 1337;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.strokeStyle = color;
  for (let y = 0; y < height; y += 5 + rnd() * 6) {
    g.globalAlpha = 0.018 + rnd() * 0.03;
    g.lineWidth = 0.6 + rnd() * 1.6;
    g.beginPath();
    const amp = 2 + rnd() * 6;
    const freq = 0.002 + rnd() * 0.004;
    const phase = rnd() * Math.PI * 2;
    for (let x = 0; x <= width; x += 16) {
      const yy = y + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 3.1 + phase) * amp * 0.3;
      if (x === 0) g.moveTo(x, yy);
      else g.lineTo(x, yy);
    }
    g.stroke();
  }
  grainCache = { key, canvas: c };
  return c;
}

/** Gear outline path: `teeth` trapezoid teeth around a ring. */
export function gearPath(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, teeth: number, rot: number) {
  const inner = r * 0.84;
  const step = (Math.PI * 2) / teeth;
  ctx.beginPath();
  for (let i = 0; i < teeth; i++) {
    const a = rot + i * step;
    const pts: [number, number][] = [
      [a, inner],
      [a + step * 0.12, r],
      [a + step * 0.42, r],
      [a + step * 0.54, inner],
    ];
    for (const [ang, rad] of pts) {
      const px = x + Math.cos(ang) * rad;
      const py = y + Math.sin(ang) * rad;
      if (i === 0 && ang === a) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
}

const GEARS = [
  // fx, fy (fraction of screen), r (fraction of min side), teeth, spin dir, depth
  { fx: 0.12, fy: 0.22, r: 0.24, teeth: 22, dir: 1, depth: 0.08 },
  { fx: 0.31, fy: 0.05, r: 0.11, teeth: 12, dir: -1, depth: 0.08 },
  { fx: 0.88, fy: 0.78, r: 0.3, teeth: 28, dir: -1, depth: 0.05 },
  { fx: 0.7, fy: 0.98, r: 0.13, teeth: 14, dir: 1, depth: 0.05 },
  { fx: 0.95, fy: 0.12, r: 0.16, teeth: 16, dir: 1, depth: 0.12 },
  { fx: 0.04, fy: 0.9, r: 0.14, teeth: 15, dir: -1, depth: 0.12 },
];

/** Screen-space backdrop: wood gradient + grain, parallax gears, vignette. */
function drawWatchmakerBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  site: SiteDef,
  cam?: BackdropCamera
) {
  const pal = BACKDROPS[site.background] ?? BACKDROPS.workshop;
  // Static base (wood gradient, grain, lamp pool) flattened into one layer.
  drawStaticLayer(ctx, baseSlot, `base:${site.background}`, width, height, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, pal.top);
    grad.addColorStop(1, pal.bottom);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);

    g.drawImage(grainLayer(w, h, pal.grain), 0, 0, w, h);

    // Warm work-lamp pool above the mount.
    const lamp = g.createRadialGradient(w * 0.5, h * 0.38, 0, w * 0.5, h * 0.38, Math.max(w, h) * 0.6);
    lamp.addColorStop(0, "rgba(255, 214, 140, 0.10)");
    lamp.addColorStop(1, "rgba(255, 214, 140, 0)");
    g.fillStyle = lamp;
    g.fillRect(0, 0, w, h);
  });

  const minSide = Math.min(width, height);
  const t = (cam?.now ?? 0) / 1000;
  ctx.save();
  ctx.lineJoin = "round";
  for (const g of GEARS) {
    // Far gears drift a little with the camera pan, near ones a bit more.
    const px = (cam ? cam.panX * cam.scale : 0) * g.depth;
    const py = (cam ? cam.panY * cam.scale : 0) * g.depth;
    const x = g.fx * width + px;
    const y = g.fy * height + py;
    const r = g.r * minSide * 1.6;
    const rot = t * 0.05 * g.dir * (12 / g.teeth);
    gearPath(ctx, x, y, r, g.teeth, rot);
    ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
    ctx.fill();
    ctx.strokeStyle = pal.gear;
    ctx.globalAlpha = 0.07;
    ctx.lineWidth = Math.max(1, r * 0.012);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.55, 0, Math.PI * 2);
    ctx.moveTo(x + r * 0.16, y);
    ctx.arc(x, y, r * 0.16, 0, Math.PI * 2);
    ctx.stroke();
    // Spokes
    for (let i = 0; i < 5; i++) {
      const a = rot + (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.16, y + Math.sin(a) * r * 0.16);
      ctx.lineTo(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  drawStaticLayer(ctx, vignetteSlot, "vignette", width, height, (g, w, h) => vignette(g, w, h, 0.6));
}

function brassGradient(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, "#f6dc8c");
  g.addColorStop(0.35, "#c9952e");
  g.addColorStop(0.65, "#8a5e1c");
  g.addColorStop(1, "#d8b05a");
  return g;
}

/**
 * Brass bracket + gear hub at the rope pivot (world units). Stays inside the
 * mount clearance hitZones.ts keeps free of circles.
 */
function drawBrassBracket(ctx: CanvasRenderingContext2D, anchor: Vec2, now: number) {
  const { x, y } = anchor;
  ctx.save();
  // Soft drop shadow
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.roundRect(x - 78, y - 46, 160, 26, 8);
  ctx.fill();
  // Mounting plate
  ctx.fillStyle = brassGradient(ctx, x - 80, y - 52, x + 80, y - 26);
  ctx.beginPath();
  ctx.roundRect(x - 80, y - 52, 160, 26, 8);
  ctx.fill();
  ctx.strokeStyle = "rgba(60, 36, 8, 0.9)";
  ctx.lineWidth = 2;
  ctx.stroke();
  // Bolts with slots
  for (const bx of [x - 62, x + 62]) {
    ctx.fillStyle = "#6b4614";
    ctx.beginPath();
    ctx.arc(bx, y - 39, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e9c25a";
    ctx.beginPath();
    ctx.arc(bx - 1, y - 40, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#5a3a10";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(bx - 4, y - 40);
    ctx.lineTo(bx + 3, y - 40);
    ctx.stroke();
  }
  // Stem
  ctx.fillStyle = brassGradient(ctx, x - 8, 0, x + 8, 0);
  ctx.fillRect(x - 7, y - 28, 14, 22);
  // Hub gear (slowly ticking)
  const tick = Math.floor(now / 1000) * ((Math.PI * 2) / 12);
  gearPath(ctx, x, y, 22, 12, tick);
  ctx.fillStyle = brassGradient(ctx, x - 22, y - 22, x + 22, y + 22);
  ctx.fill();
  ctx.strokeStyle = "rgba(60, 36, 8, 0.9)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Ruby jewel bearing
  const jewel = ctx.createRadialGradient(x - 2, y - 2, 1, x, y, 8);
  jewel.addColorStop(0, "#ffd1d6");
  jewel.addColorStop(0.4, "#e0314b");
  jewel.addColorStop(1, "#5c0a17");
  ctx.fillStyle = jewel;
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export const watchmakerTheme: RenderTheme = {
  id: "watchmaker",
  drawBackdrop: drawWatchmakerBackdrop,
  drawPivot: drawBrassBracket,
  zone: {
    // Watch-jewel tiers (emerald → ruby), each set in a brass bezel.
    tiers: [
      { fill: "#0f7a55", glow: "#3fd69a", core: "#d9fff0" },
      { fill: "#1c4fa8", glow: "#5f9bff", core: "#e3edff" },
      { fill: "#6a2c9e", glow: "#b77bff", core: "#f3e8ff" },
      { fill: "#b8730f", glow: "#ffc25a", core: "#fff4d6" },
      { fill: "#a3122c", glow: "#ff5a76", core: "#ffe1e6" },
    ],
    glow: "bloom",
    rim(ctx, { x, y, r, flash }) {
      const bezel = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
      bezel.addColorStop(0, flash ? "#fff7d6" : "#f6dc8c");
      bezel.addColorStop(0.5, "#a8741f");
      bezel.addColorStop(1, flash ? "#fff1b8" : "#e2bb63");
      ctx.lineWidth = Math.max(2, r * 0.16);
      ctx.strokeStyle = bezel;
    },
    crosshair: false,
    decorate(ctx, { x, y, r, flash }) {
      // Faint table-cut facets radiating from the culet.
      ctx.strokeStyle = withAlpha("#ffffff", flash ? 0.35 : 0.12);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        ctx.moveTo(x + Math.cos(a) * r * 0.2, y + Math.sin(a) * r * 0.2);
        ctx.lineTo(x + Math.cos(a) * r * 0.58, y + Math.sin(a) * r * 0.58);
      }
      ctx.stroke();
    },
  },
  additiveParticles: true,
  floatFont: { weight: "600", family: '"Fraunces Variable", Georgia, serif' },
};
