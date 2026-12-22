import type { PendulumDef } from "../types";
import { WORLD_SCALE } from "../game/worldConstants";

const S = (spacing: number) => Math.round(spacing * WORLD_SCALE);
/** Bob collision/render radius in virtual world units (design px × world scale). */
const R = (radius: number) => Math.round(radius * WORLD_SCALE);
/** A behavior speed/distance in virtual world units (design px × world scale). */
const V = (v: number) => Math.round(v * WORLD_SCALE);

export const PENDULUMS: PendulumDef[] = [
  {
    id: "wooden-bob",
    name: "Wooden Bob",
    description: "Small and light, so it whips around fast — but its tiny reach only clips the closest multipliers.",
    weight: 1.0,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(12),
    maxAngularVelocity: 0.7,
    basePointMultiplier: 1.1,
    rarity: "common",
    cost: 0,
  },
  {
    id: "brass-bob",
    name: "Brass Bob",
    description: "Mid-sized and a touch slower than wood, but its wider face clips a few more zones every swing.",
    weight: 2.2,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(20),
    maxAngularVelocity: 0.56,
    basePointMultiplier: 1.5,
    rarity: "common",
    cost: 150,
  },
  {
    id: "iron-bob",
    name: "Iron Bob",
    description: "Big and heavy. Slow to swing, but its huge reach sweeps multipliers the smaller bobs can't touch.",
    weight: 4.5,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(30),
    maxAngularVelocity: 0.42,
    basePointMultiplier: 2.2,
    rarity: "rare",
    cost: 850,
    unlock: { stat: "totalHits", gte: 75 },
  },
  {
    id: "twin-bob",
    name: "Twin Bob",
    description: "Two light bobs on one chain. Quick for their size, sweeping a long arc that single bobs can't cover.",
    weight: 3,
    bobCount: 2,
    bobSpacing: S(60),
    bobRadius: R(18),
    maxAngularVelocity: 0.6,
    basePointMultiplier: 1.8,
    rarity: "rare",
    cost: 2_400,
    unlock: { stat: "totalMomentum", gte: 3000 },
  },
  {
    id: "triple-bob",
    name: "Triple Bob",
    description: "Three bobs. Catastrophically effective coverage along the entire chain.",
    weight: 4.5,
    bobCount: 3,
    // Retuned with the income sim (scripts/sim-income.mjs): the long S(55)
    // chain swept so much of the field by hand that this 12k bob out-earned
    // the 60k Tungsten (174 vs 159 pts/s). A tighter chain and a higher
    // multiplier keep launches level and put it between Twin and Nitro.
    bobSpacing: S(32),
    bobRadius: R(15),
    maxAngularVelocity: 0.55,
    basePointMultiplier: 2.8,
    rarity: "epic",
    cost: 12_000,
    unlock: { stat: "totalMomentum", gte: 18000 },
  },
  {
    id: "tungsten-heavy",
    name: "Tungsten Heavy",
    description: "Dense as a planet core. Crushes everything in a massive swept circle — almost no zone is safe.",
    weight: 9,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(42),
    maxAngularVelocity: 0.4,
    basePointMultiplier: 4.5,
    rarity: "legendary",
    cost: 60_000,
    unlock: { stat: "bestCombo", gte: 25 },
  },

  // ------------------------------------------------------------------
  // Behavior bobs — each carries a `behavior` that rewires the gameplay
  // loop at a specific hook point (snap finale, durability, scoring, …).
  // ------------------------------------------------------------------
  {
    id: "ravager-bob",
    name: "Ravager Bob",
    description:
      "When the rope snaps, it doesn't scatter — it hunts. The freed bob homes onto the nearest multiplier circles and devours them one after another, Pac-Man style, until it's sated.",
    weight: 3.5,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(24),
    maxAngularVelocity: 0.5,
    basePointMultiplier: 2.4,
    rarity: "epic",
    cost: 14_000,
    unlock: { stat: "bestCombo", gte: 15 },
    behavior: {
      kind: "hunter",
      chaseAccel: 0.09,
      chaseMaxSpeed: V(22),
      satiationEats: 16,
      satiationMs: 3500,
    },
  },
  {
    id: "piercer-bob",
    name: "Piercer Bob",
    description:
      "Whips faster than anything on a line and, every beat, fires a dead-straight dash that spears clean through a whole row of circles instead of just grazing the arc.",
    weight: 1.6,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(14),
    maxAngularVelocity: 0.85,
    basePointMultiplier: 1.6,
    rarity: "rare",
    cost: 3_200,
    unlock: { stat: "totalHits", gte: 150 },
    behavior: {
      kind: "piercer",
      dashIntervalMs: 1400,
      dashSpeed: V(26),
    },
  },
  {
    id: "hydra-bob",
    name: "Hydra Bob",
    description:
      "A mutant that grows as it feeds. Every combo milestone sprouts a new scoring head for the rest of the run — keep the chain alive and one bob becomes a swarm.",
    weight: 3,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(16),
    maxAngularVelocity: 0.56,
    basePointMultiplier: 2.0,
    rarity: "epic",
    cost: 18_000,
    unlock: { stat: "totalMomentum", gte: 25000 },
    behavior: {
      kind: "hydra",
      milestoneHits: 8,
      echoPerMilestone: 1,
      maxBonusEchoes: 5,
    },
  },
  {
    id: "nitro-bob",
    name: "Nitro Bob",
    description:
      "Glass cannon. Enormous reach and payout, but the rope burns through fast and snaps early — get in, score huge, and ride the finale. Rope Patches are your lifeline.",
    weight: 5,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(34),
    maxAngularVelocity: 0.45,
    // Was 3.6× for 4k, which out-earned every bob up to Tungsten (4.5× / 60k).
    // Now a mid-game glass cannon: just above Breakable (3.0× / 15k), below Tungsten.
    basePointMultiplier: 3.0,
    rarity: "rare",
    cost: 30_000,
    unlock: { stat: "bestCombo", gte: 10 },
    behavior: {
      kind: "nitro",
      durabilityDrainMult: 3.5,
    },
  },
  {
    id: "lodestone-bob",
    name: "Lodestone Bob",
    description:
      "A magnet on a string. Nearby multiplier circles and loose tokens drift toward its arc — it bends the whole field into its path and never misses a drop.",
    weight: 3.2,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(22),
    maxAngularVelocity: 0.52,
    basePointMultiplier: 2.2,
    rarity: "epic",
    cost: 28_000,
    unlock: { stat: "totalMomentum", gte: 60000 },
    behavior: {
      kind: "magnet",
      pullRadius: S(260),
      pullStrength: 2.4,
      tokenPullStrength: 4,
    },
  },
  {
    id: "frenzy-bob",
    name: "Frenzy Bob",
    description:
      "Berserker. The longer your combo runs, the faster and bigger it swings — a wrecking ball at full tilt. Break the chain and it snaps back to size.",
    weight: 4,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(26),
    maxAngularVelocity: 0.5,
    // Was 2.8× with a +1.5%/stack ramp capped at 20: the headless income sim
    // (scripts/sim-income.mjs) put it at ~0.45–0.55× Tungsten for more money.
    // Now a combo bet: about level with Tungsten (0.95×) on a plain launch and
    // ~1.2× when a hand-swing keeps the chain alive; at 25 stacks it swings
    // 1.6× faster at 2× size.
    basePointMultiplier: 5.0,
    rarity: "legendary",
    cost: 75_000,
    unlock: { stat: "bestCombo", gte: 25 },
    behavior: {
      kind: "frenzy",
      comboSpeedPerStack: 0.025,
      comboSizePerStack: 0.04,
      maxComboStacks: 25,
    },
  },
  {
    id: "tp-bob",
    name: "TP Bob",
    description:
      "Refuses to stay put. It blinks to random corners of the field mid-swing — and the rope snaps it back to within reach, so a short line yanks it home hard while a long one lets it roam.",
    weight: 2.5,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(20),
    maxAngularVelocity: 0.6,
    basePointMultiplier: 2.0,
    rarity: "epic",
    cost: 16_000,
    unlock: { stat: "totalHits", gte: 200 },
    behavior: {
      kind: "teleport",
      teleportIntervalMs: 1100,
      teleportSpeed: V(14),
    },
  },
  {
    id: "rocket-bob",
    name: "Rocket Bob",
    description:
      "No launch slingshot — it lights the engine and builds speed the whole run, screaming when a Speed Ramp hits. The rope only frays while it's flung out at the very edge of its reach.",
    weight: 2,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(18),
    maxAngularVelocity: 1.0,
    basePointMultiplier: 1.8,
    rarity: "epic",
    cost: 22_000,
    unlock: { stat: "totalMomentum", gte: 30000 },
    behavior: {
      kind: "rocket",
      rocketAccel: V(40),
      rocketMaxSpeed: V(46),
      rocketRampMs: 3500,
      rampSynergy: 3,
      limitDrainFraction: 0.95,
    },
  },
  {
    id: "breakable-bob",
    name: "Breakable Bob",
    description:
      "Starts huge and ponderous, but every circle it strikes chips off a free-flying shard that scores on its own. The more it sheds, the shorter, lighter, and faster the core becomes.",
    weight: 6,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(38),
    maxAngularVelocity: 0.42,
    basePointMultiplier: 3.0,
    rarity: "epic",
    cost: 15_000,
    unlock: { stat: "bestCombo", gte: 15 },
    behavior: {
      kind: "splitter",
      shedSpeed: V(16),
      maxShards: 10,
      shrinkPerShard: 0.06,
      speedupPerShard: 0.12,
      weightDropPerShard: 0.07,
      shardRadiusFraction: 0.45,
    },
  },
  {
    id: "chaos-bob",
    name: "Chaos Bob",
    description:
      "Never the same bob twice. Size, weight, speed, and reach churn nonstop through the run — bounded only by the lightest and heaviest rigs that exist. Pure gamble, pure spectacle.",
    weight: 3,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(22),
    maxAngularVelocity: 0.6,
    // Was 2.6×, the worst late bob (~0.4–0.6× Tungsten at 2.5× the price): its
    // churn averages a mid-roster size, so it hits far less than Tungsten.
    // 7.5× makes it the top earner on average (~1.1× Tungsten on launches,
    // ~1.4× hand-swung) with the widest run-to-run spread — still a gamble.
    basePointMultiplier: 7.5,
    rarity: "legendary",
    cost: 150_000,
    unlock: { stat: "totalMomentum", gte: 200000 },
    behavior: {
      kind: "chaos",
      chaosRerollMs: 900,
      chaosLerpRate: 3,
    },
  },

  // ------------------------------------------------------------------
  // Late-game bobs (past the 150k Chaos Bob). Radius/weight/speed stay inside
  // the existing roster extremes so the Chaos Bob's churn bounds don't move.
  // Multipliers are tuned with the headless sim (scripts/sim-income.mjs).
  // ------------------------------------------------------------------
  {
    id: "pulsar-bob",
    name: "Pulsar Bob",
    description:
      "A neutron star on a string. Every 1.5s it fires a shockwave that pops every orb around it at half value.",
    weight: 4,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(26),
    maxAngularVelocity: 0.5,
    basePointMultiplier: 4.4,
    rarity: "legendary",
    cost: 300_000,
    unlock: { stat: "totalMomentum", gte: 400_000 },
    behavior: { kind: "pulsar", pulseMs: 1500, pulseRadius: S(150), popValue: 0.5 },
  },
  {
    id: "comet-bob",
    name: "Comet Bob",
    description:
      "Drags a wide blazing tail. Orbs the tail sweeps through pop at 80% value, so near misses still score.",
    weight: 3.5,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(24),
    maxAngularVelocity: 0.6,
    basePointMultiplier: 7.2,
    rarity: "legendary",
    cost: 750_000,
    unlock: { stat: "totalMomentum", gte: 1_000_000 },
    behavior: { kind: "comet", trailMs: 600, trailRadiusFraction: 2.5, popValue: 0.8 },
  },
  {
    id: "midas-bob",
    name: "Midas Bob",
    description:
      "Golden touch. Each orb it pops gilds the nearest orb: +1x multiplier per stack, up to +3x. Chain the gold.",
    weight: 5,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(30),
    maxAngularVelocity: 0.45,
    basePointMultiplier: 8.7,
    rarity: "legendary",
    cost: 1_500_000,
    unlock: { stat: "totalMomentum", gte: 2_000_000 },
    behavior: { kind: "midas", gildStep: 1, maxGild: 3 },
  },
  {
    id: "prism-bob",
    name: "Prism Bob",
    description:
      "Splits every hit into light. Each orb it pops arcs to the 2 nearest orbs and pops them at half value.",
    weight: 3,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(22),
    maxAngularVelocity: 0.56,
    basePointMultiplier: 12,
    rarity: "legendary",
    cost: 3_000_000,
    unlock: { stat: "totalMomentum", gte: 4_000_000 },
    behavior: { kind: "prism", chainCount: 2, chainRange: S(320), popValue: 0.5 },
  },
  {
    id: "singularity-bob",
    name: "Singularity Bob",
    description:
      "A tiny black hole. Pulls orbs and tokens into its path and swells with every hit (up to +80% size per run).",
    weight: 6,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(20),
    maxAngularVelocity: 0.5,
    basePointMultiplier: 2,
    rarity: "legendary",
    cost: 5_000_000,
    unlock: { stat: "totalMomentum", gte: 7_000_000 },
    behavior: {
      kind: "singularity",
      growthPerHit: 0.025,
      growthMax: 0.8,
      pullRadius: S(300),
      pullStrength: 2.6,
      tokenPullStrength: 4,
    },
  },
  {
    id: "dynamo-bob",
    name: "Dynamo Bob",
    description:
      "Winds up static as it swings. Every 4th hit lets go of a lightning bolt that jumps through 6 orbs.",
    weight: 4,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(26),
    maxAngularVelocity: 0.6,
    basePointMultiplier: 15,
    rarity: "legendary",
    cost: 15_000_000,
    unlock: { stat: "totalMomentum", gte: 18_000_000 },
    behavior: { kind: "storm", everyHits: 4, boltJumps: 6 },
  },
  {
    id: "demolition-bob",
    name: "Demolition Bob",
    description:
      "Packed with charges. Every 6th hit goes off like a Bomb orb and clears everything around it.",
    weight: 7,
    bobCount: 1,
    bobSpacing: 0,
    bobRadius: R(34),
    maxAngularVelocity: 0.42,
    basePointMultiplier: 21,
    rarity: "legendary",
    cost: 60_000_000,
    unlock: { stat: "totalMomentum", gte: 70_000_000 },
    behavior: { kind: "bomber", everyHits: 6, blastRadius: S(190) },
  },
];

export const PENDULUM_MAP = new Map(PENDULUMS.map((p) => [p.id, p]));

export const STARTER_PENDULUM_ID = "wooden-bob";
