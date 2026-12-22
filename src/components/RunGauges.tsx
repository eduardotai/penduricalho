import { useEffect, useRef } from "react";
import { useRunFx } from "../state/runFx";
import { useGameStore } from "../state/store";
import { useT } from "../i18n";

/** Pulse charges as pips; the one refilling shows how far along it is. */
export function PulsePips({ className = "" }: { className?: string }) {
  const charges = useRunFx((s) => Math.round(s.charges * 20) / 20);
  const max = useRunFx((s) => s.maxCharges);
  return (
    <span className={`flex gap-1 ${className}`} aria-hidden>
      {Array.from({ length: max }, (_, i) => {
        const fill = Math.max(0, Math.min(1, charges - i));
        return (
          <span key={i} className={`pip ${fill >= 1 ? "pip-full" : ""}`}>
            <span style={{ width: `${fill * 100}%` }} />
          </span>
        );
      })}
    </span>
  );
}

/** Fever bar: fills with hits, then burns down in real time while Fever lasts. */
function FeverBar() {
  const t = useT();
  const fever = useRunFx((s) => s.fever);
  const until = useRunFx((s) => s.feverUntil);
  const feverMs = useRunFx((s) => s.feverMs);
  const barRef = useRef<HTMLSpanElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const on = until > 0;

  useEffect(() => {
    if (!on) return;
    let raf = 0;
    const tick = () => {
      const left = Math.max(0, until - performance.now());
      if (barRef.current) barRef.current.style.width = `${(left / feverMs) * 100}%`;
      if (labelRef.current) labelRef.current.textContent = t.hud.feverOn(Math.ceil(left / 1000));
      if (left > 0) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [on, until, feverMs, t]);

  return (
    <div title={t.hud.feverTitle} data-testid="fever-gauge" data-on={on || undefined}>
      <div className={`silk flex text-[9px] ${on ? "!text-orange-300" : ""}`}>
        <span ref={labelRef} key={on ? "on" : "off"}>
          {on ? t.hud.feverOn(Math.ceil(feverMs / 1000)) : t.hud.fever}
        </span>
      </div>
      <div className={`meter mt-1 ${on ? "meter-fever" : ""}`}>
        <span
          ref={barRef}
          key={on ? "burn" : "fill"}
          style={{ width: `${fever * 100}%`, background: "linear-gradient(90deg, #f97316, #f43f5e)" }}
        />
      </div>
    </div>
  );
}

function RopeBar() {
  const t = useT();
  const durability = useRunFx((s) => s.durability);
  const isRunning = useGameStore((s) => s.isRunning);
  if (durability == null) return null;
  const left = isRunning ? durability : 1;
  const low = left < 0.25;
  return (
    <div title={t.hud.ropeTitle} data-testid="rope-gauge">
      <div className={`silk flex text-[9px] ${low && left > 0 ? "!text-rose-300" : ""}`}>{t.hud.rope}</div>
      <div className="meter mt-1">
        <span
          style={{
            width: `${left * 100}%`,
            background: low
              ? "linear-gradient(90deg, #e11d48, #fb7185)"
              : "linear-gradient(90deg, #059669, #6ee7b7)",
          }}
        />
      </div>
    </div>
  );
}

/** Fever and rope side by side, right above the Pulse button. */
export default function RunGauges() {
  return (
    <div className="grid grid-cols-2 gap-3 px-1">
      <FeverBar />
      <RopeBar />
    </div>
  );
}
