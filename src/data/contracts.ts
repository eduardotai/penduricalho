/**
 * Contracts: short rotating goals that pay Momentum (and, every few jobs, a
 * Golden Token). Pure data + rules; the store owns progress and payouts.
 */
export type ContractKind =
  | "hits"
  | "runHits"
  | "combo"
  | "perfects"
  | "specials"
  | "tokens"
  | "fevers"
  | "runs"
  | "maneuvers"
  | "pumps"
  | "machines";

export interface ContractDef {
  kind: ContractKind;
  /** Target at tier 0 and how much it grows per tier. */
  base: number;
  perTier: number;
  max: number;
  /** "best" contracts track a single-run high; "sum" ones accumulate. */
  mode: "sum" | "best";
  /** Payout weight: harder jobs pay more. */
  pay: number;
}

export const CONTRACTS: readonly ContractDef[] = [
  { kind: "hits", base: 40, perTier: 25, max: 600, mode: "sum", pay: 1 },
  { kind: "runHits", base: 15, perTier: 6, max: 120, mode: "best", pay: 1.2 },
  { kind: "combo", base: 8, perTier: 4, max: 80, mode: "best", pay: 1.3 },
  { kind: "perfects", base: 4, perTier: 2, max: 40, mode: "sum", pay: 1.2 },
  { kind: "specials", base: 4, perTier: 2, max: 50, mode: "sum", pay: 1 },
  { kind: "tokens", base: 5, perTier: 2, max: 40, mode: "sum", pay: 1 },
  { kind: "fevers", base: 1, perTier: 0.5, max: 10, mode: "sum", pay: 1.4 },
  { kind: "runs", base: 3, perTier: 1, max: 12, mode: "sum", pay: 0.9 },
  { kind: "maneuvers", base: 6, perTier: 4, max: 80, mode: "sum", pay: 1 },
  { kind: "pumps", base: 60, perTier: 20, max: 300, mode: "sum", pay: 0.8 },
  { kind: "machines", base: 3, perTier: 1, max: 15, mode: "sum", pay: 0.8 },
];

export const CONTRACT_MAP = new Map(CONTRACTS.map((c) => [c.kind, c]));

export interface Contract {
  id: number;
  kind: ContractKind;
  target: number;
  progress: number;
}

export const CONTRACT_TUNING = {
  slots: 3,
  /** Finished contracts per difficulty tier. */
  perTier: 4,
  /** Every Nth finished contract also pays a Golden Token. */
  goldenEvery: 5,
  minPay: 120,
  /** Payout is worth this many seconds of passive income… */
  cpsSeconds: 75,
  /** …plus this share of the best run. */
  bestRunShare: 0.35,
  swapCooldownMs: 60_000,
} as const;

export function contractTier(done: number): number {
  return Math.floor(Math.max(0, done) / CONTRACT_TUNING.perTier);
}

export function contractTarget(def: ContractDef, tier: number): number {
  return Math.min(def.max, Math.round(def.base + def.perTier * Math.max(0, tier)));
}

/** Roll a new contract whose kind isn't in `avoid`. */
export function rollContract(
  id: number,
  done: number,
  avoid: readonly ContractKind[],
  rand: () => number = Math.random
): Contract {
  const pool = CONTRACTS.filter((c) => !avoid.includes(c.kind));
  const list = pool.length ? pool : CONTRACTS;
  const def = list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
  return { id, kind: def.kind, target: contractTarget(def, contractTier(done)), progress: 0 };
}

/** First hand for a new player: things they'll do anyway while learning. */
export function starterContracts(): Contract[] {
  return (["hits", "perfects", "specials"] as const).map((kind, i) => ({
    id: i + 1,
    kind,
    target: contractTarget(CONTRACT_MAP.get(kind)!, 0),
    progress: 0,
  }));
}

export function contractPay(
  kind: ContractKind,
  income: { cps: number; bestRun: number; payMult?: number; globalMult: number }
): number {
  const T = CONTRACT_TUNING;
  const base = Math.max(
    T.minPay * income.globalMult,
    income.cps * T.cpsSeconds + income.bestRun * T.bestRunShare
  );
  return Math.round(base * (CONTRACT_MAP.get(kind)?.pay ?? 1) * (income.payMult ?? 1));
}

/** Contract after an event of `kind` worth `amount` (a run high for "best"). */
export function advanceContract(c: Contract, kind: ContractKind, amount: number): Contract {
  if (c.kind !== kind || c.progress >= c.target || amount <= 0) return c;
  const def = CONTRACT_MAP.get(kind)!;
  const raw = def.mode === "best" ? Math.max(c.progress, amount) : c.progress + amount;
  const progress = Math.min(c.target, raw);
  return progress === c.progress ? c : { ...c, progress };
}

/** Keep only well-formed contracts from a save and top the hand up. */
export function normalizeContracts(value: unknown, done: number): Contract[] {
  const out: Contract[] = [];
  if (Array.isArray(value)) {
    for (const v of value as Partial<Contract>[]) {
      if (!v || !CONTRACT_MAP.has(v.kind as ContractKind)) continue;
      if (!(typeof v.target === "number" && v.target > 0)) continue;
      if (out.some((c) => c.kind === v.kind)) continue;
      const progress = typeof v.progress === "number" && v.progress > 0 ? Math.min(v.progress, v.target) : 0;
      out.push({ id: out.length + 1, kind: v.kind as ContractKind, target: v.target, progress });
    }
  }
  if (out.length === 0 && done === 0) return starterContracts();
  while (out.length < CONTRACT_TUNING.slots) {
    out.push(rollContract(out.length + 1, done, out.map((c) => c.kind)));
  }
  return out.slice(0, CONTRACT_TUNING.slots);
}
