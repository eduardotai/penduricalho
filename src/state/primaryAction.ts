import { useGameStore } from "./store";
import { useRunFx } from "./runFx";

/** Space, the big button and a tap on the field all do this: Pulse a live swing, or launch a new one. */
export function primaryAction() {
  const s = useGameStore.getState();
  if (s.isRunning && !s.runStalled) useRunFx.getState().requestPulse();
  else s.startRun();
}
