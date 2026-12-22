import type { AttachmentDef, BobShapeKind, BobSkinDef, PendulumDef, SiteDef, Vec2 } from "../types";
import { TOKEN_MAP } from "../data/tokens";
import { type WallField } from "./engine";
import type { PendulumHandle } from "./pendulum";
import { getEffectiveBobRadius, getOrderedBobBodies } from "./pendulum";
import type { HitZoneField, HitZoneHandle } from "./hitZones";
import { ORB_MAP } from "./orbs";
import { GLOW_REACH, glowSprite, orbBodySprite, specialOrbSprite } from "./orbSprites";
import { cachedLayer } from "./themes/artUtils";
import type { TokenField } from "./tokens";
import { getTokenLifeFraction } from "./tokens";
import type { EffectsState } from "./effects";
import {
  BEAM_MS,
  FLOAT_TEXT_FONT_SIZE,
  HIT_FLASH_EXPAND,
  HIT_FLASH_LINE_WIDTH,
  getShakeOffset,
} from "./effects";
import { drawBobSkinArt } from "./bobSkinArt";
import { clipBobShape, fillBobShape, strokeBobShape } from "./bobShapePath";
import { shadeColor, withAlpha } from "./bobRenderUtils";
import type { BeltTunnelPath } from "./beltTunnel";
import { sampleTunnel, sampleTunnelTangent } from "./beltTunnel";
import { WORLD_SCALE } from "./worldConstants";
import { getRenderTheme, type BackdropCamera } from "./themes";

export interface RenderContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  now: number;
}

export interface EchoBobRender {
  x: number;
  y: number;
  radius: number;
}

/** Fills the visible canvas in screen space (call before world camera transform). */
export function drawScreenBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  site: SiteDef,
  cam?: BackdropCamera
) {
  getRenderTheme().drawBackdrop(ctx, width, height, site, cam);
}

export function drawSiteAnchor(rc: RenderContext, anchor: Vec2) {
  getRenderTheme().drawPivot(rc.ctx, anchor, rc.now);
}

/**
 * Draws the boundary walls of a walled site as bars along the inner field
 * edges. Walls redden and crack as they take hits; broken walls leave a gap.
 * Wall-less sites pass an empty field and nothing is drawn.
 */
export function drawWalls(rc: RenderContext, field: WallField) {
  if (field.walls.length === 0) return;
  const t = 20;
  // Draw at the actual cage rectangle so larger arenas render their walls in
  // the right place, not at the playfield edges.
  const { minX, minY, maxX, maxY } = field.bounds;
  const cageW = maxX - minX;
  const cageH = maxY - minY;

  for (const wall of field.walls) {
    if (wall.broken) continue;
    const wear = 1 - wall.hp / wall.maxHp;
    const fill = mixHex("#475569", "#b91c1c", wear);
    const edge = mixHex("#94a3b8", "#fca5a5", wear);

    let x = 0;
    let y = 0;
    let bw = 0;
    let bh = 0;
    if (wall.side === "top") {
      x = minX;
      y = minY;
      bw = cageW;
      bh = t;
    } else if (wall.side === "bottom") {
      x = minX;
      y = maxY - t;
      bw = cageW;
      bh = t;
    } else if (wall.side === "left") {
      x = minX;
      y = minY;
      bw = t;
      bh = cageH;
    } else {
      x = maxX - t;
      y = minY;
      bw = t;
      bh = cageH;
    }

    rc.ctx.save();
    rc.ctx.globalAlpha = 0.82;
    rc.ctx.fillStyle = fill;
    rc.ctx.fillRect(x, y, bw, bh);
    rc.ctx.globalAlpha = 1;
    rc.ctx.strokeStyle = withAlpha(edge, 0.7);
    rc.ctx.lineWidth = 3;
    rc.ctx.strokeRect(x + 1.5, y + 1.5, bw - 3, bh - 3);

    // Cracks build up as the wall takes hits, hinting it's about to shatter.
    // Capped to a clean visual count regardless of how high the wall's max HP
    // scaled with the rig's weight.
    const cracks = Math.round(wear * 6);
    if (cracks > 0) {
      const horizontal = wall.side === "top" || wall.side === "bottom";
      const span = horizontal ? cageW : cageH;
      rc.ctx.strokeStyle = withAlpha("#fee2e2", 0.75);
      rc.ctx.lineWidth = 3;
      for (let i = 0; i < cracks; i++) {
        const f = (i + 1) / (cracks + 1);
        rc.ctx.beginPath();
        if (horizontal) {
          const cx = minX + span * f;
          rc.ctx.moveTo(cx, y);
          rc.ctx.lineTo(cx + (i % 2 === 0 ? 11 : -11), y + bh);
        } else {
          const cy = minY + span * f;
          rc.ctx.moveTo(x, cy);
          rc.ctx.lineTo(x + bw, cy + (i % 2 === 0 ? 11 : -11));
        }
        rc.ctx.stroke();
      }
    }
    rc.ctx.restore();
  }
}

/**
 * Draws the Layers map's concentric ring walls. Each obstacle body is a short
 * rectangular segment; we render them as filled, slightly glowing slabs so the
 * rings read as solid arcs with gaps. No-op on sites without ring obstacles.
 */
export function drawObstacles(rc: RenderContext, field: WallField) {
  if (field.obstacles.length === 0) return;
  const ctx = rc.ctx;
  ctx.save();
  for (const wall of field.obstacles) {
    if (wall.broken) continue;
    const body = wall.body;
    const verts = body.vertices;
    if (!verts || verts.length === 0) continue;
    const wear = 1 - wall.hp / wall.maxHp;
    ctx.beginPath();
    ctx.moveTo(verts[0].x, verts[0].y);
    for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
    ctx.closePath();
    ctx.fillStyle = withAlpha(mixHex("#7dd3fc", "#ef4444", wear), 0.22 + wear * 0.18);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = withAlpha(mixHex("#bae6fd", "#fecaca", wear), 0.55 + wear * 0.25);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws the Black Hole map's singularity at (`x`, `y`): a dark core ringed by a
 * faint accretion glow and a slowly rotating event-horizon arc, so the player
 * can read where the pull originates and where the "launch again" core sits.
 */
export function drawBlackHole(
  rc: RenderContext,
  x: number,
  y: number,
  coreRadius: number,
  influenceRadius: number,
  now: number
) {
  const ctx = rc.ctx;
  ctx.save();

  // Outer influence falloff — a soft purple haze fading to nothing at the edge
  // of the pull radius.
  const haze = ctx.createRadialGradient(x, y, coreRadius, x, y, influenceRadius);
  haze.addColorStop(0, "rgba(129,140,248,0.20)");
  haze.addColorStop(1, "rgba(129,140,248,0)");
  ctx.fillStyle = haze;
  ctx.beginPath();
  ctx.arc(x, y, influenceRadius, 0, Math.PI * 2);
  ctx.fill();

  // Accretion glow ring just outside the core.
  const glow = ctx.createRadialGradient(x, y, coreRadius * 0.6, x, y, coreRadius * 1.6);
  glow.addColorStop(0, "rgba(167,139,250,0.0)");
  glow.addColorStop(0.7, "rgba(192,132,252,0.55)");
  glow.addColorStop(1, "rgba(56,12,80,0.0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, coreRadius * 1.6, 0, Math.PI * 2);
  ctx.fill();

  // Rotating event-horizon arc.
  const spin = (now / 900) % (Math.PI * 2);
  ctx.lineWidth = Math.max(2, coreRadius * 0.12);
  ctx.strokeStyle = "rgba(233,213,255,0.75)";
  ctx.beginPath();
  ctx.arc(x, y, coreRadius, spin, spin + Math.PI * 1.35);
  ctx.stroke();

  // Black core.
  ctx.fillStyle = "#04010a";
  ctx.beginPath();
  ctx.arc(x, y, coreRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function zonePhase(x: number, y: number) {
  return (x * 0.017 + y * 0.023) % (Math.PI * 2);
}

export function drawHitZones(rc: RenderContext, field: HitZoneField) {
  const ctx = rc.ctx;
  const style = getRenderTheme().zone;
  const tiers = style.tiers;
  const bloom = style.glow === "bloom";
  const specials: HitZoneHandle[] = [];
  for (const h of field.zones) {
    const z = h.zone;
    if (z.orb) {
      specials.push(h);
      continue;
    }
    const { x, y } = z.position;
    const r = z.radius;
    const tier = tiers[Math.max(0, Math.min(tiers.length - 1, z.basePoints - 1))];
    const phase = zonePhase(x, y);
    const pulse = 0.5 + 0.5 * Math.sin(rc.now / 520 + phase);
    const flash = h.hitFlashUntil > rc.now;
    const bonusRings = z.multiplier >= 1.35 ? 2 : z.multiplier >= 1.2 ? 1 : 0;
    const args = { x, y, r, tier, flash, pulse, phase, now: rc.now };

    ctx.save();

    // "bloom" = additive glow that flares on hit instead of just tinting.
    const glowR = r * (bloom ? (flash ? GLOW_REACH : 1.5) : 1.4) + pulse * r * 0.12;
    ctx.globalAlpha = bloom ? (flash ? 0.65 : 0.2 + pulse * 0.1) : flash ? 0.6 : 0.3 + pulse * 0.12;
    if (bloom) ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(glowSprite(tier.glow), x - glowR, y - glowR, glowR * 2, glowR * 2);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;

    // Midas gild: a solid gold band per stack, so gilded orbs read at a glance.
    for (let g = 0; g < (z.gild ?? 0); g++) {
      ctx.beginPath();
      ctx.arc(x, y, r + 6 + g * 7, 0, Math.PI * 2);
      ctx.strokeStyle = withAlpha("#facc15", 0.85 - g * 0.15);
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    if (bonusRings > 0) {
      ctx.strokeStyle = withAlpha(tier.glow, flash ? 0.7 : 0.34 + pulse * 0.12);
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < bonusRings; i++) {
        const ringR = r + 5 + i * 5 + pulse * 1.5;
        ctx.moveTo(x + ringR, y);
        ctx.arc(x, y, ringR, 0, Math.PI * 2);
      }
      ctx.stroke();
    }

    ctx.drawImage(orbBodySprite(tier, z.basePoints, flash, style.crosshair), x - r, y - r, r * 2, r * 2);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    style.rim(ctx, args);
    ctx.stroke();
    style.decorate?.(ctx, args);

    // Zones that can drop loot: dashed arc on the rim (not a separate floating orb).
    if (z.modifierChance >= 0.24 && !flash) {
      ctx.setLineDash([5, 7]);
      ctx.beginPath();
      ctx.arc(x, y, r + 5, phase, phase + Math.PI * 0.85);
      ctx.strokeStyle = withAlpha("#fef08a", 0.5 + pulse * 0.1);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  // Special orbs go on top, same look in every theme so players learn them once.
  for (const h of specials) {
    const z = h.zone;
    const kind = z.orb!;
    const def = ORB_MAP.get(kind)!;
    const { x, y } = z.position;
    const phase = zonePhase(x, y);
    const pulse = 0.5 + 0.5 * Math.sin(rc.now / 260 + phase);
    const r = z.radius * (1 + pulse * 0.05);
    ctx.save();
    ctx.globalAlpha = 0.45 + pulse * 0.3;
    const glowR = r * GLOW_REACH;
    ctx.drawImage(glowSprite(def.color), x - glowR, y - glowR, glowR * 2, glowR * 2);
    ctx.globalAlpha = 1;
    ctx.drawImage(specialOrbSprite(kind), x - r, y - r, r * 2, r * 2);
    for (let g = 0; g < (z.gild ?? 0); g++) {
      ctx.beginPath();
      ctx.arc(x, y, r + 6 + g * 7, 0, Math.PI * 2);
      ctx.strokeStyle = withAlpha("#facc15", 0.85 - g * 0.15);
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    const spin = rc.now / 900 + phase;
    ctx.strokeStyle = withAlpha(def.color, 0.85);
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a0 = spin + (i * Math.PI * 2) / 3;
      ctx.moveTo(x + Math.cos(a0) * (r + 9), y + Math.sin(a0) * (r + 9));
      ctx.arc(x, y, r + 9, a0, a0 + 1.1);
    }
    ctx.stroke();
    ctx.restore();
  }
}

/** Ribbon behind the bob; hotter and longer-lasting as the combo climbs. */
export function drawMotionTrail(
  rc: RenderContext,
  trail: readonly { x: number; y: number; t: number }[],
  radius: number,
  trailMs: number,
  color: string,
  strength: number
) {
  if (trail.length < 2 || strength <= 0) return;
  const ctx = rc.ctx;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1];
    const b = trail[i];
    const k = 1 - Math.max(0, Math.min(1, (rc.now - b.t) / Math.max(1, trailMs)));
    if (k <= 0) continue;
    ctx.strokeStyle = withAlpha(color, 0.3 * strength * k * k);
    ctx.lineWidth = Math.max(2, radius * 1.5 * k);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * PERFECT window: the slice of arc at the bottom of the swing where a Pulse
 * counts double. Dim while no charge is ready, bright as the bob crosses it.
 */
export function drawPerfectWindow(
  rc: RenderContext,
  pivot: Vec2,
  reach: number,
  halfAngle: number,
  ready: boolean,
  inside: boolean
) {
  const ctx = rc.ctx;
  const color = inside ? "#fef08a" : "#fb923c";
  const alpha = !ready ? 0.12 : inside ? 0.95 : 0.4;
  const down = Math.PI / 2;
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = withAlpha(color, alpha);
  ctx.lineWidth = inside && ready ? 14 : 8;
  ctx.beginPath();
  ctx.arc(pivot.x, pivot.y, reach, down - halfAngle, down + halfAngle);
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (const s of [-1, 1]) {
    const a = down + halfAngle * s;
    ctx.moveTo(pivot.x + Math.cos(a) * (reach - 22), pivot.y + Math.sin(a) * (reach - 22));
    ctx.lineTo(pivot.x + Math.cos(a) * (reach + 22), pivot.y + Math.sin(a) * (reach + 22));
  }
  ctx.stroke();
  ctx.restore();
}

const feverSlot = { key: "", canvas: null as HTMLCanvasElement | null };

/** Screen-space Fever frame: warm vignette breathing around the edges. */
export function drawFeverFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  now: number,
  /** 1 at the start, 0 when Fever ends. */
  left: number
) {
  // Painted small and stretched: it is a smooth gradient, and this keeps a
  // full-screen radial gradient out of every frame.
  const layer = cachedLayer(feverSlot, "fever", 160, 100, (g, w, h) => {
    g.scale(1, h / w);
    const grad = g.createRadialGradient(w / 2, w / 2, w * 0.36, w / 2, w / 2, w * 0.72);
    grad.addColorStop(0, "rgba(251,113,24,0)");
    grad.addColorStop(0.6, "rgba(249,115,22,0.35)");
    grad.addColorStop(1, "rgba(244,63,94,0.75)");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, w);
  });
  const fade = Math.min(1, left * 6);
  ctx.save();
  ctx.globalAlpha = (0.55 + 0.2 * Math.sin(now / 130)) * fade;
  ctx.drawImage(layer, 0, 0, width, height);
  ctx.restore();
}

export function drawTokens(rc: RenderContext, field: TokenField) {
  for (const h of field.tokens) {
    if (h.token.consumed) continue;
    const def = TOKEN_MAP.get(h.token.kind);
    if (!def) continue;
    const life = getTokenLifeFraction(h.token, rc.now);
    const urgency = life < 0.25 ? 1 : 0;
    const pulse = 0.5 + 0.5 * Math.sin(rc.now / (urgency ? 90 : 220));
    const fade = Math.min(1, life * 4);
    const baseR = h.token.radius;
    const x = h.body.position.x;
    const y = h.body.position.y;
    const spin = rc.now / (def.isGolden ? 520 : 680) + h.token.driftPhase;
    const bob = Math.sin(rc.now / 280 + h.token.driftPhase) * 2.5;
    const scale = 1 + pulse * (def.isGolden ? 0.1 : 0.07);

    rc.ctx.save();
    rc.ctx.globalAlpha = fade;
    rc.ctx.translate(x, y + bob);
    rc.ctx.rotate(spin);
    rc.ctx.scale(scale, scale);

    // Drop shadow — loot floats above the playfield, unlike anchored score orbs.
    rc.ctx.fillStyle = "rgba(0,0,0,0.35)";
    rc.ctx.beginPath();
    tracePickupShape(rc.ctx, 0, baseR * 0.18, baseR * 0.72, def.isGolden ?? false);
    rc.ctx.fill();

    const glowR = baseR * 2 + pulse * 6;
    rc.ctx.globalAlpha = fade * 0.75;
    rc.ctx.drawImage(glowSprite(def.color), -glowR, -glowR, glowR * 2, glowR * 2);
    rc.ctx.globalAlpha = fade;

    rc.ctx.setLineDash([4, 4]);
    rc.ctx.beginPath();
    tracePickupShape(rc.ctx, 0, 0, baseR + 4 + pulse * 3, def.isGolden ?? false);
    rc.ctx.strokeStyle = withAlpha(def.color, 0.55);
    rc.ctx.lineWidth = 1.5;
    rc.ctx.stroke();
    rc.ctx.setLineDash([]);

    const grad = rc.ctx.createLinearGradient(-baseR, -baseR, baseR, baseR);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.45, def.color);
    grad.addColorStop(1, shadeColor(def.color, -0.35));
    rc.ctx.fillStyle = grad;
    rc.ctx.beginPath();
    tracePickupShape(rc.ctx, 0, 0, baseR, def.isGolden ?? false);
    rc.ctx.fill();
    rc.ctx.lineWidth = def.isGolden ? 2.5 : 2;
    rc.ctx.strokeStyle = "rgba(15,23,42,0.75)";
    rc.ctx.stroke();

    rc.ctx.rotate(-spin);
    rc.ctx.fillStyle = "rgba(15,23,42,0.88)";
    rc.ctx.font = `800 ${Math.round(baseR * 0.78)}px "Inter Variable", Inter, sans-serif`;
    rc.ctx.textAlign = "center";
    rc.ctx.textBaseline = "middle";
    rc.ctx.fillText(tokenGlyph(def.kind), 0, 0.5);

    rc.ctx.restore();
  }
}

/** Comet Bob: the scoring tail, oldest point faint and thin, newest bright. */
export function drawCometTrail(
  rc: RenderContext,
  trail: readonly { x: number; y: number; t: number }[],
  radius: number,
  trailMs: number
) {
  if (trail.length < 2) return;
  rc.ctx.save();
  rc.ctx.globalCompositeOperation = "lighter";
  rc.ctx.lineCap = "round";
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1];
    const b = trail[i];
    const age = Math.max(0, Math.min(1, (rc.now - b.t) / Math.max(1, trailMs)));
    const k = 1 - age;
    rc.ctx.strokeStyle = withAlpha(i % 2 ? "#fb923c" : "#fde047", 0.2 * k * k);
    rc.ctx.lineWidth = Math.max(2, radius * 2 * k);
    rc.ctx.beginPath();
    rc.ctx.moveTo(a.x, a.y);
    rc.ctx.lineTo(b.x, b.y);
    rc.ctx.stroke();
  }
  rc.ctx.restore();
}

export function drawEchoBobs(
  rc: RenderContext,
  _pivot: Vec2,
  echoes: EchoBobRender[],
  skin: BobSkinDef,
  shape: BobShapeKind = "circle"
) {
  void _pivot;
  for (const e of echoes) {
    if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;
    rc.ctx.save();
    rc.ctx.globalAlpha = 0.5;
    drawBobBody(rc.ctx, e.x, e.y, e.radius, skin, shape);
    rc.ctx.restore();
  }
}

export function drawPendulum(
  rc: RenderContext,
  handle: PendulumHandle,
  _pendulum: PendulumDef,
  attachment: AttachmentDef,
  skin: BobSkinDef,
  stretchRatio: number = 1,
  shape: BobShapeKind = "circle",
  durability: number = 1,
  density: number = 1
) {
  const stretch = Math.max(0.85, Math.min(1.75, stretchRatio));
  const ordered = getOrderedBobBodies(handle);
  const pivot = handle.pivot.position;
  const defaultRadius = getEffectiveBobRadius(handle);
  const snapped = handle.snapped;
  const isBeltConveyor = attachment.behavior?.kind === "belt";

  // The rope frays, thins, and reddens as durability drains. Near zero it
  // shimmers a danger pulse; once snapped the broken line dangles slack.
  const dur = Math.max(0, Math.min(1, durability));
  const wear = 1 - dur;
  const baseColor = attachmentColor(attachment, stretch);
  const ropeColor = mixHex(baseColor, "#7f1d1d", Math.pow(wear, 1.4) * 0.85);
  const ropeWidth = attachmentLineWidth(attachment, stretch) * (0.55 + 0.45 * dur);
  const dangerShimmer =
    !snapped && dur < 0.12
      ? 0.55 + 0.45 * Math.sin(rc.now / 70)
      : 1;

  rc.ctx.save();

  // Mechanic Belt (conveyor tunnel): no rope exists visually. The bob receives
  // an initial kick along a random winding tunnel path and rides it via conveyor
  // behavior. Only the tunnel (drawn earlier in the frame) + bobs are shown.
  if (!isBeltConveyor) {
    rc.ctx.globalAlpha = snapped ? 0.4 : dangerShimmer;
    rc.ctx.strokeStyle = ropeColor;
    rc.ctx.lineWidth = ropeWidth;
    rc.ctx.lineCap = "round";
    rc.ctx.lineJoin = "round";

    rc.ctx.beginPath();
    rc.ctx.moveTo(pivot.x, pivot.y);
    let drewSegment = false;
    for (const node of handle.ropeSegments ?? []) {
      if (!Number.isFinite(node.position.x) || !Number.isFinite(node.position.y)) continue;
      rc.ctx.lineTo(node.position.x, node.position.y);
      drewSegment = true;
    }
    // While snapped the bob chain has torn free of the rope — only the dangling
    // line from the pivot is still drawn, never a line out to the flying bobs.
    if (!snapped) {
      if (handle.chainBobs.length > 0) {
        // Rope nodes already span the chain — only the short link to the tip remains.
        const tip = handle.bobs[handle.bobs.length - 1];
        if (tip && Number.isFinite(tip.position.x) && Number.isFinite(tip.position.y)) {
          rc.ctx.lineTo(tip.position.x, tip.position.y);
          drewSegment = true;
        }
      } else {
        for (const bob of ordered) {
          if (!Number.isFinite(bob.position.x) || !Number.isFinite(bob.position.y)) continue;
          rc.ctx.lineTo(bob.position.x, bob.position.y);
          drewSegment = true;
        }
      }
    }
    if (drewSegment) rc.ctx.stroke();
    rc.ctx.globalAlpha = 1;

    // Loose frayed strands branch off the rope as it nears failure.
    if (!snapped && dur < 0.35) {
      drawRopeFray(rc, handle, ropeColor, ropeWidth, dur);
    }

    // Chain bobs sit on the rope polyline — draw a small crimp so they read as attached.
    if (!snapped && handle.chainBobs.length > 0) {
      rc.ctx.save();
      rc.ctx.strokeStyle = ropeColor;
      rc.ctx.lineWidth = Math.max(2, attachmentLineWidth(attachment, stretch) * 0.85);
      rc.ctx.lineCap = "round";
      for (const bob of handle.chainBobs) {
        if (!Number.isFinite(bob.position.x) || !Number.isFinite(bob.position.y)) continue;
        const r = bob.circleRadius ?? defaultRadius;
        const inset = r * 0.42;
        const ax = bob.position.x - Math.cos(bob.angle) * inset;
        const ay = bob.position.y - Math.sin(bob.angle) * inset;
        rc.ctx.beginPath();
        rc.ctx.moveTo(ax, ay);
        rc.ctx.lineTo(bob.position.x, bob.position.y);
        rc.ctx.stroke();
      }
      rc.ctx.restore();
    }

    for (const node of handle.ropeSegments ?? []) {
      if (!Number.isFinite(node.position.x) || !Number.isFinite(node.position.y)) continue;
      const r = node.circleRadius ?? 3.5;
      rc.ctx.fillStyle = ropeColor;
      rc.ctx.globalAlpha = snapped ? 0.3 : 0.65;
      rc.ctx.beginPath();
      rc.ctx.arc(node.position.x, node.position.y, r, 0, Math.PI * 2);
      rc.ctx.fill();
      rc.ctx.globalAlpha = 1;
    }

    // Rope pivot indicator dot.
    rc.ctx.fillStyle = "#94a3b8";
    rc.ctx.beginPath();
    rc.ctx.arc(pivot.x, pivot.y, 13, 0, Math.PI * 2);
    rc.ctx.fill();
    rc.ctx.fillStyle = "#1e293b";
    rc.ctx.beginPath();
    rc.ctx.arc(pivot.x, pivot.y, 6, 0, Math.PI * 2);
    rc.ctx.fill();
  }

  // Bobs are always drawn (they ride the tunnel for Mechanic Belt).
  for (const bob of ordered) {
    const bx = bob.position.x;
    const by = bob.position.y;
    if (!Number.isFinite(bx) || !Number.isFinite(by)) continue;

    const r = bob.circleRadius ?? defaultRadius;
    // On the line the bob turns with it (its top faces the pivot); freed, it
    // tumbles with its own spin. Art is drawn around the origin and turned.
    const angle =
      snapped || isBeltConveyor
        ? bob.angle
        : Math.atan2(by - pivot.y, bx - pivot.x) - Math.PI / 2;
    rc.ctx.save();
    rc.ctx.translate(bx, by);
    rc.ctx.rotate(Number.isFinite(angle) ? angle : 0);
    drawBobBody(rc.ctx, 0, 0, r, skin, shape, density);
    rc.ctx.restore();
  }
  rc.ctx.restore();
}

export function drawBobSkin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  skin: BobSkinDef,
  shape: BobShapeKind = "circle"
) {
  drawBobBody(ctx, x, y, r, skin, shape);
}

function drawBobBody(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  skin: BobSkinDef,
  shape: BobShapeKind = "circle",
  density: number = 1
) {
  if (skin.rarity === "epic" || skin.rarity === "legendary") {
    ctx.save();
    ctx.shadowColor = withAlpha(skin.highlight, 0.55);
    ctx.shadowBlur = r * 0.45;
    ctx.fillStyle = withAlpha(skin.highlight, 0.18);
    fillBobShape(ctx, x, y, r * 0.92, shape);
    ctx.restore();
  }

  const grad = ctx.createRadialGradient(
    x - r * 0.35,
    y - r * 0.38,
    r * 0.08,
    x + r * 0.12,
    y + r * 0.18,
    r * 1.05
  );
  grad.addColorStop(0, skin.highlight);
  grad.addColorStop(0.45, skin.color);
  grad.addColorStop(1, shadeColor(skin.color, -0.22));
  ctx.fillStyle = grad;
  fillBobShape(ctx, x, y, r, shape);

  ctx.save();
  clipBobShape(ctx, x, y, r, shape);
  drawBobSkinArt(ctx, x, y, r, skin);
  ctx.restore();

  ctx.save();
  clipBobShape(ctx, x, y, r, shape);
  const shade = ctx.createLinearGradient(x, y - r, x, y + r);
  shade.addColorStop(0, "rgba(255,255,255,0.12)");
  shade.addColorStop(0.55, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(0,0,0,0.35)");
  ctx.fillStyle = shade;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();

  // Weight cue: a dense bob (heavy for its size) carries a dark, packed core;
  // a sparse bob (light for its size) reads hollow and washed out. This is what
  // lets a small-but-heavy Chaos Bob look different from a small-but-light one.
  if (Math.abs(density - 1) > 0.04) {
    ctx.save();
    clipBobShape(ctx, x, y, r, shape);
    const cue = ctx.createRadialGradient(x, y, 0, x, y, r);
    if (density > 1) {
      const t = Math.min(1, (density - 1) / 2);
      cue.addColorStop(0, `rgba(0,0,0,${(0.18 + 0.42 * t).toFixed(3)})`);
      cue.addColorStop(0.6, `rgba(0,0,0,${(0.04 + 0.16 * t).toFixed(3)})`);
      cue.addColorStop(1, "rgba(0,0,0,0)");
    } else {
      const t = Math.min(1, (1 - density) / 0.6);
      cue.addColorStop(0, `rgba(255,255,255,${(0.14 * t).toFixed(3)})`);
      cue.addColorStop(1, "rgba(255,255,255,0)");
    }
    ctx.fillStyle = cue;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }

  drawBobSpecular(ctx, x, y, r, skin, shape);

  // Heavy bobs get a chunkier, darker rim so the silhouette reads as solid.
  const heavyRim = Math.min(1, Math.max(0, density - 1) / 2);
  ctx.lineWidth = Math.max(1.2, r * 0.07) * (1 + heavyRim * 0.8);
  ctx.strokeStyle = withAlpha(
    heavyRim > 0 ? shadeColor(skin.stroke, -0.35 * heavyRim) : skin.stroke,
    0.85 + 0.1 * heavyRim
  );
  strokeBobShape(ctx, x, y, r, shape);

  ctx.lineWidth = Math.max(0.6, r * 0.035);
  ctx.strokeStyle = withAlpha(skin.highlight, 0.35);
  strokeBobShape(ctx, x, y, r * 0.88, shape);
}

function drawBobSpecular(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  skin: BobSkinDef,
  shape: BobShapeKind
) {
  ctx.save();
  clipBobShape(ctx, x, y, r, shape);
  const spec = ctx.createRadialGradient(
    x - r * 0.38,
    y - r * 0.42,
    0,
    x - r * 0.38,
    y - r * 0.42,
    r * 0.55
  );
  spec.addColorStop(0, withAlpha("#ffffff", skin.rarity === "legendary" ? 0.75 : 0.5));
  spec.addColorStop(0.35, withAlpha(skin.highlight, 0.25));
  spec.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = spec;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

export function drawEffects(rc: RenderContext, eff: EffectsState) {
  const theme = getRenderTheme();
  rc.ctx.save();
  if (theme.additiveParticles) rc.ctx.globalCompositeOperation = "lighter";
  for (const p of eff.particles) {
    const a = 1 - p.life / p.maxLife;
    rc.ctx.fillStyle = withAlpha(p.color, a);
    rc.ctx.beginPath();
    rc.ctx.arc(p.x, p.y, Math.max(0, p.size), 0, Math.PI * 2);
    rc.ctx.fill();
  }
  rc.ctx.restore();
  for (const r of eff.rings) {
    const t = Math.max(0, Math.min(1, (rc.now - r.start) / Math.max(1, r.until - r.start)));
    rc.ctx.strokeStyle = withAlpha(r.color, (1 - t) * 0.75);
    rc.ctx.lineWidth = HIT_FLASH_LINE_WIDTH * (2 - t);
    rc.ctx.beginPath();
    rc.ctx.arc(r.x, r.y, Math.max(1, r.radius * t), 0, Math.PI * 2);
    rc.ctx.stroke();
  }
  for (const b of eff.beams) {
    const a = Math.max(0, (b.until - rc.now) / BEAM_MS);
    rc.ctx.strokeStyle = withAlpha(b.color, a * 0.9);
    rc.ctx.lineWidth = HIT_FLASH_LINE_WIDTH * 1.5;
    rc.ctx.beginPath();
    rc.ctx.moveTo(b.x1, b.y1);
    rc.ctx.lineTo(b.x2, b.y2);
    rc.ctx.stroke();
  }
  for (const h of eff.hitFlashes) {
    // Clamp: a hit stamped with performance.now() (collisions, hit-stop) can
    // sit ahead of the frame clock, which would shrink the ring below zero and
    // throw IndexSizeError from arc(), dropping the whole frame.
    const remaining = Math.max(0, Math.min(1, (h.until - rc.now) / 220));
    rc.ctx.strokeStyle = withAlpha(h.color, remaining * 0.6);
    rc.ctx.lineWidth = HIT_FLASH_LINE_WIDTH;
    rc.ctx.beginPath();
    rc.ctx.arc(h.x, h.y, h.radius + (1 - remaining) * HIT_FLASH_EXPAND, 0, Math.PI * 2);
    rc.ctx.stroke();
  }
  // Numbers last, outlined, so they stay readable over orbs and flashes. They
  // pop in slightly large and hold full opacity for the first half.
  rc.ctx.textAlign = "center";
  rc.ctx.lineJoin = "round";
  for (const f of eff.floats) {
    const t = f.life / f.maxLife;
    const a = Math.min(1, (1 - t) * 2);
    const pop = 1 + Math.max(0, 1 - f.life / 110) * 0.35;
    const size = Math.round(FLOAT_TEXT_FONT_SIZE * f.scale * pop);
    rc.ctx.font = `${theme.floatFont.weight} ${size}px ${theme.floatFont.family}`;
    rc.ctx.lineWidth = size * 0.16;
    rc.ctx.strokeStyle = `rgba(4,7,14,${(a * 0.65).toFixed(3)})`;
    rc.ctx.strokeText(f.value, f.x, f.y);
    rc.ctx.fillStyle = withAlpha(f.color, a);
    rc.ctx.fillText(f.value, f.x, f.y);
  }
}

export function applyShake(rc: RenderContext, eff: EffectsState) {
  const o = getShakeOffset(eff, rc.now);
  if (o.x !== 0 || o.y !== 0) rc.ctx.translate(o.x, o.y);
}

const ROPE_COLORS: Record<string, string> = {
  "micro-twine": "#d4a574",
  "short-hemp": "#b8860b",
  "compact-rope": "#a16207",
  "hemp-rope": "#ca8a04",
  "steel-rope": "#64748b",
  "braided-rope": "#92400e",
  "tow-rope": "#78716c",
  "titan-cable": "#475569",
  "magnetic-tether": "#22d3ee",
  "mechanic-belt": "#fbbf24",
  "flux-cord": "#e879f9",
  "pendulum-line": "#34d399",
  "bulwark-weave": "#94a3b8",
  "silk-thread": "#f5f5f4",
  "spring-coil": "#cbd5e1",
  "anchor-chain": "#57534e",
  "plasma-tether": "#a855f7",
  "carbon-rod": "#1f2937",
};

const ROPE_LINE_WIDTH: Record<string, number> = {
  "micro-twine": 2,
  "short-hemp": 2.25,
  "compact-rope": 2.5,
  "hemp-rope": 3,
  "steel-rope": 2.5,
  "braided-rope": 3.25,
  "tow-rope": 3.5,
  "titan-cable": 3,
  "magnetic-tether": 1.5,
};

/** Line widths were tuned before the world grew 3×; on screen they drew under 1 px. */
const LINE_SCALE = 1.9;

function parseHex(color: string): [number, number, number] | null {
  if (!color.startsWith("#") || color.length < 7) return null;
  return [
    parseInt(color.slice(1, 3), 16),
    parseInt(color.slice(3, 5), 16),
    parseInt(color.slice(5, 7), 16),
  ];
}

/** Linear blend between two hex colors; falls back to `a` if either isn't hex. */
function mixHex(a: string, b: string, t: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return a;
  const k = Math.max(0, Math.min(1, t));
  const m = (i: number) => Math.round(ca[i] + (cb[i] - ca[i]) * k);
  return `rgb(${m(0)},${m(1)},${m(2)})`;
}

/**
 * Short jittered strands peeling off the rope polyline as it nears failure.
 * The jitter animates off `rc.now` so the fray visibly trembles, and the count
 * grows as durability drops toward zero.
 */
function drawRopeFray(
  rc: RenderContext,
  handle: PendulumHandle,
  color: string,
  width: number,
  durability: number
) {
  const nodes = handle.ropeSegments ?? [];
  if (nodes.length < 2) return;
  const intensity = Math.max(0, Math.min(1, (0.35 - durability) / 0.35));
  const strandLen = (4 + intensity * 7);

  rc.ctx.save();
  rc.ctx.strokeStyle = color;
  rc.ctx.lineWidth = Math.max(0.75, width * 0.4);
  rc.ctx.lineCap = "round";
  rc.ctx.globalAlpha = 0.35 + intensity * 0.4;

  for (let i = 1; i < nodes.length; i++) {
    // Skip some nodes at low intensity so fray builds up gradually.
    if ((i % 2 === 0) && intensity < 0.55) continue;
    const n = nodes[i];
    if (!Number.isFinite(n.position.x) || !Number.isFinite(n.position.y)) continue;
    const wobble = Math.sin(rc.now / 90 + i * 1.7) * (0.5 + intensity);
    const ang = i * 2.4 + wobble;
    rc.ctx.beginPath();
    rc.ctx.moveTo(n.position.x, n.position.y);
    rc.ctx.lineTo(
      n.position.x + Math.cos(ang) * strandLen,
      n.position.y + Math.sin(ang) * strandLen
    );
    rc.ctx.stroke();
  }
  rc.ctx.restore();
}

function attachmentColor(attachment: AttachmentDef, stretch = 1): string {
  if (attachment.type === "rope") {
    return ROPE_COLORS[attachment.id] ?? "#a16207";
  }
  switch (attachment.type) {
    case "rod":
      return "#94a3b8";
    case "chain":
      return "#64748b";
    case "elastic":
      return stretch > 1.08 ? "#c084fc" : "#a78bfa";
    default:
      return "#a16207";
  }
}

function attachmentLineWidth(attachment: AttachmentDef, stretch = 1): number {
  if (attachment.type === "rope") {
    return (ROPE_LINE_WIDTH[attachment.id] ?? 3) * LINE_SCALE;
  }
  switch (attachment.type) {
    case "rod":
      return 5 * LINE_SCALE;
    case "chain":
      return 4 * LINE_SCALE;
    case "elastic":
      return Math.max(1, 2.8 / stretch) * LINE_SCALE;
  }
}

function tracePickupShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  isGolden: boolean
) {
  if (isGolden) {
    traceStar(ctx, x, y, r, r * 0.48, 5);
    return;
  }
  traceDiamond(ctx, x, y, r);
}

function traceDiamond(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number
) {
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
}

function traceStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  innerR: number,
  points: number
) {
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** Draw the Mechanic Belt tunnel — center rail plus soft corridor edges. */
export function drawBeltTunnel(
  rc: RenderContext,
  path: BeltTunnelPath,
  progressT: number,
  now: number
) {
  const { ctx } = rc;
  const corridor = 42 * WORLD_SCALE;
  const pulse = 0.55 + 0.15 * Math.sin(now * 0.004);

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Corridor edges sampled along the path. Much more visible now.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    const steps = 80;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = sampleTunnel(path, t);
      const tan = sampleTunnelTangent(path, t);
      const nx = -tan.y * side;
      const ny = tan.x * side;
      const px = p.x + nx * corridor;
      const py = p.y + ny * corridor;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = withAlpha("#fbbf24", 0.38 * pulse);
    ctx.lineWidth = 3.5;
    ctx.stroke();
  }

  // Center rail — much brighter and more prominent (the actual path the bob rides).
  // Draw a solid underpass first for better pop, then the dashed line on top.
  ctx.beginPath();
  const steps = 100;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = sampleTunnel(path, t);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.strokeStyle = withAlpha("#fef08c", 0.65 * pulse);
  ctx.lineWidth = 4.5;
  ctx.stroke();

  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = sampleTunnel(path, t);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.strokeStyle = withAlpha("#fcd34d", 0.92 * pulse);
  ctx.lineWidth = 2.5;
  ctx.setLineDash([10, 14]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Progress marker — chevron at current conveyor head.
  const head = sampleTunnel(path, progressT);
  const tan = sampleTunnelTangent(path, progressT);
  const chev = 16 * WORLD_SCALE;
  ctx.beginPath();
  ctx.moveTo(head.x + tan.x * chev, head.y + tan.y * chev);
  ctx.lineTo(
    head.x - tan.x * chev * 0.4 + tan.y * chev * 0.55,
    head.y - tan.y * chev * 0.4 - tan.x * chev * 0.55
  );
  ctx.lineTo(
    head.x - tan.x * chev * 0.4 - tan.y * chev * 0.55,
    head.y - tan.y * chev * 0.4 + tan.x * chev * 0.55
  );
  ctx.closePath();
  ctx.fillStyle = withAlpha("#fde68a", 0.85);
  ctx.fill();

  ctx.restore();
}

export function tokenGlyph(kind: string): string {
  switch (kind) {
    case "bigger-bob":
      return "B+";
    case "giant-bob":
      return "B++";
    case "tiny-bob":
      return "B-";
    case "velocity-surge":
      return ">>";
    case "speed-ramp":
      return "^";
    case "multi-bob":
      return "x3";
    case "power-twist":
      return "T+";
    case "heavy-air":
      return "G+";
    case "featherweight":
      return "F";
    case "golden-hour":
      return "x2";
    case "overdrive":
      return "OD";
    case "combo-lock":
      return "CL";
    case "lucky-charm":
      return "LK";
    case "rope-guard":
      return "RG";
    case "glass-cannon":
      return "!3";
    case "moon-gravity":
      return "M";
    case "orb-magnet":
      return "MG";
    case "repair":
      return "+";
    case "golden":
      return "*";
    default:
      return "?";
  }
}
