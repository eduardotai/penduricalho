/**
 * Combo scoring and Fever. Pure rules shared by the canvas, the HUD and the
 * headless income sim.
 */

/** +5% per stack up to here (×2). */
export const COMBO_FAST_STACKS = 20;
const COMBO_FAST_STEP = 0.05;
/** Past the fast stacks a long chain keeps paying, more slowly, up to this many. */
export const COMBO_MAX_STACKS = 100;
const COMBO_SLOW_STEP = 0.0125;

/** Points multiplier for the hit that brings the combo to `stacks`. */
export function comboScoreMult(stacks: number): number {
  const s = Math.max(0, stacks);
  const fast = Math.min(COMBO_FAST_STACKS, s) * COMBO_FAST_STEP;
  const slow = Math.max(0, Math.min(COMBO_MAX_STACKS, s) - COMBO_FAST_STACKS) * COMBO_SLOW_STEP;
  return 1 + fast + slow;
}

/**
 * Unscaled bonus paid at every 5th stack. It stops growing at 50 stacks:
 * uncapped it summed to the square of the combo, so one long chain could pay
 * for a whole tier of gear.
 */
export function comboMilestoneBonus(stacks: number): number {
  return stacks > 1 && stacks % 5 === 0 ? 5 * Math.min(stacks, 50) : 0;
}

export type ComboTierId = "warm" | "hot" | "blazing" | "unreal";

export interface ComboTier {
  id: ComboTierId;
  at: number;
  color: string;
}

export const COMBO_TIERS: readonly ComboTier[] = [
  { id: "warm", at: 10, color: "#fbbf24" },
  { id: "hot", at: 25, color: "#fb923c" },
  { id: "blazing", at: 50, color: "#f43f5e" },
  { id: "unreal", at: 100, color: "#c084fc" },
];

/** Highest tier reached by a combo of `count`, or null below the first. */
export function comboTier(count: number): ComboTier | null {
  let best: ComboTier | null = null;
  for (const t of COMBO_TIERS) if (count >= t.at) best = t;
  return best;
}

export const FEVER = {
  /** Fever points needed to trigger the first one of a run. */
  need: 30,
  /** Each Fever in the same run needs this many more, so fast rigs can't live in it. */
  needGrowth: 20,
  perHit: 1,
  perPerfect: 3,
  durationMs: 8000,
  pointMult: 2,
  /** Rope wear while Fever burns. */
  drainMult: 0.5,
} as const;

export interface FeverState {
  /** 0..feverNeed(state) */
  meter: number;
  /** Fevers triggered this run. */
  count: number;
  /** Clock time Fever ends (0 = not active). */
  until: number;
}

export function createFever(): FeverState {
  return { meter: 0, count: 0, until: 0 };
}

export function feverNeed(f: FeverState): number {
  return FEVER.need + FEVER.needGrowth * f.count;
}

/** New run: the meter keeps its progress (up to one hit short), the ramp restarts. */
export function resetFeverRun(f: FeverState) {
  f.count = 0;
  f.until = 0;
  f.meter = Math.min(f.meter, FEVER.need - 1);
}

export function isFever(f: FeverState, now: number): boolean {
  return f.until > now;
}

/** Add fever points. Returns true when this call starts a Fever. */
export function addFever(f: FeverState, amount: number, now: number, durationMs: number = FEVER.durationMs): boolean {
  if (isFever(f, now)) return false;
  const need = feverNeed(f);
  f.meter = Math.min(need, f.meter + amount);
  if (f.meter < need) return false;
  f.meter = 0;
  f.count += 1;
  f.until = now + durationMs;
  return true;
}
