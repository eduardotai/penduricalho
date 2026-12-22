import { useEffect, useState } from "react";
import { RefreshCw, ScrollText } from "lucide-react";
import { useGameStore } from "../state/store";
import { CONTRACT_TUNING, contractPay } from "../data/contracts";
import { perkEffects } from "../data/perks";
import { globalIncomeMult } from "../game/prestige";
import { playUiClick } from "../audio/soundMap";
import { FormattedNumberInline } from "./FormattedNumber";
import { useT } from "../i18n";

/** The three open contracts: goal, progress, payout, and a swap key on a cooldown. */
export default function Contracts({ className = "" }: { className?: string }) {
  const t = useT();
  const contracts = useGameStore((s) => s.contracts);
  const done = useGameStore((s) => s.contractsDone);
  const swapAt = useGameStore((s) => s.contractSwapAt);
  const swapContract = useGameStore((s) => s.swapContract);
  const cps = useGameStore((s) => s.cachedTotalCps);
  const bestRun = useGameStore((s) => s.bestRunMomentum);
  const payMult = useGameStore((s) => perkEffects(s.perks).contractPayMult);
  const globalMult = useGameStore((s) => globalIncomeMult(s));
  const [now, setNow] = useState(() => Date.now());

  const waiting = swapAt > now;
  useEffect(() => {
    if (swapAt <= Date.now()) return;
    setNow(Date.now());
    const id = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= swapAt) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [swapAt]);

  const toGolden = CONTRACT_TUNING.goldenEvery - (done % CONTRACT_TUNING.goldenEvery);
  const waitSec = Math.max(1, Math.ceil((swapAt - now) / 1000));

  return (
    <section className={`plate pointer-events-auto px-3 py-2.5 ${className}`} data-testid="contracts" aria-label={t.contracts.title}>
      <div className="silk flex items-center gap-1.5 text-[9px]">
        <ScrollText size={12} strokeWidth={2} aria-hidden />
        {t.contracts.title}
        <span className={`ml-auto normal-case tracking-normal ${toGolden === 1 ? "text-yellow-300" : "text-slate-500"}`}>
          {t.contracts.golden(toGolden)}
        </span>
      </div>
      <ul className="mt-1.5 space-y-1.5">
        {contracts.map((c) => (
          <li key={c.id} className="toast-pop">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-200" title={t.contracts.goal[c.kind](c.target)}>
                {t.contracts.goal[c.kind](c.target)}
              </span>
              <span className="shrink-0 font-mono text-[10px] font-bold text-brand-300">
                +<FormattedNumberInline
                  interactive={false}
                  value={contractPay(c.kind, { cps, bestRun, payMult, globalMult })}
                />
              </span>
              <button
                type="button"
                disabled={waiting}
                onClick={() => {
                  if (swapContract(c.id, Date.now())) playUiClick();
                }}
                aria-label={t.contracts.swap}
                title={waiting ? t.contracts.swapWait(waitSec) : t.contracts.swap}
                className="-mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-500 enabled:hover:bg-slate-800 enabled:hover:text-slate-200 disabled:opacity-30"
              >
                <RefreshCw size={11} strokeWidth={2.25} aria-hidden />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <div className="meter h-1 flex-1">
                <span className="transition-[width] duration-200" style={{ width: `${(c.progress / c.target) * 100}%` }} />
              </div>
              <span className="shrink-0 font-mono text-[9px] tabular-nums text-slate-500">
                {Math.floor(c.progress)}/{c.target}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
