/**
 * Pulse: the player's in-run action. Spending a charge kicks the bob along its
 * motion; doing it as the bob sweeps the bottom of its arc is a PERFECT, which
 * kicks harder and feeds Fever. On a snapped rig it dashes the freed bob at the
 * nearest orb instead. Pure rules; GameCanvas applies the velocities.
 */
import type { Vec2 } from "../types";
import { WORLD_SCALE } from "./worldConstants";

export const PULSE = {
  baseCharges: 3,
  /** Charge gained per real (non-echo) hit. */
  perHit: 0.12,
  /** Charge regained per second while the swing is alive. */
  perSecond: 0.22,
  /** Speed added along the motion (world units per physics step). */
  kick: 9 * WORLD_SCALE,
  perfectKickMult: 1.7,
  /** Half-width of the PERFECT window around straight down, in radians. */
  perfectHalfAngle: 0.42,
  /** Slower swings can't score a PERFECT (a hanging bob is always "at the bottom"). */
  perfectMinSpeed: 6 * WORLD_SCALE,
  maxSpeed: 72 * WORLD_SCALE,
  /** Dash speed of a freed bob. */
  dashSpeed: 34 * WORLD_SCALE,
  cooldownMs: 180,
  /** A spent swing waits this long for a Pulse before the run counts as over. */
  rescueMs: 2500,
  /** A PERFECT pays like an orb worth this many points (an ordinary one is ~4). */
  perfectBonus: 15,
} as const;

export interface PulseState {
  charges: number;
  lastAt: number;
}

export function createPulse(maxCharges: number): PulseState {
  return { charges: maxCharges, lastAt: -Infinity };
}

export function rechargePulse(p: PulseState, amount: number, maxCharges: number) {
  p.charges = Math.min(maxCharges, p.charges + amount);
}

export function canPulse(p: PulseState, now: number): boolean {
  return p.charges >= 1 - 1e-6 && now - p.lastAt >= PULSE.cooldownMs;
}

/** Signed angle of the bob from straight down, in radians (0 = bottom). */
export function angleFromBottom(pivot: Vec2, bob: Vec2): number {
  return Math.atan2(bob.x - pivot.x, bob.y - pivot.y);
}

export function isPerfectPulse(pivot: Vec2, bob: Vec2, velocity: Vec2, windowMult = 1): boolean {
  if (Math.hypot(velocity.x, velocity.y) < PULSE.perfectMinSpeed) return false;
  return Math.abs(angleFromBottom(pivot, bob)) <= PULSE.perfectHalfAngle * windowMult;
}

/**
 * New velocity after a pulse on a strung bob: the tangential speed grows by the
 * kick in its current direction (counter-clockwise from a standstill).
 */
export function pulseVelocity(pivot: Vec2, bob: Vec2, velocity: Vec2, perfect: boolean): Vec2 {
  const rx = bob.x - pivot.x;
  const ry = bob.y - pivot.y;
  const len = Math.hypot(rx, ry) || 1;
  const tx = -ry / len;
  const ty = rx / len;
  const dir = velocity.x * tx + velocity.y * ty >= 0 ? 1 : -1;
  const kick = PULSE.kick * (perfect ? PULSE.perfectKickMult : 1) * dir;
  let x = velocity.x + tx * kick;
  let y = velocity.y + ty * kick;
  const speed = Math.hypot(x, y);
  if (speed > PULSE.maxSpeed) {
    x *= PULSE.maxSpeed / speed;
    y *= PULSE.maxSpeed / speed;
  }
  return { x, y };
}

/** Velocity that sends a freed bob at `target` (straight up when there is none). */
export function dashVelocity(bob: Vec2, target: Vec2 | null): Vec2 {
  if (!target) return { x: 0, y: -PULSE.dashSpeed };
  const dx = target.x - bob.x;
  const dy = target.y - bob.y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: (dx / d) * PULSE.dashSpeed, y: (dy / d) * PULSE.dashSpeed };
}
