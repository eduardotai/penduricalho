import type { ClickUpgradeDef } from "../types";

/**
 * Pricing rule: a level's price must grow faster than the power it adds, or a
 * fixed number of clicks pays for every next level forever (Double Tap used to
 * be ×2 power for ×2 price, which out-earned the whole rest of the game).
 */
export const CLICK_UPGRADES: readonly ClickUpgradeDef[] = [
  {
    id: "reinforced-finger",
    name: "Reinforced Finger",
    description: "+1 Momentum per pump click.",
    icon: "👆",
    baseCost: 50,
    costMult: 1.6,
    effect: { kind: "addBaseClick", amount: 1 },
  },
  {
    id: "grip-tape",
    name: "Grip Tape",
    description: "×1.5 click power.",
    icon: "🩹",
    baseCost: 500,
    costMult: 3,
    effect: { kind: "multClick", factor: 1.5 },
    unlock: { stat: "totalClicks", gte: 25 },
  },
  {
    id: "double-tap",
    name: "Double Tap",
    description: "×2 click power.",
    icon: "✌️",
    baseCost: 5_000,
    costMult: 8,
    effect: { kind: "multClick", factor: 2 },
    unlock: { stat: "totalClicks", gte: 200 },
  },
  {
    id: "drive-belt",
    name: "Drive Belt",
    description: "Each pump also earns +2% of your passive income per second.",
    icon: "➰",
    baseCost: 1_500,
    costMult: 3.5,
    effect: { kind: "cpsPerClickLevel", percent: 2 },
    unlock: { stat: "totalGenerators", gte: 10 },
  },
  {
    id: "long-stroke",
    name: "Long Stroke",
    description: "+50% Run Charge per pump.",
    icon: "🪠",
    baseCost: 800,
    costMult: 5,
    effect: { kind: "runCharge", add: 0.5 },
    unlock: { stat: "totalClicks", gte: 100 },
  },
  {
    id: "arena-coupling",
    name: "Arena Coupling",
    description: "+15% on every arena hit.",
    icon: "🔗",
    baseCost: 400,
    costMult: 1.7,
    effect: { kind: "arenaMult", add: 0.15 },
    unlock: { stat: "totalHits", gte: 50 },
  },
  {
    id: "arc-resonance",
    name: "Arc Resonance",
    description: "×1.25 all workshop income, pumps included.",
    icon: "〰️",
    baseCost: 50_000,
    costMult: 2,
    effect: { kind: "multAllWorkshop", factor: 1.25 },
    unlock: { stat: "totalMomentum", gte: 10_000 },
  },
  {
    id: "momentum-condenser",
    name: "Momentum Condenser",
    description: "×1.25 all workshop income, pumps included.",
    icon: "🔋",
    baseCost: 500_000,
    costMult: 2.5,
    effect: { kind: "multAllWorkshop", factor: 1.25 },
    unlock: { stat: "totalMomentum", gte: 100_000 },
  },
] as const;

export const CLICK_UPGRADE_MAP = new Map(CLICK_UPGRADES.map((u) => [u.id, u]));

export const CLICK_UPGRADE_EFFECTS: Record<string, ClickUpgradeDef["effect"]> =
  Object.fromEntries(CLICK_UPGRADES.map((u) => [u.id, u.effect]));