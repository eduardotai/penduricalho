// Coalesced localStorage writer for the game save.
//
// Zustand's `persist` serialises and writes the whole save on every `set()`.
// The frame loop, the 100 ms workshop tick and every hit all call `set()`, so
// that was hundreds of multi-KB JSON writes per second. This storage keeps only
// the latest snapshot and writes it at most once per SAVE_INTERVAL_MS, plus
// immediately whenever the page is hidden or closing.
import type { PersistStorage, StorageValue } from "zustand/middleware";

export const SAVE_INTERVAL_MS = 1000;

export interface SaveStorage<S> extends PersistStorage<S> {
  /** Write any pending snapshot now. */
  flush: () => void;
  /**
   * Drop pending snapshots and ignore all later ones. Used right before a
   * reload that must load a save written by something else (backup restore,
   * cloud restore), so the outgoing page can't overwrite it.
   */
  suspend: () => void;
}

export interface SaveStorageDeps {
  storage: () => Storage;
  /** True when writes must not be deferred (no timers, or page going away). */
  immediate: () => boolean;
  schedule: (fn: () => void, ms: number) => void;
}

export function createSaveStorage<S>(deps: SaveStorageDeps): SaveStorage<S> {
  let pending: { name: string; value: StorageValue<S> } | null = null;
  let scheduled = false;
  let suspended = false;

  function flush() {
    if (!pending || suspended) return;
    const { name, value } = pending;
    pending = null;
    try {
      deps.storage().setItem(name, JSON.stringify(value));
    } catch (err) {
      // Quota / blocked storage: keep playing, retry with the next change.
      console.warn("[save] could not write the save:", err);
    }
  }

  return {
    getItem(name) {
      flush();
      const raw = deps.storage().getItem(name);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as StorageValue<S>;
      } catch {
        return null;
      }
    },
    setItem(name, value) {
      if (suspended) return;
      pending = { name, value };
      if (deps.immediate()) {
        flush();
        return;
      }
      if (scheduled) return;
      scheduled = true;
      deps.schedule(() => {
        scheduled = false;
        flush();
      }, SAVE_INTERVAL_MS);
    },
    removeItem(name) {
      pending = null;
      deps.storage().removeItem(name);
    },
    flush,
    suspend() {
      pending = null;
      suspended = true;
    },
  };
}

const isBrowser = typeof window !== "undefined" && typeof document !== "undefined";
let closing = false;

/** The game save's storage (synchronous outside a browser, e.g. in tests). */
export const gameSaveStorage = createSaveStorage<unknown>({
  storage: () => localStorage,
  immediate: () => !isBrowser || closing || document.visibilityState === "hidden",
  schedule: (fn, ms) => void setTimeout(fn, ms),
});

if (isBrowser) {
  // Registered when the store module loads, before cloudSave's own listeners,
  // so the cloud upload on hide always reads the final state.
  window.addEventListener("pagehide", () => {
    closing = true;
    gameSaveStorage.flush();
  });
  window.addEventListener("pageshow", () => {
    closing = false;
  });
  window.addEventListener("beforeunload", () => gameSaveStorage.flush());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") gameSaveStorage.flush();
  });
}
