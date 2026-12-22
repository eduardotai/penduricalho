/**
 * Special orbs: a small share of the circles on the field do something when
 * popped. Kinds, odds and tuning only; the effects run in GameCanvas.
 */
export type OrbKind = "bomb" | "bolt" | "jackpot" | "charge" | "mend" | "star";

export interface OrbDef {
  kind: OrbKind;
  weight: number;
  color: string;
  /** Darker partner used for the sprite body. */
  deep: string;
  /** Drawn radius relative to a normal orb (the hitbox grows with it). */
  size: number;
}

export const ORBS: readonly OrbDef[] = [
  { kind: "bomb", weight: 28, color: "#fb7185", deep: "#881337", size: 1.2 },
  { kind: "bolt", weight: 26, color: "#67e8f9", deep: "#164e63", size: 1.15 },
  { kind: "charge", weight: 18, color: "#a3e635", deep: "#365314", size: 1.1 },
  { kind: "jackpot", weight: 12, color: "#fde047", deep: "#854d0e", size: 1.35 },
  { kind: "star", weight: 9, color: "#d8b4fe", deep: "#581c87", size: 1.15 },
  { kind: "mend", weight: 7, color: "#5eead4", deep: "#134e4a", size: 1.1 },
];

export const ORB_MAP = new Map<OrbKind, OrbDef>(ORBS.map((o) => [o.kind, o]));

export const ORB_TUNING = {
  /** Chance that any newly placed orb is special. */
  baseChance: 0.07,
  maxChance: 0.45,
  bombRadius: 460,
  boltJumps: 5,
  boltRange: 1000,
  /** Value of an orb popped by a bomb or bolt, relative to a direct hit. */
  popValue: 0.6,
  /** Delay between the pops of one blast, so chains ripple outward. */
  popStaggerMs: 45,
  /** Bombs set off bombs, but only this many links deep. */
  maxChainDepth: 4,
  jackpotMult: 12,
  chargeGain: 1,
  mendAmount: 0.1,
  starCombo: 5,
} as const;

const TOTAL_WEIGHT = ORBS.reduce((s, o) => s + o.weight, 0);

export function specialOrbChance(mult = 1): number {
  return Math.min(ORB_TUNING.maxChance, ORB_TUNING.baseChance * Math.max(0, mult));
}

/** Roll the kind of a newly placed orb; undefined = an ordinary one. */
export function rollOrbKind(chance: number, rand: () => number = Math.random): OrbKind | undefined {
  if (rand() >= chance) return undefined;
  let r = rand() * TOTAL_WEIGHT;
  for (const o of ORBS) {
    r -= o.weight;
    if (r < 0) return o.kind;
  }
  return ORBS[0].kind;
}
