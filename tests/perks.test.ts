import "./memoryStorage";
import { test } from "node:test";
import assert from "node:assert/strict";
import { PERKS, cogsAvailable, cogsSpent, nextPerkCost, normalizePerks, perkEffects } from "../src/data/perks";
import { bulkGeneratorCost, maxAffordableGenerators } from "../src/game/clickerEconomy";
import { bulkLevelUpCost, maxAffordableLevels } from "../src/game/levels";
import { GENERATORS } from "../src/data/generators";
import { SAVE_VERSION, mergeSave, migrateSave, useGameStore } from "../src/state/store";

test("perk prices climb, max out, and spending is counted", () => {
  for (const p of PERKS) {
    for (let i = 1; i < p.costs.length; i++) assert.ok(p.costs[i] > p.costs[i - 1], p.id);
    assert.equal(nextPerkCost({ [p.id]: p.costs.length }, p.id), null);
    assert.ok(p.name.en && p.name.pt && p.description.en && p.description.pt);
  }
  assert.equal(cogsSpent({ "head-start": 2 }), 7);
  assert.equal(cogsAvailable(10, { "head-start": 2 }), 3);
  assert.equal(cogsAvailable(1, { "head-start": 2 }), 0);
});

test("junk levels in a save are dropped or clamped", () => {
  assert.deepEqual(normalizePerks({ bogus: 3, "auto-pulse": 99, "orb-luck": -1, "long-fever": "x" }), {
    "auto-pulse": 1,
  });
  assert.equal(perkEffects(undefined).startMomentum, 0);
});

test("buying a perk needs free Cogs and leaves the Cog income bonus alone", () => {
  useGameStore.getState().reset();
  const s = () => useGameStore.getState();
  assert.equal(s().buyPerk("auto-pulse"), false);
  useGameStore.setState({ prestigeCogs: 6 });
  assert.equal(s().buyPerk("auto-pulse"), true);
  assert.equal(s().buyPerk("auto-pulse"), false, "maxed");
  assert.equal(s().prestigeCogs, 6);
  assert.equal(s().buyPerk("night-shift"), true);
  assert.equal(s().buyPerk("night-shift"), false, "0 Cogs left");
});

test("bulk buys cost the same as buying one by one, and Max never overspends", () => {
  const g = GENERATORS[0];
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += bulkGeneratorCost(g.baseCost, g.costMult, 3 + i, 1);
  assert.equal(bulkGeneratorCost(g.baseCost, g.costMult, 3, 10), sum);
  for (const bank of [0, g.baseCost, 12_345, 9_999_999]) {
    const n = maxAffordableGenerators(g.baseCost, g.costMult, 0, bank);
    assert.ok(bulkGeneratorCost(g.baseCost, g.costMult, 0, n) <= bank);
    assert.ok(bulkGeneratorCost(g.baseCost, g.costMult, 0, n + 1) > bank);
  }
});

test("a v26 save gains perks and contracts and keeps its progress", () => {
  assert.ok(SAVE_VERSION >= 27);
  const old = { momentum: 4321, prestigeCogs: 9, persistentBonuses: [{ defId: "giant-bob", expiresAt: 5e8 }] };
  const merged = mergeSave(migrateSave(structuredClone(old), 26), useGameStore.getState());
  assert.equal(merged.momentum, 4321);
  assert.equal(merged.prestigeCogs, 9);
  assert.deepEqual(merged.perks, {});
  assert.equal(merged.contracts.length, 3);
  assert.deepEqual(merged.persistentBonuses, [], "page-relative timestamps can't be trusted");
});

test("saved buffs come back with the time they had left; broken money doesn't spread", () => {
  const merged = mergeSave(
    { momentum: null, persistentBonuses: [{ defId: "giant-bob", remainingMs: 4000 }, { defId: "gone", remainingMs: 9 }] },
    useGameStore.getState()
  );
  assert.ok(Number.isFinite(merged.momentum));
  assert.equal(merged.persistentBonuses.length, 1);
  const left = merged.persistentBonuses[0].expiresAt - performance.now();
  assert.ok(left > 3000 && left <= 4000);
});

test("Max levels spends what it can and no more", () => {
  for (const bank of [0, 50, 5_000, 2e9]) {
    const n = maxAffordableLevels(0, 4, bank);
    if (n > 0) assert.ok(bulkLevelUpCost(0, 4, n) <= bank);
    assert.ok(bulkLevelUpCost(0, 4, n + 1) > bank);
  }
});
