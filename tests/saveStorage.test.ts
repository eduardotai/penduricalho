import "./memoryStorage";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSaveStorage } from "../src/state/saveStorage";
import { SAVE_STORAGE_KEY, exportSaveString, importSaveString } from "../src/state/saveTransfer";
import { useGameStore } from "../src/state/store";

function harness() {
  const writes: string[] = [];
  const data = new Map<string, string>();
  const timers: (() => void)[] = [];
  let immediate = false;
  const s = createSaveStorage<{ n: number }>({
    storage: () =>
      ({
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => {
          writes.push(v);
          data.set(k, v);
        },
        removeItem: (k: string) => void data.delete(k),
      }) as unknown as Storage,
    immediate: () => immediate,
    schedule: (fn) => void timers.push(fn),
  });
  return { s, writes, data, timers, setImmediate: (v: boolean) => (immediate = v) };
}

test("a burst of saves becomes one write, holding the latest state", () => {
  const h = harness();
  for (let n = 0; n < 300; n++) h.s.setItem("k", { state: { n }, version: 1 });
  assert.equal(h.writes.length, 0);
  assert.equal(h.timers.length, 1);
  h.timers[0]();
  assert.equal(h.writes.length, 1);
  assert.equal(JSON.parse(h.writes[0]).state.n, 299);
});

test("flush, reads and a closing page never lose the pending save", () => {
  const h = harness();
  h.s.setItem("k", { state: { n: 1 }, version: 1 });
  h.s.flush();
  assert.equal(h.writes.length, 1);
  h.s.setItem("k", { state: { n: 2 }, version: 1 });
  assert.equal((h.s.getItem("k") as { state: { n: number } }).state.n, 2);
  h.setImmediate(true);
  h.s.setItem("k", { state: { n: 3 }, version: 1 });
  assert.equal(JSON.parse(h.data.get("k")!).state.n, 3);
});

test("a corrupt save reads as no save instead of throwing", () => {
  const h = harness();
  h.data.set("k", "{oops");
  assert.equal(h.s.getItem("k"), null);
});

test("suspend drops pending and later writes", () => {
  const h = harness();
  h.s.setItem("k", { state: { n: 1 }, version: 1 });
  h.s.suspend();
  h.timers[0]();
  h.s.setItem("k", { state: { n: 2 }, version: 1 });
  h.s.flush();
  assert.equal(h.writes.length, 0);
});

test("an imported backup is not overwritten by the game still running", () => {
  useGameStore.setState({ momentum: 777 });
  const backup = exportSaveString();
  useGameStore.setState({ momentum: 5 });
  assert.deepEqual(importSaveString(backup), { ok: true });
  useGameStore.getState().addMomentum(10);
  assert.equal(JSON.parse(localStorage.getItem(SAVE_STORAGE_KEY)!).state.momentum, 777);
});
