import "./memoryStorage";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CONTRACTS,
  CONTRACT_TUNING,
  advanceContract,
  contractPay,
  contractTarget,
  normalizeContracts,
  rollContract,
} from "../src/data/contracts";
import { ORBS, ORB_TUNING, rollOrbKind, specialOrbChance } from "../src/game/orbs";
import { useGameStore } from "../src/state/store";
import { shopGoals } from "../src/state/nextGoal";

test("targets grow with the tier and stop at each contract's max", () => {
  for (const def of CONTRACTS) {
    assert.ok(contractTarget(def, 3) >= contractTarget(def, 0), def.kind);
    assert.equal(contractTarget(def, 1e6), def.max, def.kind);
  }
});

test("sum contracts add up, best contracts keep the high", () => {
  const sum = { id: 1, kind: "hits", target: 40, progress: 10 } as const;
  assert.equal(advanceContract(sum, "hits", 5).progress, 15);
  assert.equal(advanceContract(sum, "hits", 500).progress, 40);
  assert.equal(advanceContract(sum, "combo", 5), sum);
  const best = { id: 1, kind: "combo", target: 12, progress: 8 } as const;
  assert.equal(advanceContract(best, "combo", 6), best);
  assert.equal(advanceContract(best, "combo", 10).progress, 10);
});

test("a hand never holds two of a kind, and broken saves are repaired", () => {
  for (let i = 0; i < 200; i++) {
    const hand = normalizeContracts(null, 7);
    assert.equal(hand.length, CONTRACT_TUNING.slots);
    assert.equal(new Set(hand.map((c) => c.kind)).size, hand.length);
  }
  const fixed = normalizeContracts(
    [{ kind: "nope", target: 3 }, { kind: "hits", target: 40, progress: 99 }, null, { kind: "hits", target: 5 }],
    3
  );
  assert.equal(fixed.length, CONTRACT_TUNING.slots);
  assert.deepEqual([fixed[0].kind, fixed[0].progress], ["hits", 40]);
  assert.ok(!["hits", "combo"].includes(rollContract(1, 0, ["hits", "combo"]).kind));
});

test("pay keeps up with income and has a floor for new players", () => {
  const poor = contractPay("hits", { cps: 0, bestRun: 0, globalMult: 1 });
  assert.equal(poor, CONTRACT_TUNING.minPay);
  assert.ok(contractPay("hits", { cps: 1000, bestRun: 5000, globalMult: 1 }) > poor * 100);
});

test("finishing a contract pays once, deals a new kind, and every fifth gives a Golden Token", () => {
  useGameStore.getState().reset();
  const s = () => useGameStore.getState();
  const golden0 = s().pendingGoldenTokens;
  for (let i = 1; i <= CONTRACT_TUNING.goldenEvery; i++) {
    const c = s().contracts[0];
    const before = s().momentum;
    s().track(c.kind, c.target);
    assert.equal(s().contractsDone, i);
    assert.equal(s().momentum, before + s().lastContractPay!.momentum);
    assert.notEqual(s().contracts[0].kind, c.kind);
    assert.equal(s().contracts[0].progress, 0);
  }
  assert.equal(s().pendingGoldenTokens, golden0 + 1);
});

test("swapping a contract is free but on a cooldown", () => {
  useGameStore.getState().reset();
  const s = () => useGameStore.getState();
  const now = 1_000_000;
  const kind = s().contracts[1].kind;
  assert.equal(s().swapContract(s().contracts[1].id, now), true);
  assert.notEqual(s().contracts[1].kind, kind);
  assert.equal(s().swapContract(s().contracts[1].id, now + 1), false);
  assert.equal(s().swapContract(s().contracts[1].id, now + CONTRACT_TUNING.swapCooldownMs), true);
});

test("special orbs: chance is capped and every kind can roll", () => {
  assert.equal(specialOrbChance(1), ORB_TUNING.baseChance);
  assert.equal(specialOrbChance(100), ORB_TUNING.maxChance);
  assert.equal(rollOrbKind(0), undefined);
  const seen = new Set<string>();
  for (let i = 0; i < 1000; i++) {
    let first = true;
    seen.add(rollOrbKind(1, () => (first ? ((first = false), 0) : i / 1000))!);
  }
  assert.equal(seen.size, ORBS.length);
});

test("the next goal is the cheapest unlocked gear you can't afford", () => {
  useGameStore.getState().reset();
  const base = useGameStore.getState();
  const poor = shopGoals({ ...base, momentum: 0 });
  assert.equal(poor.affordable, 0);
  assert.ok(poor.next && poor.next.cost > 0);
  const rich = shopGoals({ ...base, momentum: poor.next.cost });
  assert.ok(rich.affordable >= 1);
  assert.ok(!rich.next || rich.next.cost > poor.next.cost);
});
