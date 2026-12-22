import { ORB_MAP, type OrbKind } from "./orbs";
import { shadeColor, withAlpha } from "./bobRenderUtils";
import type { ZoneTierColors } from "./themes";

/**
 * Pre-rendered orb art. A field has 100-250 orbs; building two radial
 * gradients for each one every frame was the most expensive part of the
 * scene. Gradients scale with the orb, so one sprite per look is enough.
 */

/** Half the sprite's side, in orb radii: the halo reaches this far out. */
export const GLOW_REACH = 2;
const BODY_PX = 160;
const cache = new Map<string, HTMLCanvasElement>();

function sprite(key: string, size: number, paint: (g: CanvasRenderingContext2D, s: number) => void) {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  paint(c.getContext("2d")!, size);
  cache.set(key, c);
  return c;
}

/** Round halo of `color`, opaque in the middle. Draw with globalAlpha. */
export function glowSprite(color: string): HTMLCanvasElement {
  return sprite(`glow:${color}`, 128, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, s * 0.12, s / 2, s / 2, s / 2);
    grad.addColorStop(0, withAlpha(color, 1));
    grad.addColorStop(0.45, withAlpha(color, 0.42));
    grad.addColorStop(1, withAlpha(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  });
}

/** Ordinary orb body: shaded sphere, highlight, reticle and value pip. */
export function orbBodySprite(tier: ZoneTierColors, value: number, flash: boolean, crosshair: boolean) {
  const key = `body:${tier.fill}:${tier.glow}:${tier.core}:${value}:${flash}:${crosshair}`;
  return sprite(key, BODY_PX, (g, s) => {
    const c = s / 2;
    const r = c - 1;
    const body = g.createRadialGradient(c - r * 0.32, c - r * 0.32, r * 0.12, c, c, r);
    if (flash) {
      body.addColorStop(0, "#fffbeb");
      body.addColorStop(0.5, "#fde68a");
      body.addColorStop(1, tier.fill);
    } else {
      body.addColorStop(0, tier.core);
      body.addColorStop(0.4, tier.glow);
      body.addColorStop(1, tier.fill);
    }
    g.fillStyle = body;
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.fill();

    g.fillStyle = `rgba(255,255,255,${flash ? 0.8 : 0.48})`;
    g.beginPath();
    g.ellipse(c - r * 0.2, c - r * 0.26, r * 0.24, r * 0.15, -0.5, 0, Math.PI * 2);
    g.fill();

    g.strokeStyle = `rgba(255,255,255,${flash ? 0.55 : 0.24})`;
    g.lineWidth = r * 0.045;
    g.beginPath();
    g.arc(c, c, r * 0.58, 0, Math.PI * 2);
    if (crosshair) {
      const t = r * 0.22;
      g.moveTo(c - t, c);
      g.lineTo(c + t, c);
      g.moveTo(c, c - t);
      g.lineTo(c, c + t);
    }
    g.stroke();

    // Value pip: bigger for orbs worth more.
    g.fillStyle = "rgba(255,255,255,0.94)";
    g.beginPath();
    g.arc(c, c + r * 0.06, r * (0.08 + value * 0.03), 0, Math.PI * 2);
    g.fill();
  });
}

function star(g: CanvasRenderingContext2D, x: number, y: number, outer: number, inner: number, n: number) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = (i * Math.PI) / n - Math.PI / 2;
    const r = i % 2 ? inner : outer;
    g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  g.closePath();
}

/** The mark on a special orb, centred on (c, c) in a disc of radius r. */
function paintIcon(g: CanvasRenderingContext2D, kind: OrbKind, c: number, r: number) {
  g.fillStyle = "#ffffff";
  g.strokeStyle = "#ffffff";
  g.lineCap = "round";
  g.lineJoin = "round";
  g.lineWidth = r * 0.14;
  switch (kind) {
    case "bomb": {
      g.beginPath();
      g.arc(c - r * 0.06, c + r * 0.12, r * 0.36, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(c + r * 0.17, c - r * 0.18);
      g.quadraticCurveTo(c + r * 0.28, c - r * 0.44, c + r * 0.46, c - r * 0.34);
      g.stroke();
      break;
    }
    case "bolt": {
      const p = [0.12, -0.56, -0.34, 0.1, -0.02, 0.1, -0.14, 0.56, 0.34, -0.12, 0.04, -0.12];
      g.beginPath();
      for (let i = 0; i < p.length; i += 2) g.lineTo(c + r * p[i], c + r * p[i + 1]);
      g.closePath();
      g.fill();
      break;
    }
    case "charge": {
      for (const dy of [-0.2, 0.18]) {
        g.beginPath();
        g.moveTo(c - r * 0.34, c + r * (dy + 0.16));
        g.lineTo(c, c + r * (dy - 0.18));
        g.lineTo(c + r * 0.34, c + r * (dy + 0.16));
        g.stroke();
      }
      break;
    }
    case "jackpot": {
      const p = [-0.28, -0.36, 0.28, -0.36, 0.5, -0.06, 0, 0.5, -0.5, -0.06];
      g.beginPath();
      for (let i = 0; i < p.length; i += 2) g.lineTo(c + r * p[i], c + r * p[i + 1]);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(133,77,14,0.75)";
      g.lineWidth = r * 0.06;
      g.beginPath();
      g.moveTo(c - r * 0.5, c - r * 0.06);
      g.lineTo(c + r * 0.5, c - r * 0.06);
      g.moveTo(c - r * 0.18, c - r * 0.06);
      g.lineTo(c, c + r * 0.46);
      g.lineTo(c + r * 0.18, c - r * 0.06);
      g.stroke();
      break;
    }
    case "mend": {
      g.fillRect(c - r * 0.13, c - r * 0.44, r * 0.26, r * 0.88);
      g.fillRect(c - r * 0.44, c - r * 0.13, r * 0.88, r * 0.26);
      break;
    }
    case "star": {
      star(g, c, c, r * 0.54, r * 0.24, 5);
      g.fill();
      break;
    }
  }
}

/** Special orb: dark core, bright ring and a white mark, so it never reads as an ordinary orb. */
export function specialOrbSprite(kind: OrbKind): HTMLCanvasElement {
  return sprite(`special:${kind}`, BODY_PX, (g, s) => {
    const def = ORB_MAP.get(kind)!;
    const c = s / 2;
    const r = c - 2;
    const body = g.createRadialGradient(c - r * 0.3, c - r * 0.35, r * 0.1, c, c, r);
    body.addColorStop(0, def.color);
    body.addColorStop(0.55, def.deep);
    body.addColorStop(1, shadeColor(def.deep, -0.45));
    g.fillStyle = body;
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = def.color;
    g.lineWidth = r * 0.14;
    g.beginPath();
    g.arc(c, c, r - g.lineWidth / 2, 0, Math.PI * 2);
    g.stroke();
    paintIcon(g, kind, c, r);
  });
}
