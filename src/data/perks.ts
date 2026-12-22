/**
 * Cog perks: permanent upgrades bought with prestige Cogs. Spending a Cog never
 * lowers the income bonus (that counts every Cog ever earned), so the only
 * choice is which perk comes first. Pure data; nothing here resets.
 */
export type PerkId =
  | "head-start"
  | "extra-charge"
  | "steady-hand"
  | "orb-luck"
  | "long-fever"
  | "braided-core"
  | "auto-pulse"
  | "fine-print"
  | "night-shift"
  | "golden-gears";

export interface PerkDef {
  id: PerkId;
  name: { en: string; pt: string };
  /** What one level does. */
  description: { en: string; pt: string };
  /** Cog price of each level; its length is the max level. */
  costs: readonly number[];
}

export const PERKS: readonly PerkDef[] = [
  {
    id: "head-start",
    name: { en: "Head Start", pt: "Largada na Frente" },
    description: {
      en: "Begin every new workshop with Momentum in the bank: 2K, 50K, then 1M.",
      pt: "Comece cada oficina nova com Momentum guardado: 2 mil, 50 mil e depois 1 milhão.",
    },
    costs: [1, 6, 25],
  },
  {
    id: "night-shift",
    name: { en: "Night Shift", pt: "Turno da Noite" },
    description: { en: "Machines earn +20%.", pt: "As máquinas rendem +20%." },
    costs: [1, 3, 8, 18, 40],
  },
  {
    id: "steady-hand",
    name: { en: "Steady Hand", pt: "Mão Firme" },
    description: { en: "The PERFECT Pulse window is 20% wider.", pt: "A janela do Pulso PERFEITO fica 20% maior." },
    costs: [2, 5, 12],
  },
  {
    id: "orb-luck",
    name: { en: "Glassblower", pt: "Soprador de Vidro" },
    description: { en: "+25% special orbs.", pt: "+25% de orbes especiais." },
    costs: [2, 5, 12, 25],
  },
  {
    id: "braided-core",
    name: { en: "Braided Core", pt: "Alma Trançada" },
    description: { en: "Ropes wear 8% slower.", pt: "As cordas desgastam 8% mais devagar." },
    costs: [2, 5, 12, 25],
  },
  {
    id: "extra-charge",
    name: { en: "Spare Capacitor", pt: "Capacitor Reserva" },
    description: { en: "+1 Pulse charge.", pt: "+1 carga de Pulso." },
    costs: [3, 12],
  },
  {
    id: "long-fever",
    name: { en: "Slow Burn", pt: "Fogo Lento" },
    description: { en: "Fever lasts 2s longer.", pt: "A Febre dura 2s a mais." },
    costs: [3, 8, 18],
  },
  {
    id: "fine-print",
    name: { en: "Fine Print", pt: "Letras Miúdas" },
    description: { en: "Contracts pay +50%.", pt: "Os contratos pagam +50%." },
    costs: [2, 7, 16],
  },
  {
    id: "golden-gears",
    name: { en: "Golden Gears", pt: "Engrenagens de Ouro" },
    description: { en: "Golden Token bonus lasts 2s longer.", pt: "O bônus da Ficha Dourada dura 2s a mais." },
    costs: [3, 9, 20],
  },
  {
    id: "auto-pulse",
    name: { en: "Servo Metronome", pt: "Metrônomo Servo" },
    description: {
      en: "With Auto-Run on, stored Pulses fire by themselves, always on the PERFECT.",
      pt: "Com o modo automático ligado, os Pulsos disparam sozinhos, sempre no PERFEITO.",
    },
    costs: [5],
  },
];

export const PERK_MAP = new Map<PerkId, PerkDef>(PERKS.map((p) => [p.id, p]));

export type PerkLevels = Partial<Record<PerkId, number>>;

export function perkLevel(levels: PerkLevels | undefined, id: PerkId): number {
  const max = PERK_MAP.get(id)?.costs.length ?? 0;
  const v = levels?.[id];
  return typeof v === "number" && v > 0 ? Math.min(max, Math.floor(v)) : 0;
}

/** Price of the next level, or null when maxed. */
export function nextPerkCost(levels: PerkLevels | undefined, id: PerkId): number | null {
  return PERK_MAP.get(id)?.costs[perkLevel(levels, id)] ?? null;
}

export function cogsSpent(levels: PerkLevels | undefined): number {
  let sum = 0;
  for (const p of PERKS) for (let i = 0; i < perkLevel(levels, p.id); i++) sum += p.costs[i];
  return sum;
}

export function cogsAvailable(cogs: number, levels: PerkLevels | undefined): number {
  return Math.max(0, Math.floor(cogs) - cogsSpent(levels));
}

const HEAD_START = [0, 2_000, 50_000, 1_000_000];

export interface PerkEffects {
  startMomentum: number;
  cpsMult: number;
  perfectWindowMult: number;
  orbMult: number;
  drainMult: number;
  bonusCharges: number;
  feverBonusMs: number;
  contractPayMult: number;
  goldenBonusMs: number;
  autoPulse: boolean;
}

export function perkEffects(levels: PerkLevels | undefined): PerkEffects {
  const l = (id: PerkId) => perkLevel(levels, id);
  return {
    startMomentum: HEAD_START[l("head-start")],
    cpsMult: 1 + 0.2 * l("night-shift"),
    perfectWindowMult: 1 + 0.2 * l("steady-hand"),
    orbMult: 1 + 0.25 * l("orb-luck"),
    drainMult: 1 - 0.08 * l("braided-core"),
    bonusCharges: l("extra-charge"),
    feverBonusMs: 2000 * l("long-fever"),
    contractPayMult: 1 + 0.5 * l("fine-print"),
    goldenBonusMs: 2000 * l("golden-gears"),
    autoPulse: l("auto-pulse") > 0,
  };
}

/** Known perks with valid levels only (save hygiene). */
export function normalizePerks(value: unknown): PerkLevels {
  const out: PerkLevels = {};
  if (value && typeof value === "object") {
    for (const p of PERKS) {
      const lvl = perkLevel(value as PerkLevels, p.id);
      if (lvl > 0) out[p.id] = lvl;
    }
  }
  return out;
}
