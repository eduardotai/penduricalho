import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Small UI preferences kept apart from the game save (own localStorage key),
 * so layout choices never touch the save schema or its migrations.
 */
export interface UiPrefs {
  /** Workshop panel open (right side on desktop, bottom on mobile). Collapsed by default. */
  workshopOpen: boolean;
  /** Player has opened the workshop at least once (stops the tab's attention pulse). */
  workshopSeen: boolean;
  /** Screen shake on big hits. */
  screenShake: boolean;
  /** Arc under the pivot that shows when a Pulse will be PERFECT. */
  timingGuide: boolean;
  /** Warm frame around the screen during Fever. */
  feverFrame: boolean;
  setPref: (key: "screenShake" | "timingGuide" | "feverFrame", on: boolean) => void;
  setWorkshopOpen: (open: boolean) => void;
  toggleWorkshop: () => void;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true
  );
}

export const UI_PREFS_KEY = "penduricalho-ui-prefs";

export const useUiPrefs = create<UiPrefs>()(
  persist(
    (set) => ({
      workshopOpen: false,
      workshopSeen: false,
      screenShake: !prefersReducedMotion(),
      timingGuide: true,
      feverFrame: true,
      setPref: (key, on) => set({ [key]: on }),
      setWorkshopOpen: (open) =>
        set((s) => ({ workshopOpen: open, workshopSeen: s.workshopSeen || open })),
      toggleWorkshop: () =>
        set((s) => ({ workshopOpen: !s.workshopOpen, workshopSeen: true })),
    }),
    {
      name: UI_PREFS_KEY,
      version: 1,
      partialize: (s) => ({
        workshopOpen: s.workshopOpen,
        workshopSeen: s.workshopSeen,
        screenShake: s.screenShake,
        timingGuide: s.timingGuide,
        feverFrame: s.feverFrame,
      }),
    }
  )
);
