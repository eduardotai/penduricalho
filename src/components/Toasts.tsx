import { useEffect, useState, type ReactNode } from "react";
import { Moon, ScrollText } from "lucide-react";
import { useGameStore } from "../state/store";
import type { ContractKind } from "../data/contracts";
import { useEquippedSite } from "../state/selectors";
import { playGameSound } from "../audio/soundMap";
import { useT } from "../i18n";
import { FormattedNumber } from "./FormattedNumber";
import { ContentIcon } from "./ui/icons";

type Toast =
  | { key: string; type: "achievement"; id: string }
  | { key: string; type: "contract"; kind: ContractKind; momentum: number; golden: boolean }
  | { key: string; type: "idle"; momentum: number; ms: number };

/** Compact human duration for the away span, e.g. "2h 13m", "45s". */
function humanizeDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  return `${s}s`;
}

/**
 * One queue for every top-of-screen notice, so simultaneous unlocks and
 * payouts wait their turn instead of replacing or covering each other.
 */
export default function Toasts({ workshopOpen = false }: { workshopOpen?: boolean }) {
  const t = useT();
  // Maps with a mechanic draw their gauge at the top centre; sit below it.
  const hasGauge = useEquippedSite().mechanic != null;
  const unlock = useGameStore((s) => s.lastAchievementUnlock);
  const pay = useGameStore((s) => s.lastContractPay);
  const idle = useGameStore((s) => s.lastIdleReport);
  const [queue, setQueue] = useState<Toast[]>([]);

  useEffect(() => {
    if (!unlock) return;
    setQueue((q) => [
      ...q,
      ...unlock.ids.map((id) => ({ key: `a:${id}`, type: "achievement" as const, id })),
    ]);
  }, [unlock?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pay) return;
    playGameSound("ui-buy");
    // A payout is the most immediate news: show it right after the current toast.
    setQueue((q) => {
      const t: Toast = { key: `c:${pay.seq}`, type: "contract", ...pay };
      return q.length ? [q[0], t, ...q.slice(1)] : [t];
    });
  }, [pay?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!idle) return;
    setQueue((q) => [
      ...q.filter((x) => x.type !== "idle"),
      { key: `i:${idle.seq}`, type: "idle", momentum: idle.momentum, ms: idle.ms },
    ]);
  }, [idle?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = queue[0];
  const crowded = queue.length > 2;
  useEffect(() => {
    if (!current) return;
    const ms = crowded ? 1500 : current.type === "idle" ? 5000 : 3400;
    const id = window.setTimeout(() => setQueue((q) => q.slice(1)), ms);
    return () => window.clearTimeout(id);
  }, [current?.key, crowded]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!current) return null;

  let icon: ReactNode;
  let title: string;
  let body: ReactNode;
  let tone = "border-amber-300/60";
  if (current.type === "achievement") {
    const names = t.achievements as unknown as Record<string, { name?: string }>;
    icon = <ContentIcon kind="achievement" id={current.id} size={22} />;
    title = t.achievements.toastTitle;
    body = <span className="text-amber-100">{names[current.id]?.name ?? current.id}</span>;
  } else if (current.type === "contract") {
    icon = <ScrollText size={20} strokeWidth={1.75} />;
    title = t.contracts.done;
    tone = "border-brand-400/60";
    body = (
      <span className="text-brand-200">
        <FormattedNumber value={current.momentum} prefix="+" />
        {current.golden && <span className="ml-2 text-xs text-yellow-300">{t.contracts.goldenPaid}</span>}
      </span>
    );
  } else {
    icon = <Moon size={20} strokeWidth={1.75} />;
    title = t.idle.whileAway;
    tone = "";
    body = (
      <span className="text-brand-200">
        <FormattedNumber value={current.momentum} prefix="+" />{" "}
        <span className="text-xs font-semibold normal-case text-slate-400">
          {t.idle.overIdle(humanizeDuration(current.ms))}
        </span>
      </span>
    );
  }

  return (
    // Phones: under the HUD cards. Open workshop: below the combo and contracts
    // cards, which slide left into the usual spot.
    <div
      className={`pointer-events-none absolute inset-x-0 top-60 z-40 flex justify-center px-3 pt-[max(0.75rem,env(safe-area-inset-top))] ${
        workshopOpen
          ? "md:left-[19rem] md:right-[19.5rem] md:top-48"
          : hasGauge
            ? "md:top-14"
            : "md:top-3"
      }`}
    >
      <div
        key={current.key}
        role="status"
        className={`plate toast-drop pointer-events-auto flex items-center gap-2 py-1 pl-1.5 pr-3 sm:gap-3 sm:py-2 sm:pl-2 sm:pr-5 ${tone}`}
      >
        <div className="well flex h-9 w-9 shrink-0 items-center justify-center text-amber-300" aria-hidden>
          {icon}
        </div>
        <div>
          <div className="silk text-[9px]">{title}</div>
          <div className="font-display text-sm font-extrabold sm:text-base uppercase tracking-wide">{body}</div>
        </div>
      </div>
    </div>
  );
}
