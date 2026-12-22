import { create } from "zustand";

/**
 * Transient bridge between the canvas (which owns the Pulse, Fever and rope
 * state) and the React HUD. Never saved. The canvas publishes a throttled
 * snapshot; buttons and keys ask for a Pulse by bumping `pulseSeq`.
 */
export interface RunFx {
  charges: number;
  maxCharges: number;
  /** 0..1 progress toward the next Fever. */
  fever: number;
  /** performance.now() time Fever ends (0 = not burning). */
  feverUntil: number;
  feverMs: number;
  /** 0..1 rope left; null for lines that don't wear. */
  durability: number | null;
  /** The rope has snapped: a Pulse now dashes the freed bob. */
  snapped: boolean;
  /** Current combo window in ms (buffs stretch it). */
  comboWindowMs: number;
  pulseSeq: number;
  requestPulse: () => void;
}

export const useRunFx = create<RunFx>((set) => ({
  charges: 3,
  maxCharges: 3,
  fever: 0,
  feverUntil: 0,
  feverMs: 8000,
  durability: 1,
  snapped: false,
  comboWindowMs: 1800,
  pulseSeq: 0,
  requestPulse: () => set((s) => ({ pulseSeq: s.pulseSeq + 1 })),
}));

type Snapshot = Omit<RunFx, "pulseSeq" | "requestPulse">;

const PUBLISH_MS = 80;
let lastPublish = -Infinity;

/** Publish at most every 80 ms, or at once when something discrete changed. */
export function publishRunFx(next: Snapshot, now: number) {
  const cur = useRunFx.getState();
  const discrete =
    Math.floor(next.charges + 1e-6) !== Math.floor(cur.charges + 1e-6) ||
    next.maxCharges !== cur.maxCharges ||
    next.feverUntil !== cur.feverUntil ||
    next.snapped !== cur.snapped;
  if (!discrete) {
    if (now - lastPublish < PUBLISH_MS) return;
    const same =
      Math.abs(next.charges - cur.charges) < 0.01 &&
      Math.abs(next.fever - cur.fever) < 0.005 &&
      next.comboWindowMs === cur.comboWindowMs &&
      (next.durability === cur.durability ||
        (next.durability != null &&
          cur.durability != null &&
          Math.abs(next.durability - cur.durability) < 0.004));
    if (same) return;
  }
  lastPublish = now;
  useRunFx.setState(next);
}
