import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PULSE,
  canPulse,
  createPulse,
  dashVelocity,
  isPerfectPulse,
  pulseVelocity,
  rechargePulse,
} from "../src/game/pulse";
import {
  FEVER,
  addFever,
  comboMilestoneBonus,
  comboScoreMult,
  comboTier,
  createFever,
  feverNeed,
  isFever,
  resetFeverRun,
} from "../src/game/comboTiers";
import { sweptCircleHit } from "../src/game/hitZones";
import { createEffectsState, emitManeuver } from "../src/game/effects";
import { POINT_MULT_SOFT_CAP, softenPointMult } from "../src/game/modifiers";

const pivot = { x: 0, y: 0 };
const speed = (v: { x: number; y: number }) => Math.hypot(v.x, v.y);

test("a Pulse pushes along the motion, in either direction", () => {
  const bob = { x: 0, y: 500 };
  for (const vx of [20, -20]) {
    const v = pulseVelocity(pivot, bob, { x: vx, y: 0 }, false);
    assert.equal(Math.sign(v.x), Math.sign(vx));
    assert.ok(Math.abs(speed(v) - (20 + PULSE.kick)) < 1e-9);
  }
});

test("PERFECT kicks harder, and no Pulse exceeds the speed limit", () => {
  const bob = { x: 0, y: 500 };
  const v = { x: 20, y: 0 };
  assert.ok(speed(pulseVelocity(pivot, bob, v, true)) > speed(pulseVelocity(pivot, bob, v, false)));
  assert.ok(speed(pulseVelocity(pivot, bob, { x: 500, y: 0 }, true)) <= PULSE.maxSpeed + 1e-9);
});

test("PERFECT needs the bottom of the arc and real speed", () => {
  const fast = { x: PULSE.perfectMinSpeed + 1, y: 0 };
  assert.equal(isPerfectPulse(pivot, { x: 0, y: 500 }, fast), true);
  assert.equal(isPerfectPulse(pivot, { x: 500, y: 0 }, fast), false);
  assert.equal(isPerfectPulse(pivot, { x: 0, y: -500 }, fast), false);
  assert.equal(isPerfectPulse(pivot, { x: 0, y: 500 }, { x: 0.2, y: 0 }), false, "hanging still");
  const edge = PULSE.perfectHalfAngle * 1.1;
  const at = { x: Math.sin(edge) * 500, y: Math.cos(edge) * 500 };
  assert.equal(isPerfectPulse(pivot, at, fast), false);
  assert.equal(isPerfectPulse(pivot, at, fast, 1.2), true, "Steady Hand widens it");
});

test("charges cap, and pulses are spaced by the cooldown", () => {
  const p = createPulse(3);
  rechargePulse(p, 10, 3);
  assert.equal(p.charges, 3);
  assert.equal(canPulse(p, 0), true);
  p.lastAt = 0;
  assert.equal(canPulse(p, PULSE.cooldownMs - 1), false);
  assert.equal(canPulse(p, PULSE.cooldownMs), true);
  p.charges = 0.9;
  assert.equal(canPulse(p, 1e6), false);
});

test("a dash aims at its target at dash speed", () => {
  const v = dashVelocity({ x: 0, y: 0 }, { x: 300, y: 400 });
  assert.ok(Math.abs(speed(v) - PULSE.dashSpeed) < 1e-9);
  assert.ok(Math.abs(v.y / v.x - 4 / 3) < 1e-9);
  assert.ok(dashVelocity({ x: 0, y: 0 }, null).y < 0);
});

test("combo multiplier only ever climbs, then stops at 100 stacks", () => {
  for (let i = 1; i <= 150; i++) assert.ok(comboScoreMult(i) >= comboScoreMult(i - 1));
  assert.equal(comboScoreMult(0), 1);
  assert.ok(Math.abs(comboScoreMult(20) - 2) < 1e-9);
  assert.equal(comboScoreMult(100), comboScoreMult(5000));
  assert.equal(comboTier(9), null);
  assert.equal(comboTier(10)?.id, "warm");
  assert.equal(comboTier(400)?.id, "unreal");
});

test("the every-5 bonus stops growing, so long chains don't pay quadratically", () => {
  assert.equal(comboMilestoneBonus(4), 0);
  assert.equal(comboMilestoneBonus(5), 25);
  assert.equal(comboMilestoneBonus(50), comboMilestoneBonus(500));
});

test("stacked point buffs stay whole up to the soft cap and are damped past it", () => {
  assert.equal(softenPointMult(3), 3);
  assert.equal(softenPointMult(POINT_MULT_SOFT_CAP), POINT_MULT_SOFT_CAP);
  assert.ok(softenPointMult(20) > POINT_MULT_SOFT_CAP);
  assert.ok(softenPointMult(20) <= 10 + 1e-9);
});

test("Fever: fills, burns, asks for more each time in a run, resets with the run", () => {
  const f = createFever();
  assert.equal(addFever(f, FEVER.need - 1, 0), false);
  assert.equal(addFever(f, 1, 0), true);
  assert.equal(isFever(f, FEVER.durationMs - 1), true);
  assert.equal(addFever(f, 999, 10), false, "no charging while it burns");
  assert.equal(isFever(f, FEVER.durationMs), false);
  assert.equal(feverNeed(f), FEVER.need + FEVER.needGrowth);
  f.meter = 45;
  resetFeverRun(f);
  assert.equal(feverNeed(f), FEVER.need);
  assert.equal(f.meter, FEVER.need - 1);
});

test("fast bobs can't jump over an orb between frames", () => {
  const orb = { x: 0, y: 0 };
  assert.equal(sweptCircleHit({ x: -300, y: 10 }, { x: 300, y: 10 }, 20, orb, 30), true);
  assert.equal(sweptCircleHit({ x: -300, y: 60 }, { x: 300, y: 60 }, 20, orb, 30), false);
  assert.equal(sweptCircleHit({ x: 100, y: 0 }, { x: 300, y: 0 }, 20, orb, 30), false, "moving away");
  assert.equal(sweptCircleHit({ x: 10, y: 0 }, { x: 10, y: 0 }, 20, orb, 30), true, "standing still");
});

test("labels born together stack instead of overprinting", () => {
  const fx = createEffectsState();
  for (const l of ["A", "B", "C"]) emitManeuver(fx, { x: 100, y: 100 }, l, 0);
  const ys = fx.floats.map((f) => f.y);
  assert.equal(new Set(ys).size, 3);
  assert.ok(ys[0] > ys[1] && ys[1] > ys[2]);
});
