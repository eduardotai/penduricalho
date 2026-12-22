import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ActiveModifier, ItemKind, PersistentBonus, Stats, UnlockGate } from "../types";
import {
  STARTER_PENDULUM_ID,
  PENDULUM_MAP,
} from "../data/pendulums";
import {
  STARTER_ATTACHMENT_ID,
  ATTACHMENT_MAP,
} from "../data/attachments";
import { STARTER_SITE_ID, SITE_MAP } from "../data/sites";
import { STARTER_SKIN_ID, SKIN_MAP } from "../data/bobSkins";
import { STARTER_SHAPE_ID, SHAPE_MAP } from "../data/bobShapes";
import { MODIFIER_MAP } from "../data/modifiers";
import { DEFAULT_THEME_ID, THEME_MAP } from "../data/themes";
import { GLOBAL_UPGRADE_MAP } from "../data/globalUpgrades";
import {
  allTimeMomentum,
  canPrestige,
  globalIncomeMult,
  prestigeGain,
} from "../game/prestige";
import {
  cappedAdditiveDuration,
  sumPersistentRemainingMs,
} from "../game/modifiers";
import {
  DEFAULT_AUDIO_SETTINGS,
  type AudioSettingsSnapshot,
} from "../audio/types";
import {
  ANCHOR,
  CAMERA_PAN_X_DEFAULT,
  CAMERA_PAN_Y_DEFAULT,
  CAMERA_ZOOM_DEFAULT,
} from "../game/worldConstants";
import { DEFAULT_LANG, type Lang } from "../i18n/lang";
import {
  ACHIEVEMENTS,
  getAllAchievementProgress,
} from "../data/achievements";
import { bulkLevelUpCost } from "../game/levels";
import { gameSaveStorage } from "./saveStorage";
import {
  cogsAvailable,
  nextPerkCost,
  normalizePerks,
  perkEffects,
  type PerkId,
  type PerkLevels,
} from "../data/perks";
import {
  CONTRACT_TUNING,
  advanceContract,
  contractPay,
  normalizeContracts,
  rollContract,
  starterContracts,
  type Contract,
  type ContractKind,
} from "../data/contracts";
import { GENERATORS, GENERATOR_MAP } from "../data/generators";
import {
  CLICK_UPGRADE_MAP,
  CLICK_UPGRADE_EFFECTS,
} from "../data/clickUpgrades";
import {
  CLICKER_TUNING,
  bulkGeneratorCost,
  clickUpgradeCost,
  clickUpgradeMultFromLevels,
  computeClickGain,
  computeRunBurstMult,
  computeTotalCps,
  maxAffordableGenerators,
  meetsUnlock,
  workshopSynergyMult,
} from "../game/clickerEconomy";

interface Owned {
  pendulums: string[];
  attachments: string[];
  sites: string[];
  skins: string[];
  shapes: string[];
}

interface Equipped {
  pendulumId: string;
  attachmentId: string;
  siteId: string;
  skinId: string;
  shapeId: string;
}

interface ComboState {
  count: number;
  lastHitAt: number;
}

/** What happened during the live run (reset at launch, never persisted). */
export interface RunStats {
  hits: number;
  bestCombo: number;
  perfects: number;
  specials: number;
  fevers: number;
}

const emptyRunStats: RunStats = { hits: 0, bestCombo: 0, perfects: 0, specials: 0, fevers: 0 };

/** Report card of the run that just ended (transient; `seq` re-triggers it). */
export interface RunReport extends RunStats {
  momentum: number;
  isBest: boolean;
  seq: number;
}

interface ClickComboState {
  count: number;
  lastClickAt: number;
}

export interface GameState {
  momentum: number;
  stats: Stats;
  owned: Owned;
  equipped: Equipped;
  activeModifiers: ActiveModifier[];
  // Bonuses earned from multiplier-circle drops (regular tokens) and from
  // spent Golden Tokens that persist across runs. Each entry has an
  // expiresAt timestamp; the same defId can appear multiple times so
  // identical pickups stack instead of refreshing.
  persistentBonuses: PersistentBonus[];
  combo: ComboState;
  worldVersion: number;
  isRunning: boolean;
  runStartId: number;
  runMomentum: number;
  totalRuns: number;
  bestRunMomentum: number;
  // True once the current run has decelerated enough that the pendulum can no
  // longer realistically reach a hit zone. Stays true while !isRunning so the
  // "Run Again" button is always clickable between runs.
  runStalled: boolean;
  // Extra duration (in ms) added to the Golden Token's bonus modifier when
  // collected. Grindable via future meta-upgrades — the field is persisted so
  // those upgrades can compound across runs.
  goldenTokenBonusMs: number;
  // Total Golden Tokens the player has ever caught. Surfaced in the HUD and
  // can later gate meta-upgrades.
  totalGoldenTokens: number;
  // Golden Tokens the player has caught but not yet spent. The Use Token
  // button decrements this and triggers a mid-run re-launch + bonus modifier.
  // Persisted so a token survives a page reload.
  pendingGoldenTokens: number;
  // Monotonic counter bumped each time spendGoldenToken() actually consumes a
  // token. The canvas effect watches this (React-side) to know when to fire
  // the physical re-launch on the live pendulum. Not persisted.
  goldenTokenConsumeEpoch: number;
  // True when the current run was launched via the "Run Again" button and won
  // the 70% lucky roll: the first hit-zone strike of the run will be forced
  // to drop a token, regardless of that zone's normal modifierChance. The
  // canvas consumes (and clears) this flag the first time a real bob lands a
  // zone hit. Transient — never persisted, always cleared on reset.
  guaranteedFirstDrop: boolean;
  // True when the current run was launched via "Run Again" and won the 40%
  // buff roll: the first token dropped from a multiplier circle this run is
  // forced to be a beneficial buff. Consumed by the canvas the first time a
  // token actually spawns. Transient — never persisted, always cleared on reset.
  guaranteedFirstBuff: boolean;
  cameraZoom: number;
  cameraPanX: number;
  cameraPanY: number;
  audio: AudioSettingsSnapshot;
  autoRun: boolean;
  autoToken: boolean;
  // Active UI language. Persisted so the player's choice survives reloads.
  language: Lang;
  // Whether the player has dismissed the first-time "How to Play" tutorial.
  // Persisted so it only auto-opens once; it stays reopenable from the controls.
  tutorialSeen: boolean;

  // -------------------------------------------------------------------------
  // Achievements (Cookie Clicker style)
  // -------------------------------------------------------------------------
  /** id -> unlockedAt timestamp (ms since epoch). Only entries that are unlocked. */
  unlockedAchievements: Record<string, number>;
  /** Lifetime Golden Tokens that have been *spent* (not just caught). Powers feat achievements. */
  totalGoldenSpent: number;
  /** Times the player has successfully fed a bob into the Black Hole singularity. */
  blackHoleCaptures: number;
  /**
   * Transient driver for the achievement toast (like lastIdleReport).
   * `seq` bumps to force React re-render / show animation even if same id re-unlocked (rare).
   */
  lastAchievementUnlock: { id: string; ids: string[]; seq: number } | null;

  // -------------------------------------------------------------------------
  // Per-item levels (Cookie Clicker–style grind loop)
  // -------------------------------------------------------------------------
  /**
   * itemId -> number of level-ups purchased (0 by default). Bobs and ropes
   * share this map since item ids are globally unique. The level boosts that
   * item's score multiplier only while it's equipped (see game/levels.ts).
   */
  itemLevels: Record<string, number>;
  // --- Idle / background accrual ---------------------------------------------
  // Smoothed Momentum-per-second earned during live foreground play (an EMA fed
  // by the idle engine). Drives how much the pendulum "earns" while the tab is
  // hidden or the page is closed. Persisted so the rate survives a reload.
  idleRatePerSec: number;
  // Wall-clock (Date.now) timestamp the idle engine last reconciled. The gap
  // between this and "now" on the next reconcile is the time to credit (capped
  // only by reality — earnings are uncapped per the chosen design). Persisted
  // so offline progress can be granted across full page reloads.
  lastActiveAt: number;
  // Transient one-shot payload for the "while you were away" toast. Never
  // persisted; `seq` bumps each time so the UI can re-trigger the banner.
  lastIdleReport: { momentum: number; ms: number; seq: number } | null;

  // --- Workshop (Path A clicker) ---------------------------------------------
  generatorCounts: Record<string, number>;
  clickUpgradeLevels: Record<string, number>;
  baseClickPower: number;
  clickCombo: ClickComboState;
  runCharge: number;
  cachedTotalCps: number;
  /** EMA of arena (physics run) earnings per second for offline with auto-run. */
  arenaIdleRatePerSec: number;
  /** Active run burst from consumed run charge (transient). */
  activeRunBurstMult: number;
  /** Synergy from workshop CPS applied during current run (transient). */
  activeWorkshopSynergyMult: number;
  /** Arc Surge end timestamp (0 = inactive). */
  arcSurgeUntil: number;
  arcSurgeMult: number;
  lastArcSurgeSeq: number;
  totalArcSurges: number;
  /** Bumped each cookie bob click; GameCanvas applies physics kick. */
  /** Transient: last workshop pump gain (shown briefly on the Pump button). */
  lastCookieGain: number;
  /** Shop themes (v24). `themeId` is the equipped one; always owned. */
  ownedThemes: string[];
  themeId: string;
  /** Prestige (v25): permanent cogs held, resets done, Momentum earned before the last reset. */
  prestigeCogs: number;
  prestigeCount: number;
  prestigeLifetimeMomentum: number;
  /** Global income upgrades owned this cycle (v26); reset by prestige. */
  globalUpgrades: string[];
  /** Cog perks (v27): permanent, survive prestige. */
  perks: PerkLevels;
  /** Contracts (v27): the live hand, how many were ever finished, next free swap. */
  contracts: Contract[];
  contractsDone: number;
  contractSwapAt: number;
  /** Lifetime counters (v27), kept through prestige. */
  totalPerfects: number;
  totalSpecials: number;
  totalFevers: number;
  /** Transient: the live run's tally, the last run's report card, last payout. */
  runStats: RunStats;
  lastRunReport: RunReport | null;
  lastContractPay: { kind: ContractKind; momentum: number; golden: boolean; seq: number } | null;

  /** `countsForRun: false` keeps income that isn't from the arena out of the run tally. */
  addMomentum: (n: number, countsForRun?: boolean) => void;
  /** Report gameplay progress: lifetime counters, run stats and contracts. */
  track: (kind: ContractKind, amount?: number) => void;
  /** Trade one contract for a new one (cooldown-limited). */
  swapContract: (id: number, now: number) => boolean;
  buyPerk: (id: PerkId) => boolean;
  /** Add combo stacks outright (Star orbs) and restart the combo timer. */
  boostCombo: (stacks: number, now: number) => void;
  /** Restart the combo timer without a hit (PERFECT pulses). */
  refreshCombo: (now: number) => void;
  registerClick: (now: number) => number;
  /** Workshop pump / click (Plan C): dedicated button in WorkshopPanel is the primary active earner.
   *  Pure workshop action. No canvas coupling, no auto-arming of runs.
   */
  cookiePump: () => number;
  /** Buy `count` copies (all or nothing), or as many as affordable with "max". */
  buyGenerator: (id: string, count?: number | "max") => boolean;
  buyClickUpgrade: (id: string) => boolean;
  recomputeWorkshop: () => void;
  decayClickCombo: (now: number) => void;
  startArcSurge: (now: number) => void;
  setArenaIdleRate: (ratePerSec: number) => void;
  syncIdleRateFromWorkshop: () => void;
  /** `comboWindowMs` defaults to COMBO_DECAY_MS (Combo Lock widens it). */
  registerHit: (points: number, now: number, comboWindowMs?: number) => void;
  registerSwing: () => void;
  spend: (n: number) => boolean;
  buy: (kind: ItemKind, id: string) => boolean;
  buyTheme: (id: string) => boolean;
  equipTheme: (id: string) => void;
  /**
   * Prestige reset. Converts all-time Momentum into permanent cogs and resets
   * the economy (see PRESTIGE_RESETS in the store). Returns cogs gained, or 0
   * (and changes nothing) if not allowed or a run is live.
   */
  prestige: () => number;
  buyGlobalUpgrade: (id: string) => boolean;
  // Spend Momentum to add `count` levels (default 1) to an owned bob or rope.
  // All-or-nothing: returns false if the item isn't owned or the player can't
  // afford the full batch.
  levelUp: (kind: "pendulum" | "attachment", id: string, count?: number) => boolean;
  equip: (kind: ItemKind, id: string) => void;
  pushModifier: (defId: string, now: number, addMs?: number) => void;
  // Stack one cross-run bonus for the given modifier defId. Each layer lasts
  // the modifier's durationMs (or an explicit override). Multiple calls for
  // the same defId stack — they do NOT refresh — so chained pickups compound.
  // Total stacked time per defId is capped at MODIFIER_DURATION_CAP_MS.
  addPersistentBonus: (defId: string, now: number, durationMs?: number) => void;
  expireModifiers: (now: number) => void;
  decayCombo: (now: number, decayMs: number) => void;
  startRun: () => void;
  // Player-initiated emergency reset: closes the current run immediately
  // (even before stall detection) and stops, clearing all timed modifiers,
  // persistent bonus stacks, and spawned tokens. Does NOT auto-launch — the
  // player starts the next run themselves via the launch button.
  hardEndRun: () => void;
  endRun: () => void;
  markRunStalled: () => void;
  // Called by the canvas when a Golden Token is physically picked up. Adds
  // one to the ready charge slot — the player still has to spend it.
  claimGoldenToken: () => void;
  // Player-initiated. Decrements pendingGoldenTokens and bumps the consume
  // epoch so the canvas applies a fresh impulse + bonus modifier. No-op if
  // the player has no charges or there's no live run to boost.
  spendGoldenToken: () => boolean;
  grantGoldenTokenBonus: (ms: number) => void;
  // Returns true exactly once per qualifying run, on the first call after a
  // successful "Run Again" lucky roll. Clears the flag as a side effect so
  // subsequent hits this run roll modifierChance normally. The canvas calls
  // this from scoreZoneHit on each real-bob zone strike.
  consumeFirstDropGuarantee: () => boolean;
  // Like consumeFirstDropGuarantee but for the guaranteed-buff roll. Returns
  // true exactly once per qualifying run, on the first call after a successful
  // "Run Again" buff roll, and clears the flag. The canvas calls this when the
  // first token actually drops so it can force that token to be a buff.
  consumeFirstBuffGuarantee: () => boolean;
  setCameraZoom: (zoom: number) => void;
  adjustCameraZoom: (factor: number) => void;
  // Zoom by `factor` while keeping the world point under a focal screen point
  // fixed (pinch-to-zoom toward the fingers). focalU/focalV are the focal point
  // in virtual/world-cover units: (screenCssPx - view.fit) / view.coverScale.
  zoomAtScreenPoint: (factor: number, focalU: number, focalV: number) => void;
  panCamera: (screenDx: number, screenDy: number) => void;
  resetCameraPan: () => void;
  resetDisplaySettings: () => void;
  toggleAutoRun: () => void;
  toggleAutoToken: () => void;
  setLanguage: (lang: Lang) => void;
  // Marks the first-time tutorial as seen so it stops auto-opening.
  dismissTutorial: () => void;

  // --- Achievements --------------------------------------------------------
  /** Idempotent. Sets the timestamp if not already present and bumps the toast seq. */
  unlockAchievement: (id: string) => void;
  /**
   * Scans every achievement def against current stats/owned/counters.
   * Unlocks any that are now met but weren't before (batched, triggers toasts).
   * Safe to call frequently — very cheap.
   */
  checkAchievements: () => void;
  /** Increment the spent counter + auto-check (called from spendGoldenToken success). */
  recordGoldenSpend: () => void;
  /** Increment capture counter + auto-check. Called from GameCanvas on successful black-hole feed. */
  recordBlackHoleCapture: () => void;

  setAudioMasterVolume: (volume: number) => void;
  setAudioSfxVolume: (volume: number) => void;
  setAudioUiVolume: (volume: number) => void;
  setAudioMusicVolume: (volume: number) => void;
  setAudioMuted: (muted: boolean) => void;
  toggleAudioMuted: () => void;
  setAudioMusicEnabled: (enabled: boolean) => void;
  setAudioAmbientEnabled: (enabled: boolean) => void;
  // Idle engine hooks (see state/idleEngine.ts):
  // Anchor the offline clock to `now` without crediting anything.
  touchActive: (now: number) => void;
  // Credit `amount` Momentum earned while idle and re-anchor the clock. When
  // `reportMs > 0` also raises a "while you were away" toast for that span.
  applyIdleEarnings: (amount: number, reportMs: number) => void;
  reset: () => void;
}

export const COMBO_DECAY_MS = 1800;

// Max stacked duration (active or persistent) for ordinary buffs. Hard ceiling:
// no ordinary buff can ever hold longer than this, no matter how often it's
// re-collected.
export const MODIFIER_DURATION_CAP_MS = 7_000;

// The Golden Token bonus is exempt from the 7s ceiling — its duration is a
// grindable upgrade (goldenTokenBonusMs), so it keeps its own high cap so each
// spent token can still extend the boost.
export const TOKEN_BONUS_DURATION_CAP_MS = 120_000;

/** Per-defId duration ceiling. Golden Token is exempt; everything else is 7s. */
export function modifierDurationCapMs(defId: string): number {
  return defId === "token-bonus"
    ? TOKEN_BONUS_DURATION_CAP_MS
    : MODIFIER_DURATION_CAP_MS;
}

// Modifiers that share the same "channel" — picking one cancels the others so
// their effects (e.g. bob size) can never multiply together. Bigger Bob and
// Giant Bob are size buffs of the same family, so only the freshest one holds.
const MUTUALLY_EXCLUSIVE_GROUPS: readonly (readonly string[])[] = [
  ["bigger-bob", "giant-bob"],
  // Both retune gravity; the freshest pickup wins instead of cancelling out.
  ["heavy-air", "moon-gravity"],
];

/** Modifier ids that must be cleared when `defId` becomes active. */
export function conflictingModifierIds(defId: string): string[] {
  const out: string[] = [];
  for (const group of MUTUALLY_EXCLUSIVE_GROUPS) {
    if (group.includes(defId)) {
      for (const id of group) if (id !== defId) out.push(id);
    }
  }
  return out;
}

// Modifiers where re-picking the same token should REFRESH the timer rather
// than extend/accumulate it. Bob-size buffs are one-at-a-time effects, so
// grabbing the same one again just resets its window instead of stacking
// duration (active layer) or piling up persistent layers.
const NON_STACKING_MODIFIER_IDS = new Set<string>([
  "bigger-bob",
  "giant-bob",
  "tiny-bob",
]);

export function isNonStackingModifier(defId: string): boolean {
  return NON_STACKING_MODIFIER_IDS.has(defId);
}

/** @deprecated Used only for save migration from run-based bonuses. */
const LEGACY_PERSISTENT_BONUS_MS = 30_000;

// Probability that a "Run Again" launch guarantees at least one token drop
// from the very first hit-zone strike of the new run. Only rolled when the
// launch is a re-launch (totalRuns > 0 OR a stalled run is being restarted);
// the player's very first Start Run never gets this bonus.
export const RUN_AGAIN_GUARANTEED_DROP_CHANCE = 0.7;

// Probability that a "Run Again" launch forces the very first token dropped
// from a multiplier circle to be a guaranteed buff (a beneficial swing
// modifier) instead of a normal random roll. Same Run Again gating as the
// lucky-drop chance above; the player's first Start Run never gets it.
export const RUN_AGAIN_GUARANTEED_BUFF_CHANCE = 0.4;

export const CAMERA_ZOOM_MIN = 0.5;
export const CAMERA_ZOOM_MAX = 2;

export { CAMERA_PAN_X_DEFAULT, CAMERA_PAN_Y_DEFAULT, CAMERA_ZOOM_DEFAULT };

function clampCameraZoom(zoom: number) {
  return Math.min(CAMERA_ZOOM_MAX, Math.max(CAMERA_ZOOM_MIN, zoom));
}

function clampVolume(volume: number) {
  return Math.min(1, Math.max(0, volume));
}

/** Trim persistent layers so total remaining per defId stays within the cap. */
function clampPersistentBonuses(
  bonuses: PersistentBonus[],
  now: number
): PersistentBonus[] {
  const byDef = new Map<string, PersistentBonus[]>();
  for (const bonus of bonuses) {
    if (bonus.expiresAt <= now) continue;
    const list = byDef.get(bonus.defId) ?? [];
    list.push(bonus);
    byDef.set(bonus.defId, list);
  }

  const clamped: PersistentBonus[] = [];
  for (const [defId, layers] of byDef) {
    layers.sort((a, b) => b.expiresAt - a.expiresAt);
    let budget = modifierDurationCapMs(defId);
    for (const layer of layers) {
      if (budget <= 0) break;
      const remaining = layer.expiresAt - now;
      const granted = Math.min(remaining, budget);
      if (granted <= 0) continue;
      clamped.push({ defId, expiresAt: now + granted });
      budget -= granted;
    }
  }
  return clamped;
}

const initialOwned: Owned = {
  pendulums: [STARTER_PENDULUM_ID],
  attachments: [STARTER_ATTACHMENT_ID],
  sites: [STARTER_SITE_ID],
  skins: [STARTER_SKIN_ID],
  shapes: [STARTER_SHAPE_ID],
};

const initialEquipped: Equipped = {
  pendulumId: STARTER_PENDULUM_ID,
  attachmentId: STARTER_ATTACHMENT_ID,
  siteId: STARTER_SITE_ID,
  skinId: STARTER_SKIN_ID,
  shapeId: STARTER_SHAPE_ID,
};

const initialStats: Stats = {
  totalMomentum: 0,
  totalSwings: 0,
  totalHits: 0,
  bestCombo: 0,
  totalClicks: 0,
  totalGenerators: 0,
};

function workshopSnapshot(s: GameState) {
  const up = clickUpgradeMultFromLevels(s.clickUpgradeLevels, CLICK_UPGRADE_EFFECTS);
  const cachedTotalCps =
    computeTotalCps(s.generatorCounts, GENERATORS, up.workshopMult) *
    perkEffects(s.perks).cpsMult *
    globalIncomeMult(s);
  return { ...up, cachedTotalCps };
}

/** Run counters that every way of closing a run shares. */
function closeRun(s: GameState): Partial<GameState> {
  if (!s.isRunning) return {};
  const isBest = s.runMomentum > s.bestRunMomentum;
  return {
    totalRuns: s.totalRuns + 1,
    bestRunMomentum: Math.max(s.bestRunMomentum, s.runMomentum),
    lastRunReport: {
      ...s.runStats,
      momentum: s.runMomentum,
      isBest: isBest && s.totalRuns > 0,
      seq: (s.lastRunReport?.seq ?? 0) + 1,
    },
  };
}

// The single offline/idle rate the HUD and away-earnings read: workshop CPS
// plus the arena's smoothed earn rate. Every writer of idleRatePerSec goes
// through here so the two contributions can never drift apart.
function combinedIdleRate(cachedTotalCps: number, arenaRatePerSec: number): number {
  return Math.max(0, cachedTotalCps + arenaRatePerSec);
}

function normalizeCosmeticState(state: Record<string, unknown>): Record<string, unknown> {
  const owned = (state.owned as Owned | undefined) ?? initialOwned;
  const equipped = (state.equipped as Equipped | undefined) ?? initialEquipped;
  // The site roster was culled down to Workshop + Bumper Cage. Drop any sites
  // (e.g. the retired foundry/belfry/etc.) that no longer exist, always keep
  // the starter, and reset the equipped site if it points at a removed one.
  const sites =
    Array.isArray(owned.sites) && owned.sites.length > 0
      ? owned.sites.filter((id) => SITE_MAP.has(id))
      : [STARTER_SITE_ID];
  if (!sites.includes(STARTER_SITE_ID)) sites.unshift(STARTER_SITE_ID);
  const siteId =
    typeof equipped.siteId === "string" && SITE_MAP.has(equipped.siteId)
      ? equipped.siteId
      : STARTER_SITE_ID;
  const skins =
    Array.isArray(owned.skins) && owned.skins.length > 0
      ? owned.skins.filter((id) => SKIN_MAP.has(id))
      : [STARTER_SKIN_ID];
  if (!skins.includes(STARTER_SKIN_ID)) skins.unshift(STARTER_SKIN_ID);
  const skinId =
    typeof equipped.skinId === "string" && SKIN_MAP.has(equipped.skinId)
      ? equipped.skinId
      : STARTER_SKIN_ID;
  const shapes =
    Array.isArray(owned.shapes) && owned.shapes.length > 0
      ? owned.shapes.filter((id) => SHAPE_MAP.has(id))
      : [STARTER_SHAPE_ID];
  if (!shapes.includes(STARTER_SHAPE_ID)) shapes.unshift(STARTER_SHAPE_ID);
  const shapeId =
    typeof equipped.shapeId === "string" && SHAPE_MAP.has(equipped.shapeId)
      ? equipped.shapeId
      : STARTER_SHAPE_ID;
  // Themes (v24): keep only known ids, the default is always owned, and the
  // equipped theme must be one the save owns.
  const ownedThemes = Array.isArray(state.ownedThemes)
    ? (state.ownedThemes as unknown[]).filter(
        (id): id is string => typeof id === "string" && THEME_MAP.has(id)
      )
    : [];
  if (!ownedThemes.includes(DEFAULT_THEME_ID)) ownedThemes.unshift(DEFAULT_THEME_ID);
  const themeId =
    typeof state.themeId === "string" && ownedThemes.includes(state.themeId)
      ? state.themeId
      : DEFAULT_THEME_ID;
  return {
    ...state,
    owned: { ...owned, sites, skins, shapes },
    equipped: { ...equipped, siteId, skinId, shapeId },
    ownedThemes: [...new Set(ownedThemes)],
    themeId,
    globalUpgrades: Array.isArray(state.globalUpgrades)
      ? [...new Set(state.globalUpgrades as unknown[])].filter(
          (id): id is string => typeof id === "string" && GLOBAL_UPGRADE_MAP.has(id)
        )
      : [],
  };
}

function normalizeSkinState(state: Record<string, unknown>): Record<string, unknown> {
  return normalizeCosmeticState(state);
}

function ownedSkinsList(owned: { skins?: string[] }): string[] {
  return Array.isArray(owned.skins) && owned.skins.length > 0
    ? owned.skins
    : [STARTER_SKIN_ID];
}

function ownedShapesList(owned: { shapes?: string[] }): string[] {
  return Array.isArray(owned.shapes) && owned.shapes.length > 0
    ? owned.shapes
    : [STARTER_SHAPE_ID];
}

function getCost(kind: ItemKind, id: string): number | null {
  if (kind === "pendulum") return PENDULUM_MAP.get(id)?.cost ?? null;
  if (kind === "attachment") return ATTACHMENT_MAP.get(id)?.cost ?? null;
  if (kind === "site") return SITE_MAP.get(id)?.cost ?? null;
  if (kind === "skin") return SKIN_MAP.get(id)?.cost ?? null;
  if (kind === "shape") return SHAPE_MAP.get(id)?.cost ?? null;
  return null;
}

function getUnlock(kind: ItemKind, id: string): UnlockGate | undefined {
  if (kind === "pendulum") return PENDULUM_MAP.get(id)?.unlock;
  if (kind === "attachment") return ATTACHMENT_MAP.get(id)?.unlock;
  if (kind === "site") return SITE_MAP.get(id)?.unlock;
  if (kind === "skin") return SKIN_MAP.get(id)?.unlock;
  if (kind === "shape") return SHAPE_MAP.get(id)?.unlock;
  return undefined;
}

/** Persisted save schema version. Bump with a `version < N` step in migrateSave. */
export const SAVE_VERSION = 27;

/** Persisted-save migration (exported for tests). Never delete old steps. */
export function migrateSave(persisted: unknown, version: number): unknown {
  const state = persisted as Record<string, unknown>;

  // Shop themes (v24): new top-level ownedThemes/themeId. They also default via
  // merge + normalizeCosmeticState; set them explicitly so every older save
  // carries the same shape forward.
  if (version < 24) {
    if (!Array.isArray(state.ownedThemes)) state.ownedThemes = [DEFAULT_THEME_ID];
    if (typeof state.themeId !== "string") state.themeId = DEFAULT_THEME_ID;
  }
  // Prestige (v25): permanent cogs + counters start at zero. The save's
  // existing stats.totalMomentum already counts toward the first reset.
  if (version < 25) {
    for (const k of ["prestigeCogs", "prestigeCount", "prestigeLifetimeMomentum"]) {
      const v = state[k];
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0) state[k] = 0;
    }
  }
  // Global income upgrades (v26): none owned yet.
  if (version < 26 && !Array.isArray(state.globalUpgrades)) {
    state.globalUpgrades = [];
  }

  // Cog perks, contracts and lifetime feat counters (v27). Persistent buffs are
  // now saved as remaining time (see partialize / mergeSave): the old records
  // hold page-relative timestamps that mean nothing after a reload.
  if (version < 27) {
    state.perks = {};
    state.contracts = [];
    for (const k of ["contractsDone", "contractSwapAt", "totalPerfects", "totalSpecials", "totalFevers"]) {
      state[k] = 0;
    }
  }

  // Plan C separation cleanup (v23): remove legacy hybrid "bob is the cookie" transients.
  if (version < 23) {
    delete (state as any).pendingCookiePump;
  }
  const audio = (state.audio as Record<string, unknown> | undefined) ?? {};
  const mergedAudio = {
    ...DEFAULT_AUDIO_SETTINGS,
    ...audio,
  };
  if (version < 6) {
    return {
      ...state,
      audio: mergedAudio,
      cameraZoom: CAMERA_ZOOM_DEFAULT,
    };
  }
  if (version < 7 && state.cameraZoom == null) {
    return { ...state, audio: mergedAudio, cameraZoom: CAMERA_ZOOM_DEFAULT };
  }
  if (version < 8) {
    return {
      ...state,
      audio: {
        ...mergedAudio,
        musicVolume:
          typeof audio.musicVolume === "number" ? audio.musicVolume : 0.22,
        musicEnabled:
          typeof audio.musicEnabled === "boolean" ? audio.musicEnabled : true,
      },
    };
  }
  if (version < 9) {
    const now = Date.now();
    const legacyRunsPerStack = 5;
    const rawBonuses = (state.persistentBonuses as
      | { defId: string; runsRemaining?: number; expiresAt?: number }[]
      | undefined) ?? [];
    const persistentBonuses = rawBonuses
      .map((bonus) => {
        if (typeof bonus.expiresAt === "number") return bonus;
        const runsRemaining =
          typeof bonus.runsRemaining === "number" ? bonus.runsRemaining : 0;
        if (runsRemaining <= 0) return null;
        const msPerRun = LEGACY_PERSISTENT_BONUS_MS / legacyRunsPerStack;
        return {
          defId: bonus.defId,
          expiresAt: now + runsRemaining * msPerRun,
        };
      })
      .filter((bonus): bonus is PersistentBonus => bonus != null);
    return { ...state, audio: mergedAudio, persistentBonuses };
  }
  if (version < 10) {
    const now = Date.now();
    const rawBonuses = (state.persistentBonuses as PersistentBonus[] | undefined) ?? [];
    const persistentBonuses = clampPersistentBonuses(rawBonuses, now);
    return { ...state, audio: mergedAudio, persistentBonuses };
  }
  if (version < 11) {
    return normalizeSkinState({ ...state, audio: mergedAudio });
  }
  if (version < 12) {
    const owned = (state.owned as Owned | undefined) ?? initialOwned;
    const equipped = (state.equipped as Equipped | undefined) ?? initialEquipped;
    return normalizeCosmeticState({
      ...state,
      audio: mergedAudio,
      owned: { ...owned, shapes: owned.shapes ?? [STARTER_SHAPE_ID] },
      equipped: { ...equipped, shapeId: equipped.shapeId ?? STARTER_SHAPE_ID },
    });
  }
  if (version < 13) {
    return {
      ...state,
      audio: mergedAudio,
      cameraPanX: CAMERA_PAN_X_DEFAULT,
      cameraPanY: CAMERA_PAN_Y_DEFAULT,
      worldVersion: ((state.worldVersion as number | undefined) ?? 0) + 1,
    };
  }
  if (version < 14) {
    return {
      ...state,
      audio: mergedAudio,
      cameraPanX: CAMERA_PAN_X_DEFAULT,
      cameraPanY: CAMERA_PAN_Y_DEFAULT,
      worldVersion: ((state.worldVersion as number | undefined) ?? 0) + 1,
    };
  }
  if (version < 15) {
    return {
      ...state,
      audio: mergedAudio,
      cameraPanX: CAMERA_PAN_X_DEFAULT,
      cameraPanY: CAMERA_PAN_Y_DEFAULT,
      worldVersion: ((state.worldVersion as number | undefined) ?? 0) + 1,
    };
  }
  if (version < 16) {
    return {
      ...state,
      audio: mergedAudio,
      cameraZoom: CAMERA_ZOOM_DEFAULT,
      cameraPanX: CAMERA_PAN_X_DEFAULT,
      cameraPanY: CAMERA_PAN_Y_DEFAULT,
    };
  }
  if (version < 17) {
    // Site roster culled to Workshop + Bumper Cage. normalizeCosmeticState
    // drops any retired sites the save still owns and resets the equipped
    // site if it pointed at one.
    return normalizeCosmeticState({ ...state, audio: mergedAudio });
  }
  if (version < 18) {
    // Idle/background accrual fields added — they default safely via the
    // merge with current state, so this is a pass-through.
    return normalizeCosmeticState({ ...state, audio: mergedAudio });
  }
  if (version < 19) {
    // UI `language` field added — defaults safely via the merge with the
    // current state, so this is a pass-through.
    return normalizeCosmeticState({ ...state, audio: mergedAudio });
  }
  if (version < 20) {
    // Achievements system added (unlockedAchievements, two feat counters).
    // New fields default to {} / 0 in the current state shape; we just
    // ensure the persisted object carries them forward cleanly.
    return normalizeCosmeticState({ ...state, audio: mergedAudio });
  }
  if (version < 21) {
    // Per-item leveling added (itemLevels). The new field defaults to {}
    // via the merge with current state, so this is a pass-through.
    return normalizeCosmeticState({ ...state, audio: mergedAudio });
  }
  if (version < 22) {
    const stats = (state.stats as Stats | undefined) ?? initialStats;
    return normalizeCosmeticState({
      ...state,
      audio: mergedAudio,
      stats: {
        ...initialStats,
        ...stats,
        totalClicks: (stats as Stats).totalClicks ?? 0,
        totalGenerators: (stats as Stats).totalGenerators ?? 0,
      },
      generatorCounts:
        (state.generatorCounts as Record<string, number> | undefined) ?? {},
      clickUpgradeLevels:
        (state.clickUpgradeLevels as Record<string, number> | undefined) ?? {},
      baseClickPower:
        typeof state.baseClickPower === "number"
          ? state.baseClickPower
          : CLICKER_TUNING.baseClickPowerDefault,
      runCharge: typeof state.runCharge === "number" ? state.runCharge : 0,
      cachedTotalCps:
        typeof state.cachedTotalCps === "number" ? state.cachedTotalCps : 0,
      arenaIdleRatePerSec:
        typeof state.arenaIdleRatePerSec === "number" ? state.arenaIdleRatePerSec : 0,
      totalArcSurges:
        typeof state.totalArcSurges === "number" ? state.totalArcSurges : 0,
    });
  }
  return normalizeCosmeticState({ ...state, audio: mergedAudio });
}

/** Shape of a buff in the save: buffs run on the page clock, so only time left is portable. */
interface SavedBonus {
  defId: string;
  remainingMs: number;
}

function saveBonuses(bonuses: PersistentBonus[]): SavedBonus[] {
  const now = performance.now();
  return bonuses
    .filter((b) => b.expiresAt > now)
    .map((b) => ({ defId: b.defId, remainingMs: Math.round(b.expiresAt - now) }));
}

function restoreBonuses(saved: unknown): PersistentBonus[] {
  if (!Array.isArray(saved)) return [];
  const now = performance.now();
  return clampPersistentBonuses(
    (saved as Partial<SavedBonus>[])
      .filter((b) => typeof b?.remainingMs === "number" && MODIFIER_MAP.has(b.defId ?? ""))
      .map((b) => ({ defId: b.defId!, expiresAt: now + b.remainingMs! })),
    now
  );
}

/** Persisted-save merge onto the fresh state (exported for tests). */
export function mergeSave(persistedState: unknown, currentState: GameState): GameState {
  const persisted = persistedState as Partial<GameState>;
  const current = currentState;
  const owned = { ...current.owned, ...persisted.owned };
  const equipped = { ...current.equipped, ...persisted.equipped };
  // Never let a corrupt number (NaN / null from JSON) into the bank.
  const num = (v: unknown, fallback = 0) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
  const contractsDone = Math.floor(num(persisted.contractsDone));
  return normalizeCosmeticState({
    ...current,
    ...persisted,
    momentum: num(persisted.momentum, current.momentum),
    persistentBonuses: restoreBonuses(persisted.persistentBonuses),
    perks: normalizePerks(persisted.perks),
    contractsDone,
    contracts: normalizeContracts(persisted.contracts, contractsDone),
    owned,
    equipped,
  } as unknown as Record<string, unknown>) as unknown as GameState;
}

export const useGameStore = create<GameState>()(
  persist(
    (set, get) => ({
      momentum: 0,
      stats: initialStats,
      owned: initialOwned,
      equipped: initialEquipped,
      activeModifiers: [],
      persistentBonuses: [],
      combo: { count: 0, lastHitAt: 0 },
      worldVersion: 0,
      isRunning: false,
      runStartId: 0,
      runMomentum: 0,
      totalRuns: 0,
      bestRunMomentum: 0,
      runStalled: true,
      goldenTokenBonusMs: 0,
      totalGoldenTokens: 0,
      pendingGoldenTokens: 0,
      goldenTokenConsumeEpoch: 0,
      guaranteedFirstDrop: false,
      guaranteedFirstBuff: false,
      cameraZoom: CAMERA_ZOOM_DEFAULT,
      cameraPanX: CAMERA_PAN_X_DEFAULT,
      cameraPanY: CAMERA_PAN_Y_DEFAULT,
      audio: { ...DEFAULT_AUDIO_SETTINGS },
      autoRun: false,
      autoToken: false,
      language: DEFAULT_LANG,
      tutorialSeen: false,
      idleRatePerSec: 0,
      lastActiveAt: 0,
      lastIdleReport: null,

      generatorCounts: {},
      clickUpgradeLevels: {},
      baseClickPower: CLICKER_TUNING.baseClickPowerDefault,
      clickCombo: { count: 0, lastClickAt: 0 },
      runCharge: 0,
      cachedTotalCps: 0,
      arenaIdleRatePerSec: 0,
      activeRunBurstMult: 1,
      activeWorkshopSynergyMult: 1,
      arcSurgeUntil: 0,
      arcSurgeMult: CLICKER_TUNING.arcSurgeMult,
      lastArcSurgeSeq: 0,
      totalArcSurges: 0,
      lastCookieGain: 0,
      ownedThemes: [DEFAULT_THEME_ID],
      themeId: DEFAULT_THEME_ID,
      prestigeCogs: 0,
      prestigeCount: 0,
      prestigeLifetimeMomentum: 0,
      globalUpgrades: [],
      perks: {},
      contracts: starterContracts(),
      contractsDone: 0,
      contractSwapAt: 0,
      totalPerfects: 0,
      totalSpecials: 0,
      totalFevers: 0,
      runStats: emptyRunStats,
      lastRunReport: null,
      lastContractPay: null,

      // Achievements (new in v20)
      unlockedAchievements: {},
      totalGoldenSpent: 0,
      blackHoleCaptures: 0,
      lastAchievementUnlock: null,
      itemLevels: {},

      addMomentum: (n, countsForRun = true) =>
        set((s) => ({
          momentum: s.momentum + n,
          runMomentum: s.isRunning && countsForRun ? s.runMomentum + n : s.runMomentum,
          stats: { ...s.stats, totalMomentum: s.stats.totalMomentum + n },
        })),

      track: (kind, amount = 1) => {
        set((s) => {
          const next: Partial<GameState> = {};
          if (kind === "perfects") {
            next.totalPerfects = s.totalPerfects + amount;
            next.runStats = { ...s.runStats, perfects: s.runStats.perfects + amount };
          } else if (kind === "specials") {
            next.totalSpecials = s.totalSpecials + amount;
            next.runStats = { ...s.runStats, specials: s.runStats.specials + amount };
          } else if (kind === "fevers") {
            next.totalFevers = s.totalFevers + amount;
            next.runStats = { ...s.runStats, fevers: s.runStats.fevers + amount };
          }
          const i = s.contracts.findIndex((c) => c.kind === kind);
          if (i < 0) return Object.keys(next).length ? next : s;
          const c = advanceContract(s.contracts[i], kind, amount);
          if (c === s.contracts[i]) return Object.keys(next).length ? next : s;
          const contracts = [...s.contracts];
          contracts[i] = c;
          next.contracts = contracts;
          if (c.progress < c.target) return next;

          // Finished: pay out and deal a new one into the same slot.
          const done = s.contractsDone + 1;
          const golden = done % CONTRACT_TUNING.goldenEvery === 0;
          const pay = contractPay(kind, {
            cps: s.cachedTotalCps,
            bestRun: s.bestRunMomentum,
            payMult: perkEffects(s.perks).contractPayMult,
            globalMult: globalIncomeMult(s),
          });
          contracts[i] = rollContract(c.id + CONTRACT_TUNING.slots, done, contracts.map((x) => x.kind));
          next.contractsDone = done;
          next.momentum = s.momentum + pay;
          next.stats = { ...s.stats, totalMomentum: s.stats.totalMomentum + pay };
          if (golden) next.pendingGoldenTokens = s.pendingGoldenTokens + 1;
          next.lastContractPay = {
            kind,
            momentum: pay,
            golden,
            seq: (s.lastContractPay?.seq ?? 0) + 1,
          };
          return next;
        });
      },

      swapContract: (id, now) => {
        const s = get();
        const i = s.contracts.findIndex((c) => c.id === id);
        if (i < 0 || now < s.contractSwapAt) return false;
        const contracts = [...s.contracts];
        contracts[i] = rollContract(id + CONTRACT_TUNING.slots, s.contractsDone, contracts.map((c) => c.kind));
        set({ contracts, contractSwapAt: now + CONTRACT_TUNING.swapCooldownMs });
        return true;
      },

      buyPerk: (id) => {
        const s = get();
        const cost = nextPerkCost(s.perks, id);
        if (cost == null || cogsAvailable(s.prestigeCogs, s.perks) < cost) return false;
        set((prev) => ({ perks: { ...prev.perks, [id]: (prev.perks[id] ?? 0) + 1 } }));
        get().recomputeWorkshop();
        get().checkAchievements();
        return true;
      },

      boostCombo: (stacks, now) =>
        set((s) => {
          const count = s.combo.count + stacks;
          return {
            combo: { count, lastHitAt: now },
            stats: { ...s.stats, bestCombo: Math.max(s.stats.bestCombo, count) },
            runStats: { ...s.runStats, bestCombo: Math.max(s.runStats.bestCombo, count) },
          };
        }),

      refreshCombo: (now) =>
        set((s) => (s.combo.count > 0 ? { combo: { ...s.combo, lastHitAt: now } } : s)),

      recomputeWorkshop: () =>
        set((s) => {
          const { cachedTotalCps } = workshopSnapshot(s);
          return {
            cachedTotalCps,
            idleRatePerSec: combinedIdleRate(cachedTotalCps, s.arenaIdleRatePerSec),
          };
        }),

      syncIdleRateFromWorkshop: () =>
        set((s) => {
          const idleRatePerSec = combinedIdleRate(s.cachedTotalCps, s.arenaIdleRatePerSec);
          // Called every clicker tick (100ms): returning the state unchanged
          // skips the store notify entirely when nothing moved.
          if (idleRatePerSec === s.idleRatePerSec) return s;
          return { idleRatePerSec };
        }),

      setArenaIdleRate: (ratePerSec) =>
        set((s) => ({
          arenaIdleRatePerSec: Math.max(0, ratePerSec),
          idleRatePerSec: combinedIdleRate(s.cachedTotalCps, ratePerSec),
        })),

      decayClickCombo: (now) =>
        set((s) => {
          if (s.clickCombo.count <= 0) return s;
          if (now - s.clickCombo.lastClickAt < CLICKER_TUNING.clickComboDecayMs) return s;
          return { clickCombo: { count: 0, lastClickAt: s.clickCombo.lastClickAt } };
        }),

      startArcSurge: (now) => {
        set((s) => ({
          arcSurgeUntil: now + CLICKER_TUNING.arcSurgeDurationMs,
          arcSurgeMult: CLICKER_TUNING.arcSurgeMult,
          lastArcSurgeSeq: s.lastArcSurgeSeq + 1,
          totalArcSurges: s.totalArcSurges + 1,
        }));
        get().checkAchievements();
      },

      // Pure workshop pump action (Plan C). The dedicated Pump button in WorkshopPanel
      // is now the only high-frequency earner. This no longer auto-arms or starts arena runs.
      cookiePump: () => {
        const now = Date.now();
        const gain = get().registerClick(now);
        set({ lastCookieGain: gain });
        get().track("pumps");
        return gain;
      },

      registerClick: (now) => {
        const s = get();
        const { clickMult, workshopMult, extraBaseClick, cpsShare, chargeMult, cachedTotalCps } =
          workshopSnapshot(s);
        const still = now - s.clickCombo.lastClickAt < CLICKER_TUNING.clickComboDecayMs;
        const stacks = Math.min(
          CLICKER_TUNING.clickComboMax,
          still ? s.clickCombo.count + 1 : 1
        );
        const gain = computeClickGain({
          baseClickPower: s.baseClickPower,
          clickUpgradeExtraBase: extraBaseClick,
          clickMult: clickMult * workshopMult,
          cpsBonus: cachedTotalCps * cpsShare,
          clickComboStacks: stacks,
          achievementCount: Object.keys(s.unlockedAchievements).length,
          isRunning: s.isRunning,
          arcSurgeActive: s.arcSurgeUntil > now,
          arcSurgeMult: s.arcSurgeMult,
          globalMult: globalIncomeMult(s),
        });
        const charge = Math.min(
          CLICKER_TUNING.runChargeMax,
          s.runCharge + CLICKER_TUNING.runChargePerClick * chargeMult
        );
        set({
          momentum: s.momentum + gain,
          runMomentum: s.isRunning ? s.runMomentum + gain : s.runMomentum,
          stats: {
            ...s.stats,
            totalMomentum: s.stats.totalMomentum + gain,
            totalClicks: s.stats.totalClicks + 1,
          },
          clickCombo: { count: stacks, lastClickAt: now },
          runCharge: charge,
        });
        get().checkAchievements();
        return gain;
      },

      buyGenerator: (id, count = 1) => {
        const def = GENERATOR_MAP.get(id);
        if (!def) return false;
        const s = get();
        if (!meetsUnlock(def.unlock, s.stats)) return false;
        const owned = s.generatorCounts[id] ?? 0;
        const n =
          count === "max"
            ? maxAffordableGenerators(def.baseCost, def.costMult, owned, s.momentum)
            : Math.max(1, Math.floor(count));
        if (n < 1) return false;
        const cost = bulkGeneratorCost(def.baseCost, def.costMult, owned, n);
        if (s.momentum < cost) return false;
        set((prev) => {
          const generatorCounts = {
            ...prev.generatorCounts,
            [id]: (prev.generatorCounts[id] ?? 0) + n,
          };
          const { cachedTotalCps } = workshopSnapshot({
            ...prev,
            momentum: prev.momentum - cost,
            generatorCounts,
          });
          return {
            momentum: prev.momentum - cost,
            generatorCounts,
            cachedTotalCps,
            idleRatePerSec: combinedIdleRate(cachedTotalCps, prev.arenaIdleRatePerSec),
            stats: {
              ...prev.stats,
              totalGenerators: prev.stats.totalGenerators + n,
            },
          };
        });
        get().track("machines", n);
        get().checkAchievements();
        return true;
      },

      buyClickUpgrade: (id) => {
        const def = CLICK_UPGRADE_MAP.get(id);
        if (!def) return false;
        const s = get();
        if (!meetsUnlock(def.unlock, s.stats)) return false;
        const level = s.clickUpgradeLevels[id] ?? 0;
        const cost = clickUpgradeCost(def.baseCost, def.costMult, level);
        if (s.momentum < cost) return false;
        set((prev) => {
          const clickUpgradeLevels = {
            ...prev.clickUpgradeLevels,
            [id]: level + 1,
          };
          const snap = workshopSnapshot({ ...prev, clickUpgradeLevels });
          return {
            momentum: prev.momentum - cost,
            clickUpgradeLevels,
            cachedTotalCps: snap.cachedTotalCps,
            idleRatePerSec: combinedIdleRate(snap.cachedTotalCps, prev.arenaIdleRatePerSec),
          };
        });
        get().checkAchievements();
        return true;
      },

      registerHit: (points, now, comboWindowMs = COMBO_DECAY_MS) => {
        set((s) => {
          const stillInCombo = now - s.combo.lastHitAt < comboWindowMs;
          const newCount = stillInCombo ? s.combo.count + 1 : 1;
          const bestCombo = Math.max(s.stats.bestCombo, newCount);
          return {
            momentum: s.momentum + points,
            runMomentum: s.isRunning ? s.runMomentum + points : s.runMomentum,
            stats: {
              ...s.stats,
              totalMomentum: s.stats.totalMomentum + points,
              totalHits: s.stats.totalHits + 1,
              bestCombo,
            },
            combo: { count: newCount, lastHitAt: now },
            runStats: {
              ...s.runStats,
              hits: s.runStats.hits + 1,
              bestCombo: Math.max(s.runStats.bestCombo, newCount),
            },
          };
        });
        const s = get();
        s.track("hits");
        s.track("runHits", s.runStats.hits);
        s.track("combo", s.combo.count);
      },

      registerSwing: () =>
        set((s) => ({
          stats: { ...s.stats, totalSwings: s.stats.totalSwings + 1 },
        })),

      spend: (n) => {
        const s = get();
        if (s.momentum < n) return false;
        set({ momentum: s.momentum - n });
        return true;
      },

      buy: (kind, id) => {
        const cost = getCost(kind, id);
        if (cost == null) return false;
        const s = get();
        if (!meetsUnlock(getUnlock(kind, id), s.stats)) return false;
        const ownedList =
          kind === "pendulum"
            ? s.owned.pendulums
            : kind === "attachment"
              ? s.owned.attachments
              : kind === "site"
                ? s.owned.sites
                : kind === "skin"
                  ? ownedSkinsList(s.owned)
                  : ownedShapesList(s.owned);
        if (ownedList.includes(id)) return false;
        if (s.momentum < cost) return false;
        set((prev) => {
          const owned = { ...prev.owned };
          if (kind === "pendulum") owned.pendulums = [...prev.owned.pendulums, id];
          if (kind === "attachment") owned.attachments = [...prev.owned.attachments, id];
          if (kind === "site") owned.sites = [...prev.owned.sites, id];
          if (kind === "skin") owned.skins = [...ownedSkinsList(prev.owned), id];
          if (kind === "shape") owned.shapes = [...ownedShapesList(prev.owned), id];
          return { momentum: prev.momentum - cost, owned };
        });
        // Collection achievements (kit-builder, legendary-finder, etc.) can unlock
        // the instant you buy the qualifying item.
        get().checkAchievements();
        return true;
      },

      buyTheme: (id) => {
        const def = THEME_MAP.get(id);
        if (!def) return false;
        const s = get();
        if (s.ownedThemes.includes(id)) return false;
        if (s.momentum < def.cost) return false;
        set((prev) => ({
          momentum: prev.momentum - def.cost,
          ownedThemes: [...prev.ownedThemes, id],
        }));
        get().checkAchievements();
        return true;
      },

      equipTheme: (id) =>
        set((s) => (s.ownedThemes.includes(id) && THEME_MAP.has(id) ? { themeId: id } : s)),

      prestige: () => {
        const s = get();
        if (s.isRunning) return 0;
        const allTime = allTimeMomentum(s.prestigeLifetimeMomentum, s.stats.totalMomentum);
        if (!canPrestige(allTime, s.prestigeCogs)) return 0;
        const gained = prestigeGain(allTime, s.prestigeCogs);
        set((prev) => ({
          // --- persists: achievements + their feat counters, themes, settings,
          // camera, language, tutorial, lifetime records (totalRuns,
          // bestRunMomentum, golden/black-hole/arc-surge counters).
          prestigeCogs: prev.prestigeCogs + gained,
          prestigeCount: prev.prestigeCount + 1,
          prestigeLifetimeMomentum: allTime,
          // --- resets: the economy of this cycle.
          momentum: perkEffects(prev.perks).startMomentum,
          contracts: normalizeContracts([], prev.contractsDone),
          runStats: emptyRunStats,
          lastRunReport: null,
          stats: initialStats,
          owned: initialOwned,
          equipped: initialEquipped,
          itemLevels: {},
          generatorCounts: {},
          clickUpgradeLevels: {},
          baseClickPower: CLICKER_TUNING.baseClickPowerDefault,
          clickCombo: { count: 0, lastClickAt: 0 },
          runCharge: 0,
          cachedTotalCps: 0,
          arenaIdleRatePerSec: 0,
          idleRatePerSec: 0,
          activeRunBurstMult: 1,
          activeWorkshopSynergyMult: 1,
          arcSurgeUntil: 0,
          goldenTokenBonusMs: 0,
          pendingGoldenTokens: 0,
          activeModifiers: [],
          persistentBonuses: [],
          combo: { count: 0, lastHitAt: 0 },
          runMomentum: 0,
          runStalled: true,
          guaranteedFirstDrop: false,
          guaranteedFirstBuff: false,
          globalUpgrades: [],
          worldVersion: prev.worldVersion + 1,
        }));
        get().checkAchievements();
        return gained;
      },

      buyGlobalUpgrade: (id) => {
        const def = GLOBAL_UPGRADE_MAP.get(id);
        if (!def) return false;
        const s = get();
        if (s.globalUpgrades.includes(id)) return false;
        if (def.requires && !s.globalUpgrades.includes(def.requires)) return false;
        if (s.momentum < def.cost) return false;
        set((prev) => {
          const next = { ...prev, globalUpgrades: [...prev.globalUpgrades, id] };
          const { cachedTotalCps } = workshopSnapshot(next);
          return {
            momentum: prev.momentum - def.cost,
            globalUpgrades: next.globalUpgrades,
            cachedTotalCps,
            idleRatePerSec: combinedIdleRate(cachedTotalCps, prev.arenaIdleRatePerSec),
          };
        });
        get().checkAchievements();
        return true;
      },

      levelUp: (kind, id, count = 1) => {
        const def =
          kind === "pendulum" ? PENDULUM_MAP.get(id) : ATTACHMENT_MAP.get(id);
        if (!def) return false;
        const steps = Math.max(1, Math.floor(count));
        const s = get();
        const ownedList =
          kind === "pendulum" ? s.owned.pendulums : s.owned.attachments;
        if (!ownedList.includes(id)) return false;
        const currentLevel = s.itemLevels[id] ?? 0;
        const cost = bulkLevelUpCost(def.cost, currentLevel, steps);
        if (s.momentum < cost) return false;
        set((prev) => ({
          momentum: prev.momentum - cost,
          itemLevels: {
            ...prev.itemLevels,
            [id]: (prev.itemLevels[id] ?? 0) + steps,
          },
        }));
        // Lets future "level a bob to N" milestone achievements fire.
        get().checkAchievements();
        return true;
      },

      equip: (kind, id) => {
        set((s) => {
          const ownedList =
            kind === "pendulum"
              ? s.owned.pendulums
              : kind === "attachment"
                ? s.owned.attachments
                : kind === "site"
                  ? s.owned.sites
                  : kind === "skin"
                    ? ownedSkinsList(s.owned)
                    : ownedShapesList(s.owned);
          if (!ownedList.includes(id)) return s;
          const equipped: Equipped = { ...s.equipped };
          if (kind === "pendulum") equipped.pendulumId = id;
          if (kind === "attachment") equipped.attachmentId = id;
          if (kind === "site") equipped.siteId = id;
          if (kind === "skin") equipped.skinId = id;
          if (kind === "shape") equipped.shapeId = id;
          const cosmeticChange = kind === "skin" || kind === "shape";
          return {
            equipped,
            worldVersion: cosmeticChange ? s.worldVersion : s.worldVersion + 1,
          };
        });
      },

      pushModifier: (defId, now, addMsOverride) => {
        const def = MODIFIER_MAP.get(defId);
        if (!def) return;
        const addMs = addMsOverride ?? def.durationMs;
        if (addMs <= 0) return;
        const conflicts = conflictingModifierIds(defId);
        set((s) => {
          const existing = s.activeModifiers.find((m) => m.defId === defId);
          const others = s.activeModifiers.filter(
            (m) => m.defId !== defId && !conflicts.includes(m.defId)
          );
          // Clear any lingering conflicting buff (active or persistent) so the
          // mutually-exclusive size families never compound.
          const persistentBonuses = conflicts.length
            ? s.persistentBonuses.filter((b) => !conflicts.includes(b.defId))
            : s.persistentBonuses;
          // Speed Ramp's boost curve is tied to a fixed ramp window, and the
          // non-stacking buffs (e.g. bob-size) are one-at-a-time — both refresh
          // the timer to the base duration instead of extending/accumulating.
          if (defId === "speed-ramp" || isNonStackingModifier(defId)) {
            return {
              activeModifiers: [...others, { defId, expiresAt: now + def.durationMs }],
              persistentBonuses,
            };
          }
          const currentRemaining = existing
            ? Math.max(0, existing.expiresAt - now)
            : 0;
          const total = cappedAdditiveDuration(
            currentRemaining,
            addMs,
            modifierDurationCapMs(defId)
          );
          if (total <= 0) return { activeModifiers: others, persistentBonuses };
          return {
            activeModifiers: [...others, { defId, expiresAt: now + total }],
            persistentBonuses,
          };
        });
      },

      addPersistentBonus: (defId, now, durationMs) => {
        const def = MODIFIER_MAP.get(defId);
        if (!def) return;
        const layerMs = durationMs ?? def.durationMs;
        if (layerMs <= 0) return;
        const conflicts = conflictingModifierIds(defId);
        set((s) => {
          // Drop any conflicting buff so mutually-exclusive families don't
          // linger and compound across active + persistent layers.
          const basePersistent = conflicts.length
            ? s.persistentBonuses.filter((b) => !conflicts.includes(b.defId))
            : s.persistentBonuses;
          const activeModifiers = conflicts.length
            ? s.activeModifiers.filter((m) => !conflicts.includes(m.defId))
            : s.activeModifiers;
          // Non-stacking buffs keep a single refreshed persistent layer rather
          // than piling up duration each time the same token is grabbed.
          if (isNonStackingModifier(defId)) {
            const withoutSelf = basePersistent.filter((b) => b.defId !== defId);
            return {
              activeModifiers,
              persistentBonuses: clampPersistentBonuses(
                [...withoutSelf, { defId, expiresAt: now + layerMs }],
                now
              ),
            };
          }
          const currentTotal = sumPersistentRemainingMs(
            basePersistent,
            defId,
            now
          );
          const granted = cappedAdditiveDuration(
            currentTotal,
            layerMs,
            modifierDurationCapMs(defId)
          ) - currentTotal;
          if (granted <= 0) {
            if (!conflicts.length) return s;
            return {
              activeModifiers,
              persistentBonuses: clampPersistentBonuses(basePersistent, now),
            };
          }
          return {
            activeModifiers,
            persistentBonuses: clampPersistentBonuses(
              [
                ...basePersistent,
                { defId, expiresAt: now + granted },
              ],
              now
            ),
          };
        });
      },

      expireModifiers: (now) =>
        set((s) => {
          const activeModifiers = s.activeModifiers.filter((m) => m.expiresAt > now);
          const persistentBonuses = s.persistentBonuses.filter((b) => b.expiresAt > now);
          if (
            activeModifiers.length === s.activeModifiers.length &&
            persistentBonuses.length === s.persistentBonuses.length
          ) {
            return s;
          }
          return { activeModifiers, persistentBonuses };
        }),

      decayCombo: (now, decayMs) =>
        set((s) => {
          if (s.combo.count === 0) return s;
          if (now - s.combo.lastHitAt < decayMs) return s;
          return { combo: { count: 0, lastHitAt: s.combo.lastHitAt } };
        }),

      startRun: () => {
        const runsBefore = get().totalRuns;
        set((s) => {
          // The launch button is gated so this only fires when no run is
          // running, or when the current run is already stalled. In the latter
          // case we close out the previous run cleanly first so stats stay
          // accurate when the player triggers an early restart.
          // "Run Again" click means the player has either completed at least
          // one run, or is restarting a stalled run mid-flight. Both cases
          // show the "Run Again" label in the UI and both qualify for the
          // 70% lucky-drop roll. The very first Start Run does not.
          const isRunAgainLaunch = s.totalRuns > 0 || s.isRunning;
          const guaranteedFirstDrop =
            isRunAgainLaunch && Math.random() < RUN_AGAIN_GUARANTEED_DROP_CHANCE;
          const guaranteedFirstBuff =
            isRunAgainLaunch && Math.random() < RUN_AGAIN_GUARANTEED_BUFF_CHANCE;
          const burst = computeRunBurstMult(s.runCharge);
          const synergy = workshopSynergyMult(s.cachedTotalCps);
          return {
            ...closeRun(s),
            isRunning: true,
            runStartId: s.runStartId + 1,
            runMomentum: 0,
            runStats: emptyRunStats,
            combo: { count: 0, lastHitAt: 0 },
            runStalled: false,
            guaranteedFirstDrop,
            guaranteedFirstBuff,
            activeRunBurstMult: burst,
            activeWorkshopSynergyMult: synergy,
            runCharge: 0,
          };
        });
        const s = get();
        if (s.totalRuns > runsBefore) s.track("runs");
        s.checkAchievements();
      },

      hardEndRun: () => {
        const wasRunning = get().isRunning;
        set((s) => {
          return {
            ...closeRun(s),
            activeModifiers: [],
            persistentBonuses: [],
            // Ready golden tokens survive a hard reset — spend them first if
            // you want a clean slate. Reset the consume epoch so queued canvas
            // relaunches from a prior spend don't fire later.
            goldenTokenConsumeEpoch: 0,
            // No auto-launch: stop the run fully. The launch button becomes
            // available (isRunning false) so the player starts the next run.
            // Drop any unused first-drop/buff guarantee — it is re-rolled fresh
            // on the next Run Again, exactly like a natural end-of-run.
            guaranteedFirstDrop: false,
            guaranteedFirstBuff: false,
            isRunning: false,
            runMomentum: 0,
            combo: { count: 0, lastHitAt: 0 },
            runStalled: true,
            activeRunBurstMult: 1,
            activeWorkshopSynergyMult: 1,
            // Rebuild the arena from scratch, exactly like a fresh load: new
            // hit circles, whole walls, no debris / tokens / shards, rope
            // re-strung at rest, map mechanics (wind, bumpers) restarted, and
            // the camera pan back to default (pan isn't saved, so a reload
            // also starts there; zoom is a saved preference and stays).
            worldVersion: s.worldVersion + 1,
            cameraPanX: CAMERA_PAN_X_DEFAULT,
            cameraPanY: CAMERA_PAN_Y_DEFAULT,
          };
        });
        if (wasRunning) get().track("runs");
        get().checkAchievements();
      },

      endRun: () => {
        if (!get().isRunning) return;
        set((s) => ({
          ...closeRun(s),
          isRunning: false,
          runStalled: true,
          // Drop any unused first-drop guarantee at end-of-run so an unhit
          // run never silently funnels its bonus into the next launch — the
          // 70% roll is re-evaluated fresh every Run Again.
          guaranteedFirstDrop: false,
          // Likewise drop any unused buff guarantee — re-rolled each Run Again.
          guaranteedFirstBuff: false,
          activeRunBurstMult: 1,
          activeWorkshopSynergyMult: 1,
        }));
        get().track("runs");
        get().checkAchievements();
      },

      markRunStalled: () =>
        set((s) => (s.runStalled ? s : { runStalled: true })),

      claimGoldenToken: () => {
        set((s) => ({
          totalGoldenTokens: s.totalGoldenTokens + 1,
          pendingGoldenTokens: s.pendingGoldenTokens + 1,
        }));
        // Golden catch achievements (first-gleam, token-hoarder...) fire the
        // instant the physical pickup happens.
        get().checkAchievements();
      },

      // Spend one ready Golden Token. Refuses to fire if the player has no
      // charge or if there's no running pendulum to boost — we don't want a
      // wasted token on the menu/idle screen.
      spendGoldenToken: () => {
        const s = get();
        if (s.pendingGoldenTokens <= 0) return false;
        if (!s.isRunning) return false;
        set((prev) => ({
          pendingGoldenTokens: prev.pendingGoldenTokens - 1,
          goldenTokenConsumeEpoch: prev.goldenTokenConsumeEpoch + 1,
          totalGoldenSpent: prev.totalGoldenSpent + 1,
        }));
        // Re-check immediately so "token-spender" (and future spend-gated achs)
        // pop the toast while the player is still in the exciting moment.
        // (checkAchievements is a no-op if nothing new.)
        get().checkAchievements();
        return true;
      },

      // Hook for future meta-upgrades. Adds `ms` to the persisted bonus pool
      // that stretches every Golden Token's effect duration. Negative values
      // are clamped to keep the bonus non-negative.
      grantGoldenTokenBonus: (ms) =>
        set((s) => ({
          goldenTokenBonusMs: Math.max(0, s.goldenTokenBonusMs + ms),
        })),

      consumeFirstDropGuarantee: () => {
        const s = get();
        if (!s.guaranteedFirstDrop) return false;
        set({ guaranteedFirstDrop: false });
        return true;
      },

      consumeFirstBuffGuarantee: () => {
        const s = get();
        if (!s.guaranteedFirstBuff) return false;
        set({ guaranteedFirstBuff: false });
        return true;
      },

      setCameraZoom: (zoom) => set({ cameraZoom: clampCameraZoom(zoom) }),

      adjustCameraZoom: (factor) =>
        set((s) => ({ cameraZoom: clampCameraZoom(s.cameraZoom * factor) })),

      zoomAtScreenPoint: (factor, focalU, focalV) =>
        set((s) => {
          const z0 = s.cameraZoom;
          const z1 = clampCameraZoom(z0 * factor);
          if (z1 === z0) return {};
          // Keep the world point under (focalU, focalV) stationary across the
          // zoom change. worldX = (focalU - anchor) / zoom + anchor - panX, so
          // holding worldX constant gives panX += (focal - anchor)(1/z1 - 1/z0).
          const inv = 1 / z1 - 1 / z0;
          return {
            cameraZoom: z1,
            cameraPanX: s.cameraPanX + (focalU - ANCHOR.x) * inv,
            cameraPanY: s.cameraPanY + (focalV - ANCHOR.y) * inv,
          };
        }),

      panCamera: (screenDx, screenDy) =>
        set((s) => ({
          cameraPanX: s.cameraPanX + screenDx / s.cameraZoom,
          cameraPanY: s.cameraPanY + screenDy / s.cameraZoom,
        })),

      resetCameraPan: () =>
        set({ cameraPanX: CAMERA_PAN_X_DEFAULT, cameraPanY: CAMERA_PAN_Y_DEFAULT }),

      resetDisplaySettings: () =>
        set({
          cameraZoom: CAMERA_ZOOM_DEFAULT,
          cameraPanX: CAMERA_PAN_X_DEFAULT,
          cameraPanY: CAMERA_PAN_Y_DEFAULT,
        }),

      toggleAutoRun: () => set((s) => ({ autoRun: !s.autoRun })),
      toggleAutoToken: () => set((s) => ({ autoToken: !s.autoToken })),

      setLanguage: (lang) => set({ language: lang }),

      dismissTutorial: () => set({ tutorialSeen: true }),

      // --- Achievements --------------------------------------------------------
      unlockAchievement: (id) =>
        set((s) => {
          if (s.unlockedAchievements[id]) return s; // already unlocked
          const def = ACHIEVEMENTS.find((a) => a.id === id);
          if (!def) return s;
          return {
            unlockedAchievements: {
              ...s.unlockedAchievements,
              [id]: Date.now(),
            },
            lastAchievementUnlock: {
              id,
              ids: [id],
              seq: (s.lastAchievementUnlock?.seq ?? 0) + 1,
            },
          };
        }),

      checkAchievements: () =>
        set((s) => {
          const snapshot = {
            stats: s.stats,
            owned: s.owned,
            totalGoldenSpent: s.totalGoldenSpent,
            blackHoleCaptures: s.blackHoleCaptures,
            totalRuns: s.totalRuns,
            bestRunMomentum: s.bestRunMomentum,
            totalGoldenTokens: s.totalGoldenTokens,
            cachedTotalCps: s.cachedTotalCps,
            totalArcSurges: s.totalArcSurges,
            totalPerfects: s.totalPerfects,
            totalSpecials: s.totalSpecials,
            totalFevers: s.totalFevers,
            contractsDone: s.contractsDone,
            prestigeCount: s.prestigeCount,
            unlocked: s.unlockedAchievements,
          };
          const progressMap = getAllAchievementProgress(snapshot);
          const newly: Record<string, number> = {};
          let anyNew = false;
          for (const [id, p] of Object.entries(progressMap)) {
            if (p.unlocked && !s.unlockedAchievements[id]) {
              newly[id] = Date.now();
              anyNew = true;
            }
          }
          if (!anyNew) return s;
          return {
            unlockedAchievements: { ...s.unlockedAchievements, ...newly },
            // The toast queues the whole batch, one after the other.
            lastAchievementUnlock: {
              id: Object.keys(newly).pop()!,
              ids: Object.keys(newly),
              seq: (s.lastAchievementUnlock?.seq ?? 0) + 1,
            },
          };
        }),

      recordGoldenSpend: () =>
        set((s) => ({
          totalGoldenSpent: s.totalGoldenSpent + 1,
        })),

      recordBlackHoleCapture: () =>
        set((s) => ({
          blackHoleCaptures: s.blackHoleCaptures + 1,
        })),

      setAudioMasterVolume: (volume) =>
        set((s) => ({
          audio: { ...s.audio, masterVolume: clampVolume(volume) },
        })),

      setAudioSfxVolume: (volume) =>
        set((s) => ({
          audio: { ...s.audio, sfxVolume: clampVolume(volume) },
        })),

      setAudioUiVolume: (volume) =>
        set((s) => ({
          audio: { ...s.audio, uiVolume: clampVolume(volume) },
        })),

      setAudioMusicVolume: (volume) =>
        set((s) => ({
          audio: { ...s.audio, musicVolume: clampVolume(volume) },
        })),

      setAudioMuted: (muted) =>
        set((s) => ({ audio: { ...s.audio, muted } })),

      toggleAudioMuted: () =>
        set((s) => ({ audio: { ...s.audio, muted: !s.audio.muted } })),

      setAudioMusicEnabled: (enabled) =>
        set((s) => ({ audio: { ...s.audio, musicEnabled: enabled } })),

      setAudioAmbientEnabled: (enabled) =>
        set((s) => ({ audio: { ...s.audio, ambientEnabled: enabled } })),

      touchActive: (now) => set({ lastActiveAt: now }),

      applyIdleEarnings: (amount, reportMs) =>
        set((s) => {
          const gain = Math.max(0, Math.floor(amount));
          const next: Partial<GameState> = { lastActiveAt: Date.now() };
          if (gain > 0) {
            next.momentum = s.momentum + gain;
            // Crediting mid-run keeps the run's tally honest with the bank.
            next.runMomentum = s.isRunning ? s.runMomentum + gain : s.runMomentum;
            next.stats = {
              ...s.stats,
              totalMomentum: s.stats.totalMomentum + gain,
            };
          }
          if (reportMs > 0 && gain > 0) {
            next.lastIdleReport = {
              momentum: gain,
              ms: reportMs,
              seq: (s.lastIdleReport?.seq ?? 0) + 1,
            };
          }
          return next;
        }),

      reset: () =>
        set({
          momentum: 0,
          stats: initialStats,
          owned: initialOwned,
          equipped: initialEquipped,
          activeModifiers: [],
          persistentBonuses: [],
          combo: { count: 0, lastHitAt: 0 },
          worldVersion: 0,
          isRunning: false,
          runStartId: 0,
          runMomentum: 0,
          totalRuns: 0,
          bestRunMomentum: 0,
          runStalled: true,
          goldenTokenBonusMs: 0,
          totalGoldenTokens: 0,
          pendingGoldenTokens: 0,
          goldenTokenConsumeEpoch: 0,
          guaranteedFirstDrop: false,
          guaranteedFirstBuff: false,
          cameraZoom: CAMERA_ZOOM_DEFAULT,
          cameraPanX: CAMERA_PAN_X_DEFAULT,
          cameraPanY: CAMERA_PAN_Y_DEFAULT,
          audio: { ...DEFAULT_AUDIO_SETTINGS },
          idleRatePerSec: 0,
          lastActiveAt: 0,
          lastIdleReport: null,
          // Achievements reset (full wipe, consistent with new-game intent)
          unlockedAchievements: {},
          totalGoldenSpent: 0,
          blackHoleCaptures: 0,
          lastAchievementUnlock: null,
          itemLevels: {},
          generatorCounts: {},
          clickUpgradeLevels: {},
          baseClickPower: CLICKER_TUNING.baseClickPowerDefault,
          clickCombo: { count: 0, lastClickAt: 0 },
          runCharge: 0,
          cachedTotalCps: 0,
          arenaIdleRatePerSec: 0,
          activeRunBurstMult: 1,
          activeWorkshopSynergyMult: 1,
          arcSurgeUntil: 0,
          arcSurgeMult: CLICKER_TUNING.arcSurgeMult,
          lastArcSurgeSeq: 0,
          totalArcSurges: 0,
          ownedThemes: [DEFAULT_THEME_ID],
          themeId: DEFAULT_THEME_ID,
          prestigeCogs: 0,
          prestigeCount: 0,
          prestigeLifetimeMomentum: 0,
          globalUpgrades: [],
          perks: {},
          contracts: starterContracts(),
          contractsDone: 0,
          contractSwapAt: 0,
          totalPerfects: 0,
          totalSpecials: 0,
          totalFevers: 0,
          runStats: emptyRunStats,
          lastRunReport: null,
          lastContractPay: null,
          lastCookieGain: 0,
        }),
    }),
    {
      name: "pendulum-clicker-save",
      storage: gameSaveStorage,
      version: SAVE_VERSION,
      migrate: migrateSave,
      merge: (persistedState, currentState) => mergeSave(persistedState, currentState as GameState),
      partialize: (state) => ({
        momentum: state.momentum,
        stats: state.stats,
        owned: state.owned,
        equipped: state.equipped,
        totalRuns: state.totalRuns,
        bestRunMomentum: state.bestRunMomentum,
        goldenTokenBonusMs: state.goldenTokenBonusMs,
        totalGoldenTokens: state.totalGoldenTokens,
        pendingGoldenTokens: state.pendingGoldenTokens,
        // Surviving cross-run bonuses persist with the rest of the save so
        // a stack the player has built up isn't lost on reload (as time left:
        // expiresAt is on this page's clock).
        persistentBonuses: saveBonuses(state.persistentBonuses) as unknown as PersistentBonus[],
        audio: state.audio,
        cameraZoom: state.cameraZoom,
        autoRun: state.autoRun,
        autoToken: state.autoToken,
        language: state.language,
        tutorialSeen: state.tutorialSeen,
        // Idle accrual: keep the earn rate and the offline clock across reloads
        // so progress can be granted for time the page was fully closed.
        idleRatePerSec: state.idleRatePerSec,
        lastActiveAt: state.lastActiveAt,
        // Achievements (the core collection + the two feat counters)
        unlockedAchievements: state.unlockedAchievements,
        totalGoldenSpent: state.totalGoldenSpent,
        blackHoleCaptures: state.blackHoleCaptures,
        totalArcSurges: state.totalArcSurges,
        // Per-item levels persist with the rest of the save.
        itemLevels: state.itemLevels,
        generatorCounts: state.generatorCounts,
        clickUpgradeLevels: state.clickUpgradeLevels,
        baseClickPower: state.baseClickPower,
        runCharge: state.runCharge,
        cachedTotalCps: state.cachedTotalCps,
        arenaIdleRatePerSec: state.arenaIdleRatePerSec,
        ownedThemes: state.ownedThemes,
        themeId: state.themeId,
        prestigeCogs: state.prestigeCogs,
        prestigeCount: state.prestigeCount,
        prestigeLifetimeMomentum: state.prestigeLifetimeMomentum,
        globalUpgrades: state.globalUpgrades,
        perks: state.perks,
        contracts: state.contracts,
        contractsDone: state.contractsDone,
        contractSwapAt: state.contractSwapAt,
        totalPerfects: state.totalPerfects,
        totalSpecials: state.totalSpecials,
        totalFevers: state.totalFevers,
      }),
    }
  )
);
