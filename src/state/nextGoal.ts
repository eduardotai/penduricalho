import { ATTACHMENTS } from "../data/attachments";
import { PENDULUMS } from "../data/pendulums";
import { SITES } from "../data/sites";
import { meetsUnlock } from "../game/clickerEconomy";
import type { GameState } from "./store";

export type GoalCategory = "pendulum" | "attachment" | "site";

export interface NextGoal {
  category: GoalCategory;
  id: string;
  name: string;
  cost: number;
}

type GoalInput = Pick<GameState, "momentum" | "owned" | "stats">;

/**
 * Gear to aim for next: how many unowned bobs, ropes and sites the player can
 * buy right now, and the cheapest unlocked one they can't afford yet.
 */
export function shopGoals(s: GoalInput): { affordable: number; next: NextGoal | null } {
  let affordable = 0;
  let next: NextGoal | null = null;
  const scan = (
    category: GoalCategory,
    list: readonly { id: string; name: string; cost: number; unlock?: Parameters<typeof meetsUnlock>[0] }[],
    owned: readonly string[]
  ) => {
    for (const item of list) {
      if (item.cost <= 0 || owned.includes(item.id) || !meetsUnlock(item.unlock, s.stats)) continue;
      if (item.cost <= s.momentum) affordable += 1;
      else if (!next || item.cost < next.cost) {
        next = { category, id: item.id, name: item.name, cost: item.cost };
      }
    }
  };
  scan("pendulum", PENDULUMS, s.owned.pendulums);
  scan("attachment", ATTACHMENTS, s.owned.attachments);
  scan("site", SITES, s.owned.sites);
  return { affordable, next };
}
