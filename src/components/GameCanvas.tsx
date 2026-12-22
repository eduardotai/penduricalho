import { useEffect, useRef } from "react";
import Matter from "matter-js";
import { useGameStore, CAMERA_ZOOM_MIN, COMBO_DECAY_MS } from "../state/store";
import { globalIncomeMult, scaleFlatBonus } from "../game/prestige";
import {
  applyInterpolation,
  createInterpSnapshot,
  restoreBodies,
  runnerAlpha,
  snapshotBodies,
} from "../game/renderInterp";
import {
  resolveEquippedCosmetics,
  useEquippedAttachment,
  useEquippedPendulum,
  useEquippedSite,
  getAchievementMomentumMult,
} from "../state/selectors";
import {
  createEngine,
  destroyEngine,
  setGravity,
  applyAmbientForce,
  createWallField,
  createRingObstacles,
  destroyWallField,
  regenerateWallField,
  findWallByBody,
  damageWall,
  type BoundarySide,
  type BoundaryWall,
} from "../game/engine";
import {
  bobRadius,
  buildPendulum,
  destroyPendulum,
  setPendulumWeightScale,
  setBobRadiusScale,
  setRopeLengthScale,
  getEffectiveBobRadius,
  getOrderedBobBodies,
  positionChainBobs,
  tickAttachmentPhysics,
  attachmentConstraintIterations,
  enforceRopeStretchLimit,
  propagateRopeWhip,
  resetPendulumToRest,
  settleEmptyRope,
  dampPendulumMotion,
  settlePendulumTowardRest,
  applySpeedRampDelta,
  clampAngularVelocity,
  snapRope,
  restoreRope,
  teleportRig,
  rigReach,
  feedBeltRope,
  reelBeltRope,
  resetBeltPayout,
  isBeltTunnelAttachment,
  resetBeltVirtual,
  type PendulumHandle,
} from "../game/pendulum";
import {
  GRAB_DAMPING,
  GRAB_STIFFNESS,
  pickGrabTarget,
  pushPointerSample,
  throwVelocity,
  type GrabTarget,
  type PointerSample,
} from "../game/ropeGrab";
import {
  chaosBounds,
  frenzyMultipliers as frenzyStatMultipliers,
  gildZone,
  nearestZones,
  pushTrail,
  singularityScale,
  zonesInRadius,
  zonesOnTrail,
  type TrailPoint,
  lerpChaos,
  rollChaosTargets,
} from "../game/bobBehaviors";
import {
  applyGust,
  bumperOrbitRadius,
  bumperPositions,
  createBumperField,
  createGustSchedule,
  gustAt,
  springRebound,
  conveyorAt,
  magnetPulseAt,
  shiftZones,
  tideAt,
  type GustState,
} from "../game/mapMechanics";
import {
  drawConveyorChevrons,
  drawMagnetPulse,
  drawMapGauge,
  drawBumpers,
  drawMapHint,
  drawSpringWalls,
  drawWindIndicator,
  drawWindStreaks,
} from "../game/renderMechanics";
import { PENDULUMS } from "../data/pendulums";
import { activeRigCombo } from "../data/combos";
import { resolveRopeMaterial, durabilityDrainPerSec, ropeChargeMult } from "../game/rope";
import {
  destroyHitZones,
  clearZonesAround,
  generateHitZones,
  regenerateHitZones,
  relocateZone,
  setZoneOrb,
  spawnExtraZones,
  sweptCircleHit,
  type HitZoneField,
  type HitZoneHandle,
} from "../game/hitZones";
import { aggregateEffects, getSpeedRampMultiplier } from "../game/modifiers";
import { createManeuverDetector } from "../game/maneuvers";
import {
  createTokenField,
  destroyTokenField,
  findTokenByBody,
  isTokenBody,
  reapTokens,
  spawnToken,
  tickTokens,
  type TokenField,
  type TokenHandle,
} from "../game/tokens";
import {
  GOLDEN_TOKEN_BASE_DURATION_MS,
  rollRandomToken,
  rollRandomBuffToken,
} from "../data/tokens";
import { playGameSound } from "../audio/soundMap";
import {
  applyShake,
  drawEffects,
  drawFeverFrame,
  drawHitZones,
  drawMotionTrail,
  drawPendulum,
  drawPerfectWindow,
  drawScreenBackdrop,
  drawSiteAnchor,
  drawTokens,
  drawWalls,
  drawObstacles,
  drawBlackHole,
  drawEchoBobs,
  drawCometTrail,
  drawBeltTunnel,
  type RenderContext,
  type EchoBobRender,
} from "../game/render";
import {
  advanceTunnelProgress,
  applyBeltLaunchKick,
  applyBeltTunnelContainment,
  applyStrictConveyorRail,
  generateBeltTunnelPath,
  sampleTunnel,
  sampleTunnelTangent,
  type BeltTunnelPath,
} from "../game/beltTunnel";
import {
  applyWorldCamera,
  computeViewTransform,
  screenToWorld,
  visibleWorldRect,
  zoneSpawnRect,
  type ViewTransform,
} from "../game/viewTransform";
import { canvasDpr } from "../game/canvasResolution";
import {
  ANCHOR,
  CAMERA_ZOOM_DEFAULT,
  COLLISION,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
  WORLD_SCALE,
} from "../game/worldConstants";
import {
  createEffectsState,
  emitHit,
  emitBeam,
  emitRing,
  emitManeuver,
  tickEffects,
} from "../game/effects";
import { itemScoreMult } from "../game/levels";
import { formatNumber } from "../lib/formatNumber";
import { clickUpgradeMultFromLevels, CLICKER_TUNING } from "../game/clickerEconomy";
import { comboMilestoneBonus, comboScoreMult, comboTier, addFever, createFever, feverNeed, isFever, resetFeverRun, FEVER } from "../game/comboTiers";
import {
  PULSE,
  angleFromBottom,
  canPulse,
  createPulse,
  dashVelocity,
  isPerfectPulse,
  pulseVelocity,
  rechargePulse,
} from "../game/pulse";
import { ORB_MAP, ORB_TUNING, rollOrbKind, specialOrbChance, type OrbKind } from "../game/orbs";
import { perkEffects } from "../data/perks";
import { CLICK_UPGRADES } from "../data/clickUpgrades";
import { publishRunFx, useRunFx } from "../state/runFx";
import { primaryAction } from "../state/primaryAction";
import { useUiPrefs } from "../state/uiPrefs";
import { useT, useLang, locName } from "../i18n";

const RUN_END_SPEED_THRESHOLD = 0.45;
const RUN_END_IDLE_MS = 1500;
const AUTO_RUN_DELAY_MS = 1500;
// Hand-swing grab zone: how forgiving the press target is around the rig. You
// don't aim at the bob — pressing anywhere in a soft zone near the rope+bob
// grabs it. `GRAB_PAD_PX` pads every body on the rig (bob, chain bobs, rope
// nodes); `GRAB_ROPE_CORRIDOR_PX` is the half-width of a corridor running the
// length of the pivot→bob line, so a press alongside the rope (not just on a
// node) still catches. Both are CSS pixels, converted to world units at the
// live zoom so the on-screen feel stays constant at any camera distance.
const GRAB_PAD_PX = 46;
const GRAB_ROPE_CORRIDOR_PX = 40;
// Mid-swing, a press near the rig only turns into a grab once it is held this
// long or dragged this far; a quick tap is a Pulse and must not brake the bob.
const LIVE_GRAB_HOLD_MS = 150;
const LIVE_GRAB_MOVE_PX = 10;
// Longest press that still counts as a tap.
const TAP_MS = 300;
// Longest frame-to-frame move that is swept for orb hits. Anything longer is a
// teleport or a re-strung rope, not a path the bob travelled.
const SWEEP_MAX_JUMP = 480;
const TRAIL_MS = 260;
const CLICK_UPGRADE_EFFECTS = Object.fromEntries(CLICK_UPGRADES.map((u) => [u.id, u.effect]));
// Grace window after a Mechanic Belt ejects its bob at the conveyor exit, during
// which the escape check can't hard-end the run — lets the thrown bob fly its
// full arc / bounce around the cage instead of being reset the instant it clips
// past the field margin.
const BELT_EJECT_FLY_MS = 2200;
// Once the pendulum's fastest bob drops below this for STALL_TIME_MS while
// still in a run, we treat the run as "no more circles reachable" — the
// pendulum is clearly decelerating and unlikely to land more hits. We use this
// to enable the "Run Again" button before the full auto end-of-run kicks in.
const STALL_SPEED_THRESHOLD = 2.5;
const STALL_TIME_MS = 350;
// Earth-like air resistance for the spent swing. Instead of a hard binary
// "stall switch" that suddenly clamps onto the rig (and yanks the soft rope
// into a bounce that registers as a phantom maneuver), we apply a smooth,
// speed-aware decay every frame: barely felt at full swing, easing up only as
// the rig naturally winds down. The bobs' built-in frictionAir handles the
// high-speed regime; this just settles the soft-rope jitter at low speeds.
//   `SETTLE_REF_SPEED` — above this max-bob-speed, no extra drag is applied.
//   `SETTLE_PEAK_RATE` — decay constant (1/s) at zero speed; ~0.55s time
//     constant settles the rig cleanly without an abrupt brake.
const SETTLE_REF_SPEED = 4.0;
const SETTLE_PEAK_RATE = 1.8;
// Velocity damping alone can't kill the rope's gravity-vs-constraint trade-back
// — the bob keeps "bouncing" against the spring even after KE is gone. So once
// the rig is genuinely slow we *also* lerp every rope node and the bob toward
// their hanging rest positions, neutralizing the potential-energy oscillation
// directly. The blend is feathered against `SETTLE_REST_THRESHOLD` so it's
// imperceptible while the swing still has any real motion left, and only locks
// the rope in place once the rig has effectively stopped.
//   `SETTLE_REST_THRESHOLD` — max-bob-speed below which the lerp engages.
//   `SETTLE_REST_RATE` — per-second pull toward rest at zero speed (1/s).
const SETTLE_REST_THRESHOLD = 0.7;
const SETTLE_REST_RATE = 6;
// Hit-stop: brief whole-scene freeze on contact to sell the impact. Physics
// and effects both pause for this many ms, but no velocity is shed — the bob
// resumes with the exact same momentum (and twist) it had at impact.
// Only one pulse per burst: rapid multi-zone contacts must not stack freezes.
const HIT_STOP_MS = 28;
const HIT_STOP_COOLDOWN_MS = 90;
// Durability restored by collecting a Rope Patch token (fraction of full).
// Nerfed (was 0.35) to offset the now-uncapped Piercer/TP powers: repairs are
// rarer (see tokens.ts drop weight) and heal less, so the rope economy stays
// the limiter even though the signature effects fire the whole run.
const REPAIR_AMOUNT = 0.18;
// --- Breakable-wall (Bumper Cage) tuning ---
// Minimum freed-bob speed to count as a "slam" worth a bumper kick / break.
const WALL_HIT_MIN_SPEED = 3.5 * WORLD_SCALE;
// Velocity multiplier on a normal bounce vs. a wall-shattering hit.
const WALL_BOUNCE_BOOST = 1.22;
const WALL_BREAK_BOOST = 1.5;
// Ring segments in The Layers can report several contacts in the same impact
// burst. Keep the ricochet lively, but prevent compounded boosts from launching
// the bob into unstable tunneling speeds.
const WALL_BOUNCE_MAX_SPEED = 55 * WORLD_SCALE;
const RING_WALL_BOUNCE_MAX_SPEED = 38 * WORLD_SCALE;
const RING_MULTI_HIT_COOLDOWN_MS = 45;
// Flat momentum bonus for shattering a wall.
const WALL_BREAK_BONUS = 70;
/** Bodies that moved further than this in one step were teleported: draw them as-is. */
const INTERP_MAX_JUMP = 160;
// Breakable Bob shed pieces chip walls slowly — ~3 shard slams ≈ one full bob hit.
const WALL_SHARD_DAMAGE = 1 / 3;
// How far past the field edge a freed bob must drift to count as "escaped".
// Once every bob is out (and the rope has snapped), the run is over: there's
// nothing left to achieve, so we end it and light up Run Again.
const FIELD_ESCAPE_MARGIN = 240;
// Multiplier circles spawned per Golden Token spend. Scales with site density
// so the starter workshop cannot snowball into a late-game playfield.
function bonusZonesPerGolden(hitZoneCount: number): number {
  if (hitZoneCount < 130) return 10;
  if (hitZoneCount < 230) return 14;
  return 20;
}

export default function GameCanvas() {
  const t = useT();
  const lang = useLang();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<ViewTransform>({
    displayWidth: VIRTUAL_WIDTH,
    displayHeight: VIRTUAL_HEIGHT,
    coverScale: 1,
    fitX: 0,
    fitY: 0,
  });
  // Orientation-aware framing: set true the first time the player touches the
  // camera (wheel/pinch/drag) so we stop auto-fitting the default zoom on resize.
  const userAdjustedCameraRef = useRef(false);
  // Tracks the last zoom we auto-applied, so a portrait↔landscape rotation can
  // re-fit even though the stored zoom no longer equals the persisted default.
  const lastAutoZoomRef = useRef<number | null>(null);
  const pendulumHandleRef = useRef<PendulumHandle | null>(null);
  const prepRunPendingRef = useRef(false);
  // Direct manipulation: while the player is grabbing the bob (mouse or touch)
  // this holds the captured pointer id and its current target position in world
  // coordinates. The simulation effect springs the grabbed bob toward this
  // point each frame, so the rope can be swung by hand. `null` when not held.
  const dragRef = useRef<{ pointerId: number; worldX: number; worldY: number } | null>(null);
  // Set when a manual grab starts a fresh run, so the launch handler skips its
  // automatic slingshot impulse and lets the player's drag drive the swing.
  const suppressLaunchImpulseRef = useRef(false);
  // Counts how many Golden Token spends are queued up waiting for the frame
  // loop to apply them. We process at most one per frame so back-to-back
  // spends each produce their own visible re-launch impulse, but rapid
  // presses between renders still all land (using lastTokenEpochRef to
  // diff against the previously-observed epoch).
  const tokenLaunchPendingRef = useRef(0);
  const lastTokenEpochRef = useRef(0);

  const pendulum = useEquippedPendulum();
  const attachment = useEquippedAttachment();
  const site = useEquippedSite();
  // Rig combo (bob + line set) bonus, or null. Gear changes rebuild the world,
  // so every closure below sees the current pair.
  const rigCombo = activeRigCombo(pendulum.id, attachment.id);
  const worldVersion = useGameStore((s) => s.worldVersion);
  const runStartId = useGameStore((s) => s.runStartId);
  const goldenTokenConsumeEpoch = useGameStore((s) => s.goldenTokenConsumeEpoch);
  const isRunning = useGameStore((s) => s.isRunning);
  const runStalled = useGameStore((s) => s.runStalled);
  const autoRun = useGameStore((s) => s.autoRun);
  const autoToken = useGameStore((s) => s.autoToken);
  const pendingGoldenTokens = useGameStore((s) => s.pendingGoldenTokens);
  const effectText = t.effects;

  useEffect(() => {
    if (runStartId === 0) return;
    prepRunPendingRef.current = true;
  }, [runStartId]);

  // Auto-Run: kick a new run as soon as the launch button would be available —
  // either no run is active or the current run has stalled past the point of
  // landing more hits. We don't wait for the hard end-of-run because the
  // stalled tail is just dead air for the player.
  useEffect(() => {
    const canLaunch = !isRunning || runStalled;
    if (!autoRun || !canLaunch) return;
    const id = window.setTimeout(() => {
      useGameStore.getState().startRun();
    }, AUTO_RUN_DELAY_MS);
    return () => clearTimeout(id);
  }, [autoRun, isRunning, runStalled]);

  // Auto-Token: any time a ready golden token sits in the slot during a live
  // run, spend it immediately. spendGoldenToken increments the consume epoch
  // which the existing handler turns into a re-launch on the next frame.
  useEffect(() => {
    if (!autoToken || !isRunning || pendingGoldenTokens <= 0) return;
    useGameStore.getState().spendGoldenToken();
  }, [autoToken, isRunning, pendingGoldenTokens]);

  useEffect(() => {
    if (goldenTokenConsumeEpoch === 0) {
      lastTokenEpochRef.current = 0;
      tokenLaunchPendingRef.current = 0;
      return;
    }
    const delta = goldenTokenConsumeEpoch - lastTokenEpochRef.current;
    if (delta > 0) {
      tokenLaunchPendingRef.current += delta;
      lastTokenEpochRef.current = goldenTokenConsumeEpoch;
    }
  }, [goldenTokenConsumeEpoch]);

  useEffect(() => {
    function onWheel(e: WheelEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [data-no-camera-zoom]")) return;
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.92 : 1.08;
      userAdjustedCameraRef.current = true;
      useGameStore.getState().adjustCameraZoom(factor);
    }
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    // Multi-touch camera gestures plus the desktop space+drag fallback. All
    // coordinates are CSS display pixels (matching viewTransform's fit/cover),
    // so pan tracks the finger 1:1 regardless of devicePixelRatio.
    const PAN_THRESHOLD = 6; // css px before a press turns into a pan
    let downAt = 0;
    // Press near a live rig that hasn't decided yet: tap (Pulse) or hold (grab).
    let pendingGrab: { pointerId: number; pt: { x: number; y: number }; timer: number } | null = null;
    const pointers = new Map<number, { x: number; y: number }>();
    let panning = false; // a single-pointer pan gesture is active
    let panStarted = false; // crossed the movement threshold (touch) / immediate (mouse)
    let downPoint = { x: 0, y: 0 };
    let lastPan = { x: 0, y: 0 };
    let pinchPrevDist = 0;
    let pinchPrevMid = { x: 0, y: 0 };

    function blockedTarget(target: EventTarget | null) {
      return (target as HTMLElement | null)?.closest?.(
        "input, textarea, select, [data-no-camera-zoom]"
      );
    }

    function cssPoint(clientX: number, clientY: number) {
      const rect = canvas!.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return { x: clientX - rect.left, y: clientY - rect.top };
    }

    function resetCursor() {
      container!.style.cursor = "";
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.code !== "Space" || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select")) return;
      // Menus and the title card own the keyboard while they are open.
      if (document.querySelector('[role="dialog"], [data-testid="title-screen"]')) return;
      // A button reached with Tab keeps its native Space behaviour.
      if (target?.closest?.("button, a, [role=button]")) return;
      e.preventDefault();
      if (!e.repeat) primaryAction();
    }

    // A mouse click leaves its button focused, and Space would then press that
    // button again instead of pulsing. Keyboard clicks have detail 0 and keep focus.
    function onDocClick(e: MouseEvent) {
      if (e.detail === 0) return;
      const button = (e.target as HTMLElement | null)?.closest?.("button");
      if (button && !button.closest('[role="dialog"]')) button.blur();
    }

    function liveSwing() {
      const s = useGameStore.getState();
      return s.isRunning && !s.runStalled;
    }

    function clearPendingGrab() {
      if (pendingGrab) window.clearTimeout(pendingGrab.timer);
      pendingGrab = null;
    }

    function worldAtScreen(pt: { x: number; y: number }) {
      const store = useGameStore.getState();
      return screenToWorld(
        pt.x,
        pt.y,
        viewRef.current,
        ANCHOR,
        store.cameraZoom,
        store.cameraPanX,
        store.cameraPanY
      );
    }

    function startBobDrag(pointerId: number, world: { x: number; y: number }) {
      dragRef.current = { pointerId, worldX: world.x, worldY: world.y };
      container!.style.cursor = "grabbing";
    }

    function nearRig(pt: { x: number; y: number }) {
      const handle = pendulumHandleRef.current;
      if (!handle || handle.snapped) return false;
      if (isBeltTunnelAttachment(handle.attachment)) return false;
      const tip = handle.bobs[handle.bobs.length - 1];
      if (!tip) return false;

      const world = worldAtScreen(pt);
      const store = useGameStore.getState();
      const worldPerPx = 1 / (viewRef.current.coverScale * store.cameraZoom);
      const pad = GRAB_PAD_PX * worldPerPx;
      const corridor = GRAB_ROPE_CORRIDOR_PX * worldPerPx;
      const bobR = getEffectiveBobRadius(handle);

      const grabbable: Matter.Body[] = [
        ...handle.bobs,
        ...handle.chainBobs,
        ...handle.ropeSegments,
      ];
      let near = false;
      for (const b of grabbable) {
        const r = (b.circleRadius ?? bobR) + pad;
        if (Math.hypot(world.x - b.position.x, world.y - b.position.y) <= r) {
          near = true;
          break;
        }
      }
      if (!near) {
        const pivot = handle.pivot.position;
        const abx = tip.position.x - pivot.x;
        const aby = tip.position.y - pivot.y;
        const abLen2 = abx * abx + aby * aby || 1;
        let t = ((world.x - pivot.x) * abx + (world.y - pivot.y) * aby) / abLen2;
        t = Math.max(0, Math.min(1, t));
        const cx = pivot.x + abx * t;
        const cy = pivot.y + aby * t;
        if (Math.hypot(world.x - cx, world.y - cy) <= corridor + bobR) {
          near = true;
        }
      }
      return near;
    }

    function onPointerDown(e: PointerEvent) {
      if (blockedTarget(e.target)) return;
      const pt = cssPoint(e.clientX, e.clientY);
      if (!pt) return;
      // Grabbing the bob/rope outranks camera control: the hand-swing is how
      // an idle rig gets launched (the drag spring's startRun fires once the
      // constraint attaches), so it must win over pan/pinch on mouse and touch.
      if (e.button === 0 && pointers.size === 0 && nearRig(pt)) {
        e.preventDefault();
        container!.setPointerCapture?.(e.pointerId);
        if (!liveSwing()) {
          startBobDrag(e.pointerId, worldAtScreen(pt));
          return;
        }
        clearPendingGrab();
        const pointerId = e.pointerId;
        pendingGrab = {
          pointerId,
          pt,
          timer: window.setTimeout(() => {
            if (pendingGrab?.pointerId !== pointerId) return;
            startBobDrag(pointerId, worldAtScreen(pendingGrab.pt));
            pendingGrab = null;
          }, LIVE_GRAB_HOLD_MS),
        };
        downPoint = pt;
        return;
      }
      if (e.button === 2) return;

      pointers.set(e.pointerId, pt);
      container!.setPointerCapture?.(e.pointerId);
      e.preventDefault();

      if (pointers.size === 1) {
        panning = true;
        downPoint = pt;
        lastPan = pt;
        downAt = e.button === 0 ? performance.now() : 0; // only the main button taps
        panStarted = false; // a short press is a tap; it pans once it moves
      } else if (pointers.size === 2) {
        // Two fingers down — switch from pan to pinch.
        panning = false;
        panStarted = false;
        const [a, b] = [...pointers.values()];
        pinchPrevDist = Math.hypot(a.x - b.x, a.y - b.y);
        pinchPrevMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      }
    }

    function onPointerMove(e: PointerEvent) {
      const drag = dragRef.current;
      if (drag && drag.pointerId === e.pointerId) {
        const pt = cssPoint(e.clientX, e.clientY);
        if (!pt) return;
        const store = useGameStore.getState();
        const world = screenToWorld(
          pt.x,
          pt.y,
          viewRef.current,
          ANCHOR,
          store.cameraZoom,
          store.cameraPanX,
          store.cameraPanY
        );
        drag.worldX = world.x;
        drag.worldY = world.y;
        return;
      }
      if (pendingGrab?.pointerId === e.pointerId) {
        const pt = cssPoint(e.clientX, e.clientY);
        if (!pt) return;
        pendingGrab.pt = pt;
        if (Math.hypot(pt.x - downPoint.x, pt.y - downPoint.y) > LIVE_GRAB_MOVE_PX) {
          clearPendingGrab();
          startBobDrag(e.pointerId, worldAtScreen(pt));
        }
        return;
      }
      if (!pointers.has(e.pointerId)) return;
      const pt = cssPoint(e.clientX, e.clientY);
      if (!pt) return;
      pointers.set(e.pointerId, pt);
      const view = viewRef.current;
      const cover = view.coverScale;
      const store = useGameStore.getState();

      if (pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (pinchPrevDist > 0) {
          userAdjustedCameraRef.current = true;
          const factor = dist / pinchPrevDist;
          if (factor !== 1) {
            const focalU = (mid.x - view.fitX) / cover;
            const focalV = (mid.y - view.fitY) / cover;
            store.zoomAtScreenPoint(factor, focalU, focalV);
          }
          const mdx = mid.x - pinchPrevMid.x;
          const mdy = mid.y - pinchPrevMid.y;
          if (mdx !== 0 || mdy !== 0) store.panCamera(mdx / cover, mdy / cover);
        }
        pinchPrevDist = dist;
        pinchPrevMid = mid;
        return;
      }

      if (!panning) return;
      if (!panStarted) {
        if (Math.hypot(pt.x - downPoint.x, pt.y - downPoint.y) < PAN_THRESHOLD) return;
        panStarted = true;
        container!.style.cursor = "grabbing";
        lastPan = pt; // reset origin so the camera doesn't jump by the threshold
        return;
      }
      const dx = pt.x - lastPan.x;
      const dy = pt.y - lastPan.y;
      lastPan = pt;
      if (dx !== 0 || dy !== 0) {
        userAdjustedCameraRef.current = true;
        store.panCamera(dx / cover, dy / cover);
      }
    }

    function endPointer(e: PointerEvent) {
      if (pendingGrab?.pointerId === e.pointerId) {
        clearPendingGrab();
        if (e.type === "pointerup" && liveSwing()) primaryAction();
        return;
      }
      if (dragRef.current?.pointerId === e.pointerId) {
        dragRef.current = null;
        container!.releasePointerCapture?.(e.pointerId);
        resetCursor();
        return;
      }
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      container!.releasePointerCapture?.(e.pointerId);
      if (pointers.size === 0 && !panStarted && e.type === "pointerup") {
        // Tap on the open field: Pulse. Never launches, so a stray tap between
        // runs can't throw away the layout the player is looking at.
        if (downAt > 0 && performance.now() - downAt <= TAP_MS && liveSwing()) primaryAction();
      }
      if (pointers.size === 1) {
        // One finger lifted after a pinch — resume single-finger pan.
        const [p] = [...pointers.values()];
        panning = true;
        panStarted = true;
        downPoint = p;
        lastPan = p;
        pinchPrevDist = 0;
      } else if (pointers.size === 0) {
        panning = false;
        panStarted = false;
        pinchPrevDist = 0;
        resetCursor();
      }
    }

    function onBlur() {
      panning = false;
      panStarted = false;
      pointers.clear();
      pinchPrevDist = 0;
      dragRef.current = null;
      clearPendingGrab();
      resetCursor();
    }

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onDocClick);
    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", endPointer);
    container.addEventListener("pointercancel", endPointer);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onDocClick);
      clearPendingGrab();
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", endPointer);
      container.removeEventListener("pointercancel", endPointer);
      window.removeEventListener("blur", onBlur);
      resetCursor();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const container = containerRef.current!;

    // Auto-frame the playfield for the current aspect ratio: portrait screens
    // crop the wide (1.6:1) world heavily at the desktop default zoom, so fit the
    // full world width — but never zoom in past the tuned default. Only runs
    // while the player hasn't manually adjusted the camera; once they pinch/drag
    // we leave their framing alone.
    function applyAutoFitZoom(view: ViewTransform) {
      if (userAdjustedCameraRef.current) return;
      const store = useGameStore.getState();
      const z = store.cameraZoom;
      const ours = lastAutoZoomRef.current;
      // Respect a returning player's persisted custom zoom: only auto-fit from
      // the default, or from a value we set ourselves on a previous resize.
      if (z !== CAMERA_ZOOM_DEFAULT && (ours === null || Math.abs(z - ours) > 1e-4)) {
        return;
      }
      const fit = Math.min(
        CAMERA_ZOOM_DEFAULT,
        Math.max(CAMERA_ZOOM_MIN, view.displayWidth / (view.coverScale * VIRTUAL_WIDTH))
      );
      lastAutoZoomRef.current = fit;
      if (Math.abs(fit - z) > 1e-4) store.setCameraZoom(fit);
    }

    function resizeCanvas() {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      const dpr = canvasDpr(w, h, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const view = computeViewTransform(w, h, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
      viewRef.current = view;
      applyAutoFitZoom(view);
    }

    resizeCanvas();
    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(container);

    const engineHandle = createEngine(VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    setGravity(engineHandle, site.gravity);
    // A store action that bumps worldVersion (Hard End Run) is applied before
    // React tears this world down. Until the cleanup runs, freeze it: no
    // physics steps, no collisions, no zone hits or token pickups that would
    // leak combo / modifiers into the fresh arena.
    const builtWorldVersion = worldVersion;
    function worldIsStale(): boolean {
      if (useGameStore.getState().worldVersion === builtWorldVersion) return false;
      Matter.Runner.stop(engineHandle.runner);
      return true;
    }
    // Boundary walls only matter for the bobs freed by a rope snap — a strung
    // pendulum never reaches them. A wall-less site ("none") lets the freed
    // bobs fly off into the void; a breakable site lets them shatter the walls
    // for an extra impulse before they can escape.
    // Wall durability scales with the rig's bob weight — heavier bobs face
    // proportionally tougher walls.
    const wallField = createWallField(
      engineHandle.world,
      VIRTUAL_WIDTH,
      VIRTUAL_HEIGHT,
      site.wallShape === "rings" ? "none" : site.walls ?? "none",
      pendulum.weight,
      site.cageScale ?? 1,
      site.wallDurabilityMult ?? 1
    );
    // A wall-less site (the Workshop) keeps its snapped rig on display — empty
    // rope, bobs gone — between runs instead of auto-restoring it.
    let wallless = wallField.walls.length === 0;

    // Layers map: concentric ring walls centered on the mount, so the bob's
    // orbit threads through their rotating gaps. Stored on the wall field so
    // they're drawn each frame and torn down with everything else on unmount.
    const RING_THICKNESS = Math.round(12 * WORLD_SCALE);
    if (site.wallShape === "rings") {
      // Vary the layer count run-to-run (one of the middle rings drops out at
      // random), on top of the randomized radii, so no two runs look alike.
      const baseRings = site.ringCount ?? 5;
      const ringCount = baseRings - (Math.random() < 0.5 ? 1 : 0); // baseRings or one fewer
      const ringField = createRingObstacles(
        engineHandle.world,
        ANCHOR,
        ringCount,
        Math.round(110 * WORLD_SCALE), // innermost ring radius (design px × world scale)
        Math.round(580 * WORLD_SCALE), // outermost ring radius → external ring near the edge
        RING_THICKNESS,
        pendulum.weight,
        site.wallDurabilityMult ?? 1,
        2.3, // falloff > 1: inner/middle rings cluster, wide empty band before the edge ring
        Math.round(48 * WORLD_SCALE) // min center-to-center spacing so clustered rings never glue together
      );
      wallField.obstacles = ringField.walls;
      wallField.rings = ringField.rings;
      wallField.ringCenter = ANCHOR;
      wallField.breakable = site.walls === "breakable";
      wallless = wallField.walls.length === 0 && wallField.obstacles.length === 0;
    }

    // Longest single-step travel that can still be a real tunnel (a bob can at
    // most shoot clear across the ring field's diameter in one step). Anything
    // longer is a teleport / rope re-string, which the swept guards must ignore.
    const ringMaxTravel = wallField.rings.length
      ? Math.max(...wallField.rings.map((r) => r.radius)) * 2.2
      : 0;

    const ropeMaterial = resolveRopeMaterial(attachment);

    const pendulumHandle: PendulumHandle = buildPendulum(
      engineHandle.world,
      pendulum,
      attachment,
      ANCHOR,
      1
    );
    pendulumHandleRef.current = pendulumHandle;
    // Long segmented ropes need more solver passes than the engine's default 4.
    engineHandle.engine.constraintIterations = attachmentConstraintIterations(pendulumHandle);

    const pendulumReach =
      attachment.length + pendulum.bobSpacing * Math.max(0, pendulum.bobCount - 1);
    const [, zoneRmax] = site.hitZoneRadius;
    const spawnClearance = Math.max(zoneRmax, bobRadius(pendulum));

    // Spawn hit circles across the cage. At cageScale 1 the cage matches the
    // playfield, so circles cover the whole field. On bigger cages
    // (cageScale > 1) most of the cage is off camera, so circles spawn in the
    // on-screen part of it instead (see zoneSpawnRect), re-measured every run.
    const cageBounds = wallField.bounds;
    const zoneSpawnBounds = () => {
      const cam = useGameStore.getState();
      return zoneSpawnRect(
        {
          x: cageBounds.minX,
          y: cageBounds.minY,
          w: cageBounds.maxX - cageBounds.minX,
          h: cageBounds.maxY - cageBounds.minY,
        },
        visibleWorldRect(viewRef.current, ANCHOR, cam.cameraZoom, cam.cameraPanX, cam.cameraPanY),
        site.cageScale ?? 1
      );
    };
    const field: HitZoneField = generateHitZones(
      engineHandle.world,
      site,
      zoneSpawnBounds(),
      ANCHOR,
      pendulumReach,
      spawnClearance
    );
    // Nothing may sit under the hanging rig when the world is built (fresh
    // load, equipment swap, Hard End Run): the idle bob would "hit" those
    // circles on its first frame, scoring combo and dropping tokens before
    // the player did anything.
    clearZonesAround(
      field,
      getOrderedBobBodies(pendulumHandle).map((b) => ({ x: b.position.x, y: b.position.y })),
      getEffectiveBobRadius(pendulumHandle),
      pendulumReach,
      spawnClearance
    );

    // Perk levels only change between runs (Prestige window), so one read per
    // launch is enough.
    let perks$ = perkEffects(useGameStore.getState().perks);
    const maxPulseCharges = () => PULSE.baseCharges + perks$.bonusCharges;
    const rollOrb = (handle: HitZoneHandle) =>
      setZoneOrb(handle, rollOrbKind(specialOrbChance((site.specialOrbMult ?? 1) * perks$.orbMult)));
    for (const h of field.zones) rollOrb(h);

    // --- Pulse, Fever and chained pops (reset on every launch) ---
    const pulse = createPulse(maxPulseCharges());
    const fever = createFever();
    let feverWasOn = false;
    let feverMs: number = FEVER.durationMs;
    let pulsedThisRun = false;
    let handledPulseSeq = useRunFx.getState().pulseSeq;
    let behaviorHits = 0;
    interface PendingPop {
      at: number;
      handle: HitZoneHandle;
      generation: number;
      depth: number;
      /** Draw a beam from here when it pops (Bolt). */
      from?: { x: number; y: number };
    }
    const pendingPops: PendingPop[] = [];
    const motionTrail: TrailPoint[] = [];
    // Where each scoring body was last frame, for swept orb hits.
    const hitterPrev = new Map<number, { x: number; y: number }>();
    const fmt = (n: number) => formatNumber(n, "short", lang);

    const tokenField: TokenField = createTokenField();
    const effects = createEffectsState();
    const maneuvers = createManeuverDetector();

    let runIdleMs = 0;
    let runStallLowMs = 0;
    let speedRampAppliedMult = 1;
    // Rope durability for the current run (1 = full). Drains while swinging;
    // at 0 the rope snaps. Per-run only — reset to full at every fresh launch.
    let durability = 1;

    // --- Behavior-bob run-local state (all reset on every fresh launch) ---
    const behavior = pendulum.behavior;
    // hunter (Ravager): the freed bob is actively homing onto live circles.
    let homingActive = false;
    let homingEats = 0;
    let homingStartedAt = 0;
    // When the rope last snapped (0 = currently strung). Behavior bobs keep
    // their identity through the finale; the re-energizing effects (piercer
    // dash, teleport blink, rocket thrust) keep firing after the snap too, but
    // with no fixed window — each successive proc adds less speed (see the decay
    // knobs below) so the freed bob naturally winds down to a clean idle-end
    // instead of ricocheting forever in a walled map.
    let snappedAt = 0;
    // Post-snap wind-down. Piercer/TP decay per proc (proc N adds
    // base * PROC_DECAY^N, with the proc counter reset to 0 at snap); Rocket
    // decays its thrust + speed cap per second since the snap. Tuned so the
    // re-energizing falls below STALL_SPEED_THRESHOLD within ~8-10s, after which
    // the idle timer (RUN_END_IDLE_MS) ends the run on its own.
    const POST_SNAP_PROC_DECAY = 0.8;
    const POST_SNAP_THRUST_DECAY_PER_SEC = 0.6;
    // piercer (Arrow): straight-line dash cadence + per-run count.
    let lastDashAt = 0;
    let dashCount = 0;
    // hydra (Mutant): heads grown this run + the hit counter that feeds them.
    let hydraBonusEcho = 0;
    let hydraHits = 0;
    // frenzy (Berserker): the velocity multiplier we've currently applied, so
    // combo-driven scaling ramps up and bleeds back down without compounding.
    let frenzyAppliedMult = 1;
    // teleport (TP): cadence of the random blinks.
    let lastTeleportAt = 0;
    let teleportCount = 0;
    // rocket (Rocket): when the current thrust ramp started.
    let rocketLaunchAt = 0;
    // splitter (Breakable): free-flying shed pieces + how many we've lost.
    const shards: Matter.Body[] = [];
    let shedCount = 0;
    // chaos (Random): current + target stat multipliers (relative to this bob's
    // own base stats), lerped toward fresh random targets each reroll.
    let chaosSizeCur = 1;
    let chaosSizeTarget = 1;
    let chaosWeightCur = 1;
    let chaosWeightTarget = 1;
    let chaosCapCur = 1;
    let chaosCapTarget = 1;
    let chaosRopeCur = 1;
    let chaosRopeTarget = 1;
    let lastChaosRollAt = 0;
    // Late-game bobs: Pulsar shockwave cadence, Comet tail, Singularity growth.
    let lastPulseAt = 0;
    const cometTrail: TrailPoint[] = [];
    let singularityHits = 0;

    // Roster-wide stat extremes — the Chaos Bob's random churn is bounded by
    // the lightest/heaviest, smallest/largest, slowest/fastest rigs that exist.
    const rosterChaosBounds = chaosBounds(PENDULUMS);

    // --- Behavior-rope run-local state (the rope analog of the bob behaviors) ---
    const ropeBehavior = attachment.behavior;
    // belt (Mechanic): conveyor tunnel. Ride ends only when grip fades (bob slows down).
    // Repair drops refuel grip + give short speed boost. Stress retired.
    // flux (Random Rope): current + target length / drain-rate multipliers,
    // lerped toward fresh random targets each reroll (mirrors the Chaos bob).
    let fluxLenCur = 1;
    let fluxLenTarget = 1;
    let fluxDrainCur = 1;
    let fluxDrainTarget = 1;
    let lastFluxRollAt = 0;
    // metronome (Pendulum Rope): epoch the length oscillation is measured from,
    // re-zeroed each launch so every run's pump starts from full extension.
    let ropeEpoch = 0;
    // belt (Mechanic Rope): a random tunnel path rerolled each run and on
    // every spent token; the bob rides it on a conveyor instead of pivot-spin.
    // The bob is fully unattached (no rope constraints). Stress is tracked virtually.
    let beltTunnel: BeltTunnelPath | null = null;
    let beltPathT = 0;
    // Kept for legacy non-Mechanic-Belt ropes and for any future use.
    // The true Mechanic Belt no longer uses payout/stress (feature retired).
    let beltVirtualPayout = 1;
    const BELT_MAX_PAYOUT = 1.65;
    let beltGrip = 1; // 1 = full conveyor control, 0 = released into the strict tube (bounce until exit)
    let beltLowSpeedFrames = 0;

    // When true, the physical tunnel walls remain as a hard multilayer hitbox
    // even after the conveyor power/grip has failed ("snapped"). The bob
    // stays constrained inside the tunnel geometry.
    let beltTunnelWallsActive = false;

    // Prevents the strict rail from automatically re-attaching bobs after they
    // have ejected at the end of the path. Once a ride has started, we don't
    // want to loop the bob back onto the conveyor forever.
    let beltRailRideInitialized = false;

    // The Mechanic Belt bob is a fully FREE body (createPendulum builds no rope
    // and no constraints for it — see pendulum.ts isBeltTunnelAttachment). So the
    // conveyor ride is purely `applyStrictConveyorRail` hard-locking the bob onto
    // the path with setPosition. The exit-eject just STOPS doing that and flings
    // the bob; there is nothing to detach.
    //
    // `beltRideEjected` latches true the moment a bob is thrown out of the exit.
    // While it's true, beltConveyor returns immediately and never touches the
    // bob again — it can't re-rail it or snap it back to the conveyor start.
    // It clears only on the next launch. `beltEjectAt` is when the throw happened
    // (drives the escape-end grace; 0 = not ejected this run).
    let beltRideEjected = false;
    let beltEjectAt = 0;

    function rerollBeltTunnel() {
      if (ropeBehavior?.kind !== "belt") {
        beltTunnel = null;
        beltPathT = 0;
        beltTunnelWallsActive = false;
        return;
      }
      beltTunnel = generateBeltTunnelPath(
        cageBounds,
        ANCHOR,
        ropeBehavior.beltWaypointCount ?? 9
      );
      beltPathT = 0;
      beltTunnelWallsActive = true;
    }
    // bulwark (Wall Rope): how many rope segments (from the anchor) are currently
    // hardened into a rigid wall, whether the wall is up, and when a broken wall
    // may re-harden. `bulwarkSaved` keeps each hardened constraint's original
    // softness so breaking the wall restores (repairs) exactly that stretch.
    let bulwarkActive = false;
    let bulwarkBrokenUntil = 0;
    let lastBulwarkRollAt = 0;
    const bulwarkSaved = new Map<Matter.Constraint, { stiffness: number; damping: number }>();

    // --- Black Hole map run-local state ---
    // The singularity's position (random + off-center, rerolled each launch) and
    // whether the bob has been captured by its core this run (which lights up
    // Run Again). `null` on every non-black-hole site.
    const BLACK_HOLE_CORE_R = Math.round(70 * WORLD_SCALE);
    const BLACK_HOLE_REACH = Math.round(620 * WORLD_SCALE);
    let blackHole: { x: number; y: number } | null = null;
    let blackHoleCaptured = false;

    function clearShards() {
      for (const b of shards) Matter.World.remove(engineHandle.world, b);
      shards.length = 0;
    }

    /** Breakable Bob: clear shed pieces and regrow the core to full size/weight/reach. */
    function resetSplitterProgress() {
      clearShards();
      shedCount = 0;
    }

    // bulwark: un-harden every wall-hardened rope constraint, restoring the
    // softness saved when it was hardened. This is the "repair" — the broken
    // stretch goes back to a normal flexible rope.
    function restoreBulwarkWall() {
      for (const [c, saved] of bulwarkSaved) {
        c.stiffness = saved.stiffness;
        c.damping = saved.damping;
      }
      bulwarkSaved.clear();
    }

    // Black Hole: pick a fresh singularity position for this run — anywhere in
    // the cage except a wide central exclusion zone, so it never sits on top of
    // the mount ("never spawns close to middle area").
    function rerollBlackHole() {
      if (!site.blackHole) {
        blackHole = null;
        return;
      }
      const { minX, minY, maxX, maxY } = wallField.bounds;
      const pad = BLACK_HOLE_CORE_R + 40 * WORLD_SCALE;
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const exclude = Math.min(maxX - minX, maxY - minY) * 0.26;
      for (let attempt = 0; attempt < 40; attempt++) {
        const x = minX + pad + Math.random() * (maxX - minX - pad * 2);
        const y = minY + pad + Math.random() * (maxY - minY - pad * 2);
        if (Math.hypot(x - cx, y - cy) >= exclude) {
          blackHole = { x, y };
          return;
        }
      }
      // Fallback: shove it into a random corner well off-center.
      blackHole = {
        x: Math.random() < 0.5 ? minX + pad : maxX - pad,
        y: Math.random() < 0.5 ? minY + pad : maxY - pad,
      };
    }

    function resetBehaviorRunState() {
      homingActive = false;
      homingEats = 0;
      homingStartedAt = 0;
      snappedAt = 0;
      lastDashAt = 0;
      dashCount = 0;
      hydraBonusEcho = 0;
      hydraHits = 0;
      frenzyAppliedMult = 1;
      lastTeleportAt = 0;
      teleportCount = 0;
      rocketLaunchAt = 0;
      resetSplitterProgress();
      chaosSizeCur = chaosSizeTarget = 1;
      chaosWeightCur = chaosWeightTarget = 1;
      chaosCapCur = chaosCapTarget = 1;
      chaosRopeCur = chaosRopeTarget = 1;
      lastChaosRollAt = 0;
      lastPulseAt = 0;
      cometTrail.length = 0;
      singularityHits = 0;
      // Rope behaviors.
      fluxLenCur = fluxLenTarget = 1;
      fluxDrainCur = fluxDrainTarget = 1;
      lastFluxRollAt = 0;
      ropeEpoch = performance.now();
      rerollBeltTunnel();
      beltVirtualPayout = resetBeltVirtual();
      beltGrip = 1;
      beltLowSpeedFrames = 0;
      beltTunnelWallsActive = true;
      beltRailRideInitialized = false;

      // Clear the exit-eject state so the next launch rides the conveyor again
      // from the start instead of treating the bob as already thrown.
      beltRideEjected = false;
      beltEjectAt = 0;
      for (const bob of pendulumHandle.bobs) {
        delete (bob as any)._beltEjected;
        delete (bob as any)._beltRailT;
      }

      restoreBulwarkWall();
      bulwarkActive = false;
      bulwarkBrokenUntil = 0;
      lastBulwarkRollAt = 0;
      // Black hole: fresh singularity + clear capture.
      rerollBlackHole();
      blackHoleCaptured = false;
      // Wind: new gust directions, first gust half a calm after launch.
      if (gustMechanic) gustSchedule = createGustSchedule(gustMechanic);
      gustEpoch = performance.now();
      bumperField?.reset();
    }

    // Seed an initial tunnel so the Mechanic Belt route renders before launch.
    rerollBeltTunnel();
    beltVirtualPayout = resetBeltVirtual();
    beltGrip = 1;
    beltLowSpeedFrames = 0;
    beltTunnelWallsActive = true;
    beltRailRideInitialized = false;

    // Clear any previous belt ejection markers so a fresh ride can start cleanly.
    for (const bob of pendulumHandle.bobs) {
      delete (bob as any)._beltEjected;
    }

    // very first launch (subsequent runs reroll it via resetBehaviorRunState).
    rerollBlackHole();

    // Wind gusts (Bumper Arena): a fresh gust schedule per run, timed from the
    // launch. `gustNow` is null while idle, so nothing blows between runs.
    const gustMechanic = site.mechanic?.kind === "gusts" ? site.mechanic : null;
    let gustSchedule = gustMechanic ? createGustSchedule(gustMechanic) : null;
    let gustEpoch = performance.now();
    let gustNow: GustState | null = null;
    // Moon Base tides, Conveyor Yard drift and Magnet Storm pulses all run on
    // the same per-run clock as the gusts (`now - gustEpoch`), only while running.
    const tideMechanic = site.mechanic?.kind === "tides" ? site.mechanic : null;
    const conveyorMechanic = site.mechanic?.kind === "conveyor" ? site.mechanic : null;
    const pulseMechanic = site.mechanic?.kind === "magnetPulses" ? site.mechanic : null;
    let conveyorOffset = 0;
    // Orbiting bumpers (Bumper Colosseum): they orbit on the wall clock, so
    // they keep circling between runs; only the contact state resets.
    const bumperMechanic = site.mechanic?.kind === "bumpers" ? site.mechanic : null;
    const bumperField = bumperMechanic ? createBumperField(bumperMechanic) : null;
    // Spring walls (Bumper Cage): harder, mount-aimed rebounds. Per-side
    // "compressed at" times drive the coil squash in drawSpringWalls.
    const springMechanic = site.mechanic?.kind === "springWalls" ? site.mechanic : null;
    const springHitAt: Partial<Record<BoundarySide, number>> = {};
    let lastSpringLabelAt = -1e9;
    let lastBumperHitAt = -1e9;

    // While `now` is below this timestamp the engine is frozen for hit-stop.
    let hitStopUntil = 0;
    let lastHitStopAt = -Infinity;
    function requestHitStop(now: number, ms: number) {
      // Already frozen, or still inside the cooldown window — skip so sweeping
      // through several multiplier circles doesn't stack into fake lag.
      if (now < hitStopUntil) return;
      // Never freeze physics under the player's hand: the pointer keeps moving,
      // so a frozen rope would snap to catch up and feel like a stutter.
      if (dragRef.current) return;
      if (now - lastHitStopAt < HIT_STOP_COOLDOWN_MS) return;
      lastHitStopAt = now;
      hitStopUntil = now + ms;
    }

    // Echo bobs are sensor circles that trail the real last-bob along the
    // rope direction — stacked vertically at rest and staying aligned with
    // the rope as the pendulum swings. Each echo sits a step farther from
    // the pivot than the one above it, so every echo sweeps a unique
    // (larger) arc instead of bunching up sideways at the same radius the
    // player's bob already covers. Lifecycle is driven by the aggregated
    // `echoCount` from active modifiers — see syncEchoBobs.
    interface EchoBob {
      body: Matter.Body;
      index: number;
    }
    const echoBobs: EchoBob[] = [];
    // Per-bob zone overlap keys — each bob (chain link or echo) tracks its
    // own contact state so every body on the rope scores independently.
    const zoneOverlapKeys = new Set<string>();

    function zoneOverlapKey(bodyId: number, zoneId: string) {
      return `${bodyId}:${zoneId}`;
    }

    function tickBobZoneHits(now: number) {
      // Between runs the resting rig must not score the orbs it hangs over.
      if (!useGameStore.getState().isRunning) {
        zoneOverlapKeys.clear();
        hitterPrev.clear();
        return;
      }
      const nextOverlaps = new Set<string>();
      const newHits: {
        handle: HitZoneHandle;
        body: Matter.Body;
        isEcho: boolean;
        generation: number;
      }[] = [];
      const bobRadius = getEffectiveBobRadius(pendulumHandle);

      // Breakable's shed pieces score too, at half value (isEcho) so a swarm of
      // shards doesn't snowball combos/drops. Each carries its own radius.
      const hitters: { body: Matter.Body; isEcho: boolean; radius: number }[] = [
        ...getOrderedBobBodies(pendulumHandle).map((body) => ({
          body,
          isEcho: false,
          radius: bobRadius,
        })),
        ...echoBobs.map((e) => ({ body: e.body, isEcho: true, radius: bobRadius })),
        ...shards.map((body) => ({
          body,
          isEcho: true,
          radius: body.circleRadius ?? bobRadius,
        })),
      ];

      for (const hitter of hitters) {
        const cur = { x: hitter.body.position.x, y: hitter.body.position.y };
        const last = hitterPrev.get(hitter.body.id);
        const prev =
          last && Math.hypot(cur.x - last.x, cur.y - last.y) <= SWEEP_MAX_JUMP ? last : cur;
        hitterPrev.set(hitter.body.id, cur);
        for (const handle of field.zones) {
          const z = handle.zone;
          if (!sweptCircleHit(prev, cur, hitter.radius, z.position, z.radius)) continue;
          const key = zoneOverlapKey(hitter.body.id, z.id);
          nextOverlaps.add(key);
          if (!zoneOverlapKeys.has(key)) {
            newHits.push({
              handle,
              body: hitter.body,
              isEcho: hitter.isEcho,
              generation: handle.generation,
            });
          }
        }
      }

      for (const hit of newHits) {
        // Already popped (and moved) by another body or a chain this frame.
        if (hit.handle.generation !== hit.generation) continue;
        scoreZoneHit(hit.handle, hit.body, now, hit.isEcho);
      }

      zoneOverlapKeys.clear();
      for (const key of nextOverlaps) zoneOverlapKeys.add(key);
    }

    function echoLinkSpacing(): number {
      const radius = getEffectiveBobRadius(pendulumHandle);
      return pendulum.bobCount > 1 ? pendulum.bobSpacing : radius * 2.4;
    }

    function syncEchoBobs(desired: number) {
      while (echoBobs.length < desired) {
        const radius = getEffectiveBobRadius(pendulumHandle);
        const body = Matter.Bodies.circle(
          pendulumHandle.pivot.position.x,
          pendulumHandle.pivot.position.y + 50,
          radius,
          {
            isStatic: true,
            isSensor: true,
            frictionAir: 0,
            label: `echo-${echoBobs.length}`,
            collisionFilter:
              site.id === "layers"
                ? { category: COLLISION.BOB, mask: 0 }
                : { category: COLLISION.BOB },
          }
        );
        Matter.World.add(engineHandle.world, body);
        echoBobs.push({ body, index: echoBobs.length });
      }
      while (echoBobs.length > desired) {
        const e = echoBobs.pop()!;
        Matter.World.remove(engineHandle.world, e.body);
      }
    }

    function syncEchoBobScales() {
      const radius = getEffectiveBobRadius(pendulumHandle);
      for (const e of echoBobs) {
        const current = e.body.circleRadius ?? radius;
        if (Math.abs(current - radius) < 0.001) continue;
        Matter.Body.scale(e.body, radius / current, radius / current);
      }
    }

    function positionEchoBobs() {
      if (echoBobs.length === 0) return;
      const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
      const pivot = pendulumHandle.pivot.position;
      const dx = tip.position.x - pivot.x;
      const dy = tip.position.y - pivot.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;
      const chainLinks = pendulumHandle.chainBobs.length;
      const spacing = echoLinkSpacing();

      if (chainLinks > 0) {
        const scaledAttach = attachment.length * pendulumHandle.ropeLengthScale;
        const nominalTotal = scaledAttach + pendulum.bobSpacing * chainLinks;
        const stretch = dist / nominalTotal;
        for (const e of echoBobs) {
          const nominalAlong =
            scaledAttach + pendulum.bobSpacing * (chainLinks + 1 + e.index);
          const r = nominalAlong * stretch;
          Matter.Body.setPosition(e.body, {
            x: pivot.x + ux * r,
            y: pivot.y + uy * r,
          });
        }
      } else {
        for (const e of echoBobs) {
          const r = dist + spacing * (e.index + 1);
          Matter.Body.setPosition(e.body, {
            x: pivot.x + ux * r,
            y: pivot.y + uy * r,
          });
        }
      }
    }

    /** Points for something worth `value` right now, with every multiplier applied. */
    function scoreValue(value: number, comboStacks: number, now: number): number {
      const state = useGameStore.getState();
      const effects$ = aggregateEffects(state.activeModifiers, state.persistentBonuses);
      const base =
        value *
        pendulum.basePointMultiplier *
        (attachment.bonuses.momentumMult ?? 1) *
        // Plasma Tether: the live combo charges the line (+4%/stack, capped).
        ropeChargeMult(ropeBehavior, state.combo.count) *
        (rigCombo?.pointMult ?? 1) *
        effects$.pointMult;
      // Permanent achievement bonus (small global multiplier, Cookie Clicker milk style)
      const achMult = getAchievementMomentumMult(Object.keys(state.unlockedAchievements || {}).length);
      // Per-item level bonus: the equipped bob's and rope's purchased levels
      // each contribute a score multiplier (Cookie Clicker building levels).
      const lvlMult =
        itemScoreMult(state.itemLevels[pendulum.id] ?? 0) *
        itemScoreMult(state.itemLevels[attachment.id] ?? 0);
      const burst = state.activeRunBurstMult * state.activeWorkshopSynergyMult;
      // The surge clock is Date.now, unlike the frame clock.
      const surge = state.arcSurgeUntil > Date.now() ? CLICKER_TUNING.arcSurgeArenaMult : 1;
      const coupling = clickUpgradeMultFromLevels(state.clickUpgradeLevels, CLICK_UPGRADE_EFFECTS).arenaMult;
      const heat = isFever(fever, now) ? FEVER.pointMult : 1;
      return Math.max(
        1,
        Math.round(
          base *
            comboScoreMult(comboStacks) *
            achMult *
            lvlMult *
            burst *
            surge *
            coupling *
            heat *
            globalIncomeMult(state)
        )
      );
    }

    function feedFever(amount: number, at: { x: number; y: number }, now: number) {
      feverMs = FEVER.durationMs + perks$.feverBonusMs;
      if (!addFever(fever, amount, now, feverMs)) return;
      useGameStore.getState().track("fevers");
      playGameSound("bonus-zones-spawn", { pitch: 0.8 });
      emitRing(effects, at, 900, now, "#fb923c");
      emitManeuver(effects, at, effectText.fever, now, { color: "#fb923c", scale: 2.1, shake: 6 });
    }

    /** Queue every orb within `radius` to pop, nearest first, so the blast ripples out. */
    function blast(
      at: { x: number; y: number },
      radius: number,
      depth: number,
      now: number,
      source: HitZoneHandle | null
    ) {
      emitRing(effects, at, radius, now, ORB_MAP.get("bomb")!.color);
      emitHit(effects, at, now, { color: "#fb7185", points: 0, intensity: 2.6, shake: 6 });
      playGameSound("rope-snap", { pitch: 0.55, volume: 0.6 });
      const targets = zonesInRadius(field.zones, at, radius)
        .filter((h) => h !== source)
        .map((h) => ({ h, d: Math.hypot(h.zone.position.x - at.x, h.zone.position.y - at.y) }))
        .sort((a, b) => a.d - b.d);
      const stagger = Math.min(ORB_TUNING.popStaggerMs, 420 / Math.max(1, targets.length));
      targets.forEach(({ h }, i) =>
        pendingPops.push({ at: now + 70 + i * stagger, handle: h, generation: h.generation, depth })
      );
    }

    /** Lightning: hop from orb to nearest unvisited orb. */
    function strike(
      at: { x: number; y: number },
      jumps: number,
      depth: number,
      now: number,
      source: HitZoneHandle | null
    ) {
      playGameSound("maneuver", { variant: "pierce", pitch: 1.35, volume: 0.6 });
      const visited = new Set<HitZoneHandle>(source ? [source] : []);
      let from = { x: at.x, y: at.y };
      for (let i = 0; i < jumps; i++) {
        let best: HitZoneHandle | null = null;
        let bestD: number = ORB_TUNING.boltRange;
        for (const h of field.zones) {
          if (visited.has(h)) continue;
          const d = Math.hypot(h.zone.position.x - from.x, h.zone.position.y - from.y);
          if (d < bestD) {
            bestD = d;
            best = h;
          }
        }
        if (!best) break;
        visited.add(best);
        pendingPops.push({
          at: now + 40 + i * ORB_TUNING.popStaggerMs,
          handle: best,
          generation: best.generation,
          depth,
          from,
        });
        from = { x: best.zone.position.x, y: best.zone.position.y };
      }
    }

    function triggerOrb(
      kind: OrbKind,
      at: { x: number; y: number },
      now: number,
      depth: number,
      source: HitZoneHandle
    ) {
      const st = useGameStore.getState();
      st.track("specials");
      const color = ORB_MAP.get(kind)!.color;
      const label = (text: string, scale = 1.3) => emitManeuver(effects, at, text, now, { color, scale });
      switch (kind) {
        case "bomb":
          // Past the depth limit a bomb still pops for points, it just stops spreading.
          if (depth < ORB_TUNING.maxChainDepth) {
            blast(at, ORB_TUNING.bombRadius, depth + 1, now, source);
            label(depth > 0 ? effectText.chainReaction : effectText.boom);
          }
          break;
        case "bolt":
          if (depth < ORB_TUNING.maxChainDepth) strike(at, ORB_TUNING.boltJumps, depth + 1, now, source);
          break;
        case "jackpot":
          emitRing(effects, at, 380, now, color);
          playGameSound("token-collect-golden", { volume: 0.7 });
          label(effectText.jackpot, 1.7);
          break;
        case "charge":
          rechargePulse(pulse, ORB_TUNING.chargeGain, maxPulseCharges());
          playGameSound("token-collect", { pitch: 1.3, volume: 0.6 });
          label(effectText.chargeOrb);
          break;
        case "mend":
          if (ropeBehavior?.kind === "belt") beltGrip = Math.min(1, beltGrip + 0.3);
          else if (!pendulumHandle.snapped) durability = Math.min(1, durability + ORB_TUNING.mendAmount);
          playGameSound("token-collect", { pitch: 0.9, volume: 0.6 });
          label(effectText.ropePatched);
          break;
        case "star":
          st.boostCombo(ORB_TUNING.starCombo, now);
          playGameSound("combo-milestone", { pitch: 1.25 });
          label(effectText.starOrb(ORB_TUNING.starCombo));
          break;
      }
    }

    function tickPendingPops(now: number) {
      if (pendingPops.length === 0) return;
      const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
      const due = pendingPops.filter((p) => p.at <= now);
      if (due.length === 0) return;
      const later = pendingPops.filter((p) => p.at > now);
      pendingPops.length = 0;
      pendingPops.push(...later);
      for (const p of due) {
        if (p.handle.generation !== p.generation) continue;
        if (p.from) emitBeam(effects, p.from, p.handle.zone.position, now, ORB_MAP.get("bolt")!.color);
        scoreZoneHit(p.handle, tip, now, true, ORB_TUNING.popValue, p.depth);
      }
    }

    /** Spend a charge: kick the swing, or dash a freed bob at an orb. */
    function firePulse(now: number) {
      const st = useGameStore.getState();
      if (!st.isRunning || dragRef.current || blackHoleCaptured) return;
      if (!canPulse(pulse, now)) {
        if (pulse.charges < 1) playGameSound("ui-click", { pitch: 0.6, volume: 0.4 });
        return;
      }
      pulse.charges -= 1;
      pulse.lastAt = now;
      pulsedThisRun = true;
      runIdleMs = 0;
      runStallLowMs = 0;
      if (st.runStalled) useGameStore.setState({ runStalled: false });
      const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
      const pivot = pendulumHandle.pivot.position;

      if (pendulumHandle.snapped || beltRideEjected) {
        const bobs = pendulumHandle.snapped ? getOrderedBobBodies(pendulumHandle) : pendulumHandle.bobs;
        for (const bob of bobs) {
          // Special orbs count as closer than they are: a dash should aim for the fun ones.
          let best: HitZoneHandle | null = null;
          let bestD = Infinity;
          for (const h of field.zones) {
            const d =
              Math.hypot(h.zone.position.x - bob.position.x, h.zone.position.y - bob.position.y) *
              (h.zone.orb ? 0.45 : 1);
            if (d < bestD) {
              bestD = d;
              best = h;
            }
          }
          Matter.Body.setVelocity(bob, dashVelocity(bob.position, best?.zone.position ?? null));
        }
        emitRing(effects, tip.position, 220, now, "#7dd3fc");
        emitManeuver(effects, tip.position, effectText.dash, now, { color: "#7dd3fc" });
        playGameSound("maneuver", { variant: "pierce", volume: 0.7 });
        return;
      }

      if (ropeBehavior?.kind === "belt" && beltTunnel) {
        beltGrip = Math.min(1, beltGrip + 0.4);
        beltLowSpeedFrames = 0;
        const tan = sampleTunnelTangent(beltTunnel, beltPathT);
        for (const bob of pendulumHandle.bobs) {
          Matter.Body.setVelocity(bob, {
            x: bob.velocity.x + tan.x * PULSE.kick,
            y: bob.velocity.y + tan.y * PULSE.kick,
          });
        }
        emitRing(effects, tip.position, 200, now, "#fbbf24");
        playGameSound("launch", { pitch: 1.3, volume: 0.6 });
        return;
      }

      const perfect = isPerfectPulse(pivot, tip.position, tip.velocity, perks$.perfectWindowMult);
      for (const bob of pendulumHandle.bobs) {
        Matter.Body.setVelocity(bob, pulseVelocity(pivot, bob.position, bob.velocity, perfect));
      }
      propagateRopeWhip(pendulumHandle, tip.velocity, 0.05);
      if (perfect) {
        const stacks = st.combo.count + 1;
        const points = scoreValue(PULSE.perfectBonus, stacks, now);
        st.addMomentum(points);
        st.refreshCombo(now);
        st.track("perfects");
        emitHit(effects, tip.position, now, {
          color: "#fef08a",
          points,
          label: `+${fmt(points)}`,
          intensity: 2.2,
          textScale: 1.25,
          shake: 4,
        });
        emitRing(effects, tip.position, 340, now, "#fef08a");
        emitManeuver(effects, tip.position, effectText.perfect, now, { color: "#fef08a", scale: 1.6 });
        playGameSound("combo-milestone", { pitch: 1.4 });
        feedFever(FEVER.perPerfect, tip.position, now);
      } else {
        emitRing(effects, tip.position, 180, now, "#fdba74");
        playGameSound("launch", { pitch: 1.35, volume: 0.55 });
      }
    }

    function scoreZoneHit(
      handle: HitZoneHandle,
      bobBody: Matter.Body,
      now: number,
      isEcho: boolean,
      // Value of a secondary (non-primary) pop; echoes and shards are 0.5.
      echoValue = 0.5,
      // How many bombs/bolts led here; caps chain reactions.
      depth = 0
    ) {
      const state = useGameStore.getState();
      const effects$ = aggregateEffects(state.activeModifiers, state.persistentBonuses);
      const z = handle.zone;
      // Echo hits land at 50% value so Multi-Bob feels strong but doesn't
      // dwarf the player's actual swing.
      const echoFactor = isEcho ? echoValue : 1;
      const orb = z.orb;
      const at = { x: z.position.x, y: z.position.y };
      const comboStacks = state.combo.count + 1;
      const total = scoreValue(
        z.basePoints * z.multiplier * echoFactor * (orb === "jackpot" ? ORB_TUNING.jackpotMult : 1),
        comboStacks,
        now
      );

      state.registerHit(total, now, COMBO_DECAY_MS * effects$.comboWindowMult);
      // Plasma Tether: announce the moment the line reaches full charge.
      if (ropeBehavior?.kind === "charge" && !isEcho) {
        const per = ropeBehavior.chargePerStack ?? 0.04;
        const max = ropeBehavior.maxCharge ?? 0.6;
        if (state.combo.count + 1 === Math.ceil(max / per)) {
          emitManeuver(effects, z.position, effectText.plasmaCharged(Math.round(max * 100)), now);
        }
      }
      handle.hitFlashUntil = now + 240;

      const tier = comboTier(comboStacks);
      emitHit(effects, z.position, now, {
        color: orb ? ORB_MAP.get(orb)!.color : isEcho ? "#c084fc" : tier?.color ?? "#facc15",
        points: total,
        label: `+${fmt(total)}`,
        intensity: (1 + Math.min(1.4, comboStacks / 20)) * (isEcho ? 0.6 : 1),
        textScale: orb === "jackpot" ? 1.7 : isEcho ? 0.8 : 1,
      });
      if (tier && tier.at === comboStacks) {
        emitManeuver(effects, at, effectText.comboTier[tier.id], now, {
          color: tier.color,
          scale: 1.7,
          shake: 4,
        });
        playGameSound("combo-milestone", { pitch: 1.1 });
      }

      playGameSound(isEcho ? "zone-hit-echo" : "zone-hit", {
        pitch: 0.9 + Math.min(comboStacks, 20) * 0.025,
        volume: isEcho ? 0.55 : 0.5 + Math.min(z.multiplier, 5) * 0.08,
      });

      // Hit-stop on every real-bob impact: brief whole-scene freeze so the
      // contact reads as a physical hit. No velocity is changed — the bob
      // (and any spin/twist it has) resumes exactly where it was, so the
      // pendulum no longer "decelerates" off a multiplier circle.
      if (!isEcho) {
        requestHitStop(now, HIT_STOP_MS);
        rechargePulse(pulse, PULSE.perHit, maxPulseCharges());
        feedFever(FEVER.perHit, at, now);

        // Dynamo and Demolition bobs let go of a bolt / blast every few hits.
        if (behavior?.kind === "storm" || behavior?.kind === "bomber") {
          behaviorHits += 1;
          if (behaviorHits % Math.max(1, behavior.everyHits ?? 5) === 0) {
            if (behavior.kind === "storm") {
              strike(at, behavior.boltJumps ?? 6, 1, now, handle);
            } else {
              blast(at, behavior.blastRadius ?? 560, 1, now, handle);
            }
          }
        }

        // Hydra (Mutant): every milestone of real hits this run sprouts a new
        // scoring head (echo), snowballing coverage until the per-run cap.
        if (behavior?.kind === "hydra") {
          hydraHits += 1;
          const milestone = behavior.milestoneHits ?? 8;
          const per = behavior.echoPerMilestone ?? 1;
          const max = behavior.maxBonusEchoes ?? 5;
          if (hydraHits % milestone === 0 && hydraBonusEcho < max) {
            hydraBonusEcho = Math.min(max, hydraBonusEcho + per);
            playGameSound("token-spawn");
            emitManeuver(
              effects,
              bobBody.position,
              effectText.mutation(hydraBonusEcho),
              now
            );
          }
        }

        // Ravager (hunter): each circle the freed bob devours counts toward
        // satiation and re-energizes the chase so the hunt keeps its pace.
        if (homingActive && behavior?.kind === "hunter") {
          homingEats += 1;
          const maxSpeed = behavior.chaseMaxSpeed ?? 60;
          const sp = Math.hypot(bobBody.velocity.x, bobBody.velocity.y) || 1;
          Matter.Body.setVelocity(bobBody, {
            x: (bobBody.velocity.x / sp) * maxSpeed,
            y: (bobBody.velocity.y / sp) * maxSpeed,
          });
        }

        // Breakable (splitter): chip off a free-flying scoring piece on each
        // real hit; the core shrinks/speeds up as it loses mass (via the
        // per-frame scale factors keyed on shedCount).
        if (behavior?.kind === "splitter") {
          shedShard(now, { x: bobBody.position.x, y: bobBody.position.y });
        }

        // Late-game bobs that react to each real hit.
        if (behavior?.kind === "singularity") singularityHits += 1;
        if (behavior?.kind === "midas") {
          // Golden touch spreads to the nearest other orb (+1x per stack).
          for (const t of nearestZones(field.zones, handle, 1, Infinity)) {
            if (gildZone(t.zone, behavior)) {
              emitBeam(effects, z.position, t.zone.position, now, "#facc15");
            }
          }
        }
        if (behavior?.kind === "prism") {
          // Arc to the nearest orbs. Their pops are secondary (isEcho) so they
          // never chain again, drop tokens or trigger hit-stop.
          const targets = nearestZones(
            field.zones,
            handle,
            behavior.chainCount ?? 2,
            behavior.chainRange ?? 900
          );
          for (const t of targets) {
            emitBeam(effects, z.position, t.zone.position, now, "#a5f3fc");
            scoreZoneHit(t, bobBody, now, true, behavior.popValue ?? 0.5);
          }
        }

        const milestone = comboMilestoneBonus(comboStacks);
        if (milestone > 0) {
          const bonus = scaleFlatBonus(milestone, state);
          state.addMomentum(bonus);
          playGameSound("combo-milestone", { pitch: 1 + comboStacks * 0.02 });
          emitManeuver(
            effects,
            bobBody.position,
            effectText.comboBonus(comboStacks, fmt(bonus)),
            now,
            { scale: 0.85 }
          );
        }

        // Run Again lucky-drop: the very first real-bob zone hit of a run
        // launched via Run Again has a 70% chance (rolled at startRun) of
        // being forced to drop a token regardless of the zone's normal
        // modifierChance. We consume the guarantee here so subsequent hits
        // this run roll the normal chance. Whether or not the guarantee
        // fires, the zone's own modifierChance is also rolled — so a lucky
        // zone with a high modifierChance can still double up.
        const guaranteed = state.consumeFirstDropGuarantee();
        if (guaranteed || Math.random() < z.modifierChance * effects$.dropChanceMult) {
          // Spawn an on-canvas token instead of silently buffing the player.
          // The bob has to actually swing through the token to collect it.
          // On a Run Again that won the 40% buff roll, the very first token to
          // actually drop is forced to be a beneficial buff. consumeFirstBuff-
          // Guarantee fires (and clears) only once, so later drops this run
          // roll normally.
          const buffGuaranteed = state.consumeFirstBuffGuarantee();
          const def = buffGuaranteed ? rollRandomBuffToken() : rollRandomToken();
          spawnToken(engineHandle.world, tokenField, def, z.position, now);
          playGameSound(
            def.kind === "golden" ? "token-spawn-golden" : "token-spawn"
          );
          // Ordinary drops are easy to see on the field; only the lucky ones get a label.
          if (buffGuaranteed || guaranteed || def.kind === "golden") {
            emitManeuver(
              effects,
              z.position,
              buffGuaranteed
                ? effectText.guaranteedBuff
                : guaranteed
                  ? effectText.luckyDrop
                  : effectText.goldenToken,
              now
            );
          }
        }
      }

      relocateZone(field, handle, pendulumReach, spawnClearance);
      // Only a direct hit can seed a new special; chains would feed themselves.
      if (depth === 0) rollOrb(handle);
      // After relocating, so an effect never targets the orb that caused it.
      if (orb) triggerOrb(orb, at, now, depth, handle);
    }

    function collectToken(handle: TokenHandle, bobBody: Matter.Body, now: number) {
      if (handle.token.consumed) return;
      handle.token.consumed = true;
      const def = handle.def;
      const state = useGameStore.getState();
      state.track("tokens");

      if (def.kind === "repair") {
        // Wall Rope (bulwark) can't pick up repair drops — its rope is repaired
        // only by whipping through its own hardened wall. The drop is consumed
        // but does nothing.
        if (ropeBehavior?.kind === "bulwark") {
          emitManeuver(effects, handle.token.position, effectText.noPatch, now);
          void bobBody;
          return;
        }
        // Mechanic Belt (conveyor): Repair drops now act as refuels.
        // They recover grip and give a short speed boost so the bob can keep riding longer.
        if (ropeBehavior?.kind === "belt") {
          if (isBeltTunnelAttachment(attachment)) {
            // Grip recovery + temporary riding stability
            beltLowSpeedFrames = Math.max(0, beltLowSpeedFrames - 30);
            beltGrip = Math.min(1, beltGrip + 0.65);

            // Small forward kick along the current path direction to help it keep momentum
            const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
            if (beltTunnel && tip) {
              const tan = sampleTunnelTangent(beltTunnel, beltPathT);
              const boost = 9 * WORLD_SCALE;
              Matter.Body.setVelocity(tip, {
                x: tip.velocity.x + tan.x * boost,
                y: tip.velocity.y + tan.y * boost,
              });
            }
          } else {
            reelBeltRope(pendulumHandle, ropeBehavior.beltReelFraction ?? 0.4);
          }
          playGameSound("token-collect", { variant: def.kind });
          emitHit(effects, handle.token.position, now, {
            color: def.color,
            points: 0,
            intensity: 1.5,
          });
          emitManeuver(effects, handle.token.position, effectText.conveyorRefueled, now);
          void bobBody;
          return;
        }
        // Rope Patch: top the current rope's durability back up, capped at full.
        durability = Math.min(1, durability + REPAIR_AMOUNT);
        playGameSound("token-collect", { variant: def.kind });
        emitHit(effects, handle.token.position, now, {
          color: def.color,
          points: 0,
          intensity: 1.4,
        });
        emitManeuver(effects, handle.token.position, effectText.ropePatched, now);
        void bobBody;
        return;
      }

      if (def.isGolden) {
        state.claimGoldenToken();
        playGameSound("token-collect-golden");
        emitHit(effects, handle.token.position, now, {
          color: def.color,
          points: 0,
          intensity: 2.5,
        });
        emitManeuver(
          effects,
          handle.token.position,
          effectText.goldenTokenReady,
          now
        );
        void bobBody;
        return;
      }

      if (def.grantsModifierId) {
        state.pushModifier(def.grantsModifierId, now);
        // Carry the same modifier for a stacked time window so a hot streak's
        // buffs don't evaporate the moment the pendulum stalls. Each pickup
        // stacks rather than refreshing — chaining the same token twice
        // genuinely doubles up. Multi-Bob and Speed Ramp are timed-only — they
        // must not linger via cross-run stacks.
        if (
          def.grantsModifierId !== "multi-bob" &&
          def.grantsModifierId !== "speed-ramp"
        ) {
          state.addPersistentBonus(def.grantsModifierId, now);
        }
      }

      if (def.kind === "velocity-surge") {
        // Velocity Surge gives an instant impulse on top of its modifier so
        // the player feels the kick immediately.
        applyVelocityKick(pendulumHandle);
      } else if (def.pickupKickMult) {
        // Twist tokens (Power Twist, Overdrive) give a smaller instant kick so
        // their twist-power buff is felt mid-run, not only on the next relaunch.
        applyVelocityKick(pendulumHandle, { mult: def.pickupKickMult });
      }

      playGameSound("token-collect", { variant: def.kind });
      emitHit(effects, handle.token.position, now, {
        color: def.color,
        points: 0,
        intensity: 1.4,
      });
      emitManeuver(
        effects,
        handle.token.position,
        effectText.tokenCollected(locName(lang, "token", def.kind, def.name)),
        now
      );

      void bobBody;
    }

    // Reflect a freed bob off a wall and amplify it — the "extra impulse" of a
    // bumper hit. We reflect the into-wall velocity component so the bob always
    // heads back into the field, then scale the whole vector by `boost`. A floor
    // on the inward component keeps near-tangent grazes feeling punchy too.
    function bounceBobOffWall(bob: Matter.Body, wall: BoundaryWall, boost: number) {
      let n = wall.normal;
      if (wall.side === "ring") {
        const dx = bob.position.x - wall.body.position.x;
        const dy = bob.position.y - wall.body.position.y;
        const len = Math.hypot(dx, dy) || 1;
        n = { x: dx / len, y: dy / len };
      }
      let rx = bob.velocity.x;
      let ry = bob.velocity.y;
      const vn = rx * n.x + ry * n.y;
      if (vn < 0) {
        rx -= 2 * vn * n.x;
        ry -= 2 * vn * n.y;
      }
      rx *= boost;
      ry *= boost;
      const MIN_INWARD = 7 * WORLD_SCALE;
      const inward = rx * n.x + ry * n.y;
      if (inward < MIN_INWARD) {
        rx += n.x * (MIN_INWARD - inward);
        ry += n.y * (MIN_INWARD - inward);
      }
      const maxSpeed = wall.side === "ring" ? RING_WALL_BOUNCE_MAX_SPEED : WALL_BOUNCE_MAX_SPEED;
      const speed = Math.hypot(rx, ry);
      if (speed > maxSpeed) {
        const k = maxSpeed / speed;
        rx *= k;
        ry *= k;
      }
      Matter.Body.setVelocity(bob, { x: rx, y: ry });
    }

    // One discrete wall hit: fired on a fresh bob→wall contact (collisionStart).
    // Each separate impact lands exactly one point of damage — a bob resting or
    // grinding against the wall does NOT keep wearing it down over time; it has
    // to pull away and slam in again to deal another hit.
    const ringWallHitLastAt = new Map<number, number>();
    function handleWallHit(
      wallBody: Matter.Body,
      bobBody: Matter.Body,
      now: number
    ) {
      const wall = findWallByBody(wallField, wallBody);
      if (!wall || wall.broken) return;
      // Gentle grazes just bounce off Matter's own restitution — only a real
      // slam triggers the bumper kick / break event.
      const speed = Math.hypot(bobBody.velocity.x, bobBody.velocity.y);
      if (speed < WALL_HIT_MIN_SPEED) return;

      if (wall.side === "ring") {
        const lastRingHit = ringWallHitLastAt.get(bobBody.id) ?? -Infinity;
        if (now - lastRingHit < RING_MULTI_HIT_COOLDOWN_MS) return;
        ringWallHitLastAt.set(bobBody.id, now);
      }

      const isShard = bobBody.label.startsWith("bob-shard-");
      const wallDamage = isShard ? WALL_SHARD_DAMAGE : 1;
      const shattered = damageWall(engineHandle.world, wallField, wall, wallDamage);
      // A bob thrown free of the conveyor exit is a FREE body with no rope to
      // bleed energy. The normal wall bounce MULTIPLIES speed (WALL_*_BOOST > 1),
      // which on a ropeless bob compounds every hit until it exceeds the cage
      // wall thickness and tunnels straight out of the field (then "escapes" and
      // the run relaunches it back to the conveyor start). So we DON'T apply the
      // energy-pumping bounce to it — Matter resolves the hit with the bob's own
      // restitution (0.5), so it loses energy, settles, and stays in play.
      const isEjectedBelt = (bobBody as any)._beltEjected === true;
      const spring = springMechanic && !shattered && wall.side !== "ring" ? springMechanic : null;
      if (!isEjectedBelt) {
        bounceBobOffWall(
          bobBody,
          wall,
          shattered ? WALL_BREAK_BOOST : spring ? spring.boost : WALL_BOUNCE_BOOST
        );
        if (spring) {
          const v = springRebound(bobBody.position, bobBody.velocity, ANCHOR, spring.aim);
          Matter.Body.setVelocity(bobBody, v);
        }
      }
      if (spring) {
        springHitAt[wall.side as BoundarySide] = now;
        if (now - lastSpringLabelAt > 250) {
          lastSpringLabelAt = now;
          emitManeuver(effects, bobBody.position, effectText.springBoing, now);
        }
      }
      emitHit(effects, { x: bobBody.position.x, y: bobBody.position.y }, now, {
        color: shattered ? "#f87171" : "#fbbf24",
        points: 0,
        intensity: shattered ? 1.8 : isShard ? 0.55 : 0.9,
        shake: shattered ? 7 : isShard ? 0 : 2,
      });
      if (shattered) {
        // Flat reward for breaking a wall, on top of the ricochet impulse.
        const st = useGameStore.getState();
        const wallBonus = scaleFlatBonus(WALL_BREAK_BONUS, st);
        st.addMomentum(wallBonus);
        playGameSound("bonus-zones-spawn", { volume: 0.7 });
        emitManeuver(effects, bobBody.position, effectText.wallBreakBonus(fmt(wallBonus)), now);
      } else {
        playGameSound("zone-hit", { pitch: isShard ? 0.85 : 0.7, volume: isShard ? 0.25 : 0.4 });
      }
    }

    // Standing (unbroken) wall on a given side, or null when that side is open.
    function wallForSide(side: BoundarySide): BoundaryWall | null {
      for (const w of wallField.walls) {
        if (w.side === side && !w.broken) return w;
      }
      return null;
    }

    // Land one discrete hit on a breakable wall from a rope-riding bob. Chain
    // links and echo bobs are kinematically positioned, so Matter never resolves
    // their wall contacts and their `velocity` is zeroed each frame — we derive a
    // slam speed from frame-to-frame motion. This is only called on a *new*
    // contact (see containKinematicBobInWalls), so a bob held against the wall by
    // the rope deals a single hit, not continuous time-based wear.
    function wearWallFromKinematicBob(
      wall: BoundaryWall,
      bobPos: { x: number; y: number },
      speed: number,
      now: number
    ) {
      if (!wallField.breakable || wall.broken) return;
      if (speed < WALL_HIT_MIN_SPEED) return;

      const shattered = damageWall(engineHandle.world, wallField, wall);
      emitHit(effects, { x: bobPos.x, y: bobPos.y }, now, {
        color: shattered ? "#f87171" : "#fbbf24",
        points: 0,
        intensity: shattered ? 1.8 : 0.9,
        shake: shattered ? 7 : 2,
      });
      if (shattered) {
        const st = useGameStore.getState();
        const wallBonus = scaleFlatBonus(WALL_BREAK_BONUS, st);
        st.addMomentum(wallBonus);
        playGameSound("bonus-zones-spawn", { volume: 0.7 });
        emitManeuver(effects, bobPos, effectText.wallBreakBonus(fmt(wallBonus)), now);
      }
    }

    // --- Swept ring-wall crossing (Layers map) ---------------------------
    // The rings are centered on the mount, so a swinging bob orbits them at a
    // near-constant radius and skims a layer *tangentially* — it never makes a
    // big jump in distance-from-center, so a radius test misses it. Matter's
    // discrete check also misses it once the bob outruns the ring's ~12px
    // thickness between steps. So we test the bob's actual travel segment for
    // this step against each live ring segment's centerline and catch the frame
    // it crosses, however fast it's moving and from any direction.

    // Fraction (0..1) along travel A→B where it crosses ring segment `s`'s
    // centerline, or null. The segment is inflated by `bobR` at each end so a
    // crossing near a segment's tip still counts (the bob has real width).
    function pathCrossesSegment(
      ax: number,
      ay: number,
      bx: number,
      by: number,
      s: BoundaryWall,
      halfLen: number,
      bobR: number
    ): number | null {
      if (s.angle === undefined) return null;
      const tx = -Math.sin(s.angle); // tangential (along-arc) unit vector
      const ty = Math.cos(s.angle);
      const reach = halfLen + bobR;
      const w0x = s.body.position.x - tx * reach;
      const w0y = s.body.position.y - ty * reach;
      const d1x = bx - ax;
      const d1y = by - ay;
      const d2x = tx * reach * 2;
      const d2y = ty * reach * 2;
      const denom = d1x * d2y - d1y * d2x;
      if (Math.abs(denom) < 1e-9) return null; // travel parallel to the segment
      const ox = w0x - ax;
      const oy = w0y - ay;
      const t = (ox * d2y - oy * d2x) / denom;
      const u = (ox * d1y - oy * d1x) / denom;
      if (t < 0 || t > 1 || u < 0 || u > 1) return null;
      return t;
    }

    // The first live ring segment the travel A→B crosses (smallest t), or null.
    function firstRingCrossing(
      ax: number,
      ay: number,
      bx: number,
      by: number,
      bobR: number
    ): { seg: BoundaryWall; t: number } | null {
      let best: BoundaryWall | null = null;
      let bestT = Infinity;
      for (const ring of wallField.rings) {
        for (const s of ring.segments) {
          if (s.broken) continue;
          const t = pathCrossesSegment(ax, ay, bx, by, s, ring.segHalfLen, bobR);
          if (t !== null && t < bestT) {
            bestT = t;
            best = s;
          }
        }
      }
      return best ? { seg: best, t: bestT } : null;
    }

    // Snap a bob back onto the approach side of a ring segment it crossed during
    // `prev`→`cur`, returning the corrected position (its center just clear of
    // the wall). Shared by the dynamic bounce and the kinematic clamp.
    function ringSurfacePosition(
      prevX: number,
      prevY: number,
      crossX: number,
      crossY: number,
      seg: BoundaryWall,
      bobR: number
    ): { x: number; y: number } {
      const n = seg.normal; // radial, pointing outward from the field center
      const side =
        (prevX - seg.body.position.x) * n.x + (prevY - seg.body.position.y) * n.y >= 0
          ? 1
          : -1;
      const off = RING_THICKNESS / 2 + bobR;
      return { x: crossX + n.x * side * off, y: crossY + n.y * side * off };
    }

    // Previous-frame positions for the kinematic bobs, used to estimate how
    // hard a rope-riding bob is pushing into a wall (its body.velocity is 0).
    const kinematicWallLastPos = new Map<number, { x: number; y: number }>();
    // Which wall sides each kinematic bob was already touching last frame, so a
    // sustained press only counts as a hit on the frame it first makes contact —
    // not on every frame it stays pinned. Cleared per side as the bob pulls away.
    const kinematicWallContact = new Map<number, Set<BoundarySide>>();

    // Keep one rope-riding bob (a twin/triple chain link or a Multi-Bob echo)
    // inside the wall cage. These bodies are positioned by hand to track the
    // rope, so they'd otherwise sail straight through the static walls. We clamp
    // the position against every standing wall (giving them a real hitbox) and,
    // on breakable sites, wear the wall down when the push is hard enough.
    function containKinematicBobInWalls(
      body: Matter.Body,
      radius: number,
      now: number,
      dt: number
    ) {
      const { minX, minY, maxX, maxY } = wallField.bounds;
      // Speed is derived from the *unclamped* rope-desired position so a bob
      // pinned against a wall still reads its true sweep speed (its clamped
      // position barely moves). Expressed in per-physics-step units to match
      // `body.velocity` and the WALL_HIT_MIN_SPEED threshold the freed bobs use.
      const incomingX = body.position.x;
      const incomingY = body.position.y;
      const prev = kinematicWallLastPos.get(body.id);
      let speed = 0;
      if (prev && dt > 0) {
        const dist = Math.hypot(incomingX - prev.x, incomingY - prev.y);
        speed = (dist / dt) * (1000 / 60);
      }

      let x = incomingX;
      let y = incomingY;
      const hits: BoundaryWall[] = [];

      const left = wallForSide("left");
      if (left && x - radius < minX) {
        x = minX + radius;
        hits.push(left);
      }
      const right = wallForSide("right");
      if (right && x + radius > maxX) {
        x = maxX - radius;
        hits.push(right);
      }
      const top = wallForSide("top");
      if (top && y - radius < minY) {
        y = minY + radius;
        hits.push(top);
      }
      const bottom = wallForSide("bottom");
      if (bottom && y + radius > maxY) {
        y = maxY - radius;
        hits.push(bottom);
      }

      // Ring obstacles (Layers map): the chain/echo bobs ride a rope that
      // threads *through* the rings, so without this they slide straight across
      // a layer. Catch the frame their travel crosses a live segment and pin
      // them to its approach-side surface — they bump the ring instead of
      // passing through. Skipped on teleports / re-strings (oversized jumps).
      if (wallField.rings.length > 0 && prev) {
        const travel = Math.hypot(incomingX - prev.x, incomingY - prev.y);
        if (travel <= ringMaxTravel) {
          const hit = firstRingCrossing(prev.x, prev.y, incomingX, incomingY, radius);
          if (hit) {
            const crossX = prev.x + (incomingX - prev.x) * hit.t;
            const crossY = prev.y + (incomingY - prev.y) * hit.t;
            const snapped = ringSurfacePosition(prev.x, prev.y, crossX, crossY, hit.seg, radius);
            x = snapped.x;
            y = snapped.y;
            hits.push(hit.seg);
          }
        }
      }

      if (x !== incomingX || y !== incomingY) {
        Matter.Body.setPosition(body, { x, y });
        Matter.Body.setVelocity(body, { x: 0, y: 0 });
      }

      // Only count a hit on the frame a bob *newly* touches a given wall side. A
      // bob the rope keeps pressed against the wall stays in `prevSides`, so it
      // never re-damages until it pulls off and slams back in.
      const prevSides = kinematicWallContact.get(body.id);
      const curSides = new Set<BoundarySide>();
      for (const wall of hits) {
        if (wall.side === "ring") continue;
        curSides.add(wall.side);
        if (!prevSides || !prevSides.has(wall.side)) {
          wearWallFromKinematicBob(wall, { x, y }, speed, now);
        }
      }
      if (curSides.size > 0) kinematicWallContact.set(body.id, curSides);
      else kinematicWallContact.delete(body.id);

      // Track the unclamped rope position so next frame's speed reflects how
      // fast the rope is sweeping the bob, not the clamped wall-pinned spot.
      kinematicWallLastPos.set(body.id, { x: incomingX, y: incomingY });
    }

    // Contain every rope-riding bob (chain links + echoes) after they've been
    // snapped onto the rope line for this frame. Only relevant while strung —
    // once the rope breaks these become free dynamic bodies that Matter and
    // handleWallHit resolve against the walls directly.
    function containRopeBobsInWalls(now: number, dt: number) {
      if (wallField.walls.length === 0 && wallField.rings.length === 0) return;
      const radius = getEffectiveBobRadius(pendulumHandle);
      for (const chainBob of pendulumHandle.chainBobs) {
        containKinematicBobInWalls(
          chainBob,
          chainBob.circleRadius ?? radius,
          now,
          dt
        );
      }
      for (const e of echoBobs) {
        containKinematicBobInWalls(e.body, e.body.circleRadius ?? radius, now, dt);
      }
    }

    // --- Ring-wall tunneling guard (Layers map) --------------------------
    // Matter resolves bob↔ring contacts discretely, so a bob outrunning a ring's
    // ~12px thickness between fixed steps leaps clean over it without ever
    // overlapping — it "tunnels" through the layer. Every physics step we test
    // each dynamic bob's actual travel segment against the live ring segments
    // (see firstRingCrossing); on a crossing we snap the bob to the segment's
    // approach-side surface and run the normal wall-hit bounce — exactly what
    // Matter would have done had the step been small enough to catch it.
    const ringPrevPos = new Map<number, { x: number; y: number }>();
    function sweepRingTunneling(now: number) {
      if (wallField.rings.length === 0) return;
      const fallbackR = getEffectiveBobRadius(pendulumHandle);

      const sweepBob = (bob: Matter.Body) => {
        const bobR = bob.circleRadius ?? fallbackR;
        const cur = bob.position;
        const prev = ringPrevPos.get(bob.id);
        ringPrevPos.set(bob.id, { x: cur.x, y: cur.y });
        if (!prev) return;

        const tvx = cur.x - prev.x;
        const tvy = cur.y - prev.y;
        const tlen = Math.hypot(tvx, tvy);
        // Short hops can't tunnel — Matter's own contact already resolved them.
        if (tlen < RING_THICKNESS) return;
        // Reject teleports / resets: an oversized jump, or one whose velocity
        // doesn't point along the step's displacement, isn't a real tunnel.
        if (tlen > ringMaxTravel) return;
        const vlen = Math.hypot(bob.velocity.x, bob.velocity.y) || 1;
        if ((tvx * bob.velocity.x + tvy * bob.velocity.y) / (tlen * vlen) < 0.3) return;

        const hit = firstRingCrossing(prev.x, prev.y, cur.x, cur.y, bobR);
        if (!hit) return;

        // Snap the bob back onto the ring surface on the side it came from, then
        // let the standard wall-hit logic score / damage / bounce off the segment.
        const crossX = prev.x + tvx * hit.t;
        const crossY = prev.y + tvy * hit.t;
        const snapped = ringSurfacePosition(prev.x, prev.y, crossX, crossY, hit.seg, bobR);
        Matter.Body.setPosition(bob, snapped);
        handleWallHit(hit.seg.body, bob, now);
        ringPrevPos.set(bob.id, { x: bob.position.x, y: bob.position.y });
      };

      for (const bob of pendulumHandle.bobs) sweepBob(bob);
      for (const shard of shards) sweepBob(shard);
    }

    // --- Boundary-wall tunneling guard (every walled map) ----------------
    // The dynamic bobs normally resolve wall contacts through Matter, but
    // Matter solves constraints BEFORE collision detection: one hard yank from
    // the manual-drag spring (or any other single-step impulse) can carry a
    // bob farther than the wall's thickness in one step, so the step ends with
    // the bob beyond the wall and no contact pair was ever generated. A
    // shallower overshoot buries its center past the wall's midline and the
    // resolver then expels it OUTWARD. Either way it "passes" the wall. So
    // after every physics step, any dynamic bob whose center has crossed a
    // standing wall's inner face is snapped back to the wall surface; the step
    // it first crosses also lands the standard wall hit (damage + bumper
    // bounce). While it stays pressed across the face — e.g. held there by the
    // drag spring — it just stays clamped: one crossing, one hit, mirroring
    // the kinematic chain-bob containment.
    const boundaryCrossSides = new Map<number, Set<BoundarySide>>();
    function containDynamicBobsInBounds(now: number) {
      if (wallField.walls.length === 0) return;
      const { minX, minY, maxX, maxY } = wallField.bounds;
      const fallbackR = getEffectiveBobRadius(pendulumHandle);

      const contain = (bob: Matter.Body) => {
        const r = bob.circleRadius ?? fallbackR;
        let x = bob.position.x;
        let y = bob.position.y;
        const crossed: { wall: BoundaryWall; side: BoundarySide }[] = [];
        const left = wallForSide("left");
        if (left && x < minX) {
          x = minX + r;
          crossed.push({ wall: left, side: "left" });
        }
        const right = wallForSide("right");
        if (right && x > maxX) {
          x = maxX - r;
          crossed.push({ wall: right, side: "right" });
        }
        const top = wallForSide("top");
        if (top && y < minY) {
          y = minY + r;
          crossed.push({ wall: top, side: "top" });
        }
        const bottom = wallForSide("bottom");
        if (bottom && y > maxY) {
          y = maxY - r;
          crossed.push({ wall: bottom, side: "bottom" });
        }

        if (crossed.length === 0) {
          boundaryCrossSides.delete(bob.id);
          return;
        }

        const prevSides = boundaryCrossSides.get(bob.id);
        Matter.Body.setPosition(bob, { x, y });
        const curSides = new Set<BoundarySide>();
        for (const { wall, side } of crossed) {
          curSides.add(side);
          if (!prevSides || !prevSides.has(side)) {
            handleWallHit(wall.body, bob, now);
          } else {
            // Sustained press: bleed the outward velocity component so it
            // can't keep accumulating against the clamp.
            const vn =
              bob.velocity.x * wall.normal.x + bob.velocity.y * wall.normal.y;
            if (vn < 0) {
              Matter.Body.setVelocity(bob, {
                x: bob.velocity.x - vn * wall.normal.x,
                y: bob.velocity.y - vn * wall.normal.y,
              });
            }
          }
        }
        boundaryCrossSides.set(bob.id, curSides);
      };

      for (const bob of pendulumHandle.bobs) contain(bob);
      for (const shard of shards) contain(shard);
    }

    // --- Behavior bobs ---------------------------------------------------

    // hunter (Ravager): steer every freed bob toward the nearest live circle so
    // a snapped Ravager devours zones Pac-Man style. Runs only while snapped and
    // homing; ends after `satiationEats` eats or `satiationMs`, after which the
    // freed bobs coast and the normal escape/idle end-of-run logic takes over.
    function steerHomingBobs(now: number) {
      if (!homingActive || !behavior) return;
      const satEats = behavior.satiationEats ?? 16;
      const satMs = behavior.satiationMs ?? 3500;
      if (homingEats >= satEats || now - homingStartedAt > satMs) {
        homingActive = false;
        return;
      }
      const accel = behavior.chaseAccel ?? 0.09;
      const maxSpeed = behavior.chaseMaxSpeed ?? 60;
      for (const bob of getOrderedBobBodies(pendulumHandle)) {
        let best: HitZoneHandle | null = null;
        let bestD = Infinity;
        for (const h of field.zones) {
          const dx = h.zone.position.x - bob.position.x;
          const dy = h.zone.position.y - bob.position.y;
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = h;
          }
        }
        if (!best) {
          homingActive = false;
          return;
        }
        const dx = best.zone.position.x - bob.position.x;
        const dy = best.zone.position.y - bob.position.y;
        const len = Math.hypot(dx, dy) || 1;
        const desiredX = (dx / len) * maxSpeed;
        const desiredY = (dy / len) * maxSpeed;
        Matter.Body.setVelocity(bob, {
          x: bob.velocity.x + (desiredX - bob.velocity.x) * accel,
          y: bob.velocity.y + (desiredY - bob.velocity.y) * accel,
        });
      }
    }

    // piercer (Arrow): every `dashIntervalMs` of live swing, fire a straight-
    // line burst along the bob's current heading so it spears through a row of
    // circles instead of only grazing the arc. The rope reels it back after.
    function dashPiercer(now: number) {
      if (!behavior) return;
      const interval = behavior.dashIntervalMs ?? 1400;
      if (now - lastDashAt < interval) return;
      // No per-run cap — the rope's durability is the limiter while strung. Once
      // snapped the dash decays per proc (dashCount is reset to 0 at snap) so the
      // freed bob tapers to an idle-end instead of dashing forever.
      const dashSpeed =
        (behavior.dashSpeed ?? 78) *
        (pendulumHandle.snapped ? Math.pow(POST_SNAP_PROC_DECAY, dashCount) : 1);
      const cap = 72 * WORLD_SCALE;
      const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
      const sp = Math.hypot(tip.velocity.x, tip.velocity.y);
      // Only fire when there's a real swing to spear along.
      if (sp < 2) return;
      const ux = tip.velocity.x / sp;
      const uy = tip.velocity.y / sp;
      for (const bob of pendulumHandle.bobs) {
        const nx = bob.velocity.x + ux * dashSpeed;
        const ny = bob.velocity.y + uy * dashSpeed;
        Matter.Body.setVelocity(bob, {
          x: Math.max(-cap, Math.min(cap, nx)),
          y: Math.max(-cap, Math.min(cap, ny)),
        });
      }
      // Post-snap the rope is detached, so there's nothing to whip — the dash
      // just flings the freed bob along its heading.
      if (!pendulumHandle.snapped) propagateRopeWhip(pendulumHandle, tip.velocity, 0.05);
      lastDashAt = now;
      dashCount += 1;
      playGameSound("maneuver", { variant: "pierce" });
      emitManeuver(effects, tip.position, effectText.pierce, now);
    }

    // magnet (Lodestone): drag nearby circles and loose tokens toward the tip
    // bob's arc. Circles relocate when hit (so they never permanently collapse
    // onto the bob); tokens just get easier to scoop. Pull eases with distance.
    function magnetPull(
      dt: number,
      override?: { pullStrength: number; tokenPullStrength: number; radius?: number }
    ) {
      if ((!behavior && !override) || dt <= 0) return;
      const radius = override?.radius ?? behavior?.pullRadius ?? 780;
      const comboPull = override ? 1 : (rigCombo?.pullMult ?? 1);
      const zoneStrength =
        (override?.pullStrength ?? behavior?.pullStrength ?? 2.4) * comboPull * (dt / 1000);
      const tokenStrength =
        (override?.tokenPullStrength ?? behavior?.tokenPullStrength ?? 4) * comboPull * (dt / 1000);
      const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
      const radiusSq = radius * radius;

      for (const h of field.zones) {
        const dx = tip.position.x - h.zone.position.x;
        const dy = tip.position.y - h.zone.position.y;
        const dSq = dx * dx + dy * dy;
        if (dSq > radiusSq || dSq < 1) continue;
        const d = Math.sqrt(dSq);
        const k = Math.min(0.5, zoneStrength * (1 - d / radius));
        const nx = h.zone.position.x + dx * k;
        const ny = h.zone.position.y + dy * k;
        h.zone.position = { x: nx, y: ny };
        Matter.Body.setPosition(h.body, { x: nx, y: ny });
      }

      // Tokens: nudge the canonical base position; tickTokens re-syncs the body
      // (and its idle bob) from it later this frame.
      for (const t of tokenField.tokens) {
        if (t.token.consumed) continue;
        const dx = tip.position.x - t.token.position.x;
        const dy = tip.position.y - t.token.position.y;
        const dSq = dx * dx + dy * dy;
        if (dSq > radiusSq || dSq < 1) continue;
        const d = Math.sqrt(dSq);
        const k = Math.min(0.6, tokenStrength * (1 - d / radius));
        t.token.position.x += dx * k;
        t.token.position.y += dy * k;
      }
    }

    // frenzy (Berserker): scale swing speed with the live combo, ramping up as
    // the chain grows and bleeding back down when it drops. Returns nothing —
    // size scaling is applied separately via setBobRadiusScale. Bidirectional
    // (unlike Speed Ramp) so a broken combo visibly cools the bob back off.
    function applyFrenzyScale(targetMult: number) {
      if (Math.abs(targetMult - frenzyAppliedMult) < 0.001) return;
      const delta = targetMult / frenzyAppliedMult;
      const cap = 60 * WORLD_SCALE;
      for (const bob of pendulumHandle.bobs) {
        let vx = bob.velocity.x * delta;
        let vy = bob.velocity.y * delta;
        const speed = Math.hypot(vx, vy);
        if (speed > cap) {
          const s = cap / speed;
          vx *= s;
          vy *= s;
        }
        Matter.Body.setVelocity(bob, { x: vx, y: vy });
      }
      frenzyAppliedMult = targetMult;
    }

    // frenzy combo stacks → (speedMult, sizeMult). Shared by the speed scaler
    // and the per-frame bob-size scaling so both track the same combo count.
    function frenzyMultipliers(): { speed: number; size: number } {
      return frenzyStatMultipliers(behavior, useGameStore.getState().combo.count);
    }

    // splitter (Breakable): the more pieces it has shed, the smaller, shorter,
    // lighter, and faster the core becomes. Identity (all 1) for other bobs.
    function splitterFactors(): {
      size: number;
      rope: number;
      weight: number;
      cap: number;
    } {
      if (behavior?.kind !== "splitter") {
        return { size: 1, rope: 1, weight: 1, cap: 1 };
      }
      const shed = shedCount;
      const shrink = behavior.shrinkPerShard ?? 0.06;
      return {
        size: Math.max(0.4, 1 - shed * shrink),
        rope: Math.max(0.45, 1 - shed * shrink),
        weight: Math.max(0.3, 1 - shed * (behavior.weightDropPerShard ?? 0.07)),
        cap: 1 + shed * (behavior.speedupPerShard ?? 0.12),
      };
    }

    // Combined per-frame stat multipliers from every active scaling behavior
    // (frenzy size, splitter shed-down, chaos churn). Applied on top of modifier
    // effects when scaling the rig each frame.
    // Pulsar (shockwave every pulseMs) and Comet (scoring tail). Both only fire
    // while the bob is actually moving, so a settling rig can still stall out.
    // Their pops are secondary hits (isEcho): no hit-stop, chains or drops.
    function lateBobTick(now: number) {
      if (behavior?.kind !== "pulsar" && behavior?.kind !== "comet") return;
      const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
      const moving = Math.hypot(tip.velocity.x, tip.velocity.y) > STALL_SPEED_THRESHOLD;
      if (behavior.kind === "pulsar") {
        if (!moving || now - lastPulseAt < (behavior.pulseMs ?? 1500)) return;
        lastPulseAt = now;
        const radius = behavior.pulseRadius ?? 450;
        emitRing(effects, tip.position, radius, now, "#c4b5fd");
        playGameSound("token-spawn", { pitch: 0.6, volume: 0.35 });
        for (const h of zonesInRadius(field.zones, tip.position, radius)) {
          scoreZoneHit(h, tip, now, true, behavior.popValue ?? 0.5);
        }
        return;
      }
      pushTrail(cometTrail, tip.position, now, behavior.trailMs ?? 600);
      if (!moving) return;
      // The head scores normally; only the tail behind it pops extra.
      const tail = cometTrail.slice(0, Math.max(0, cometTrail.length - 3));
      const r = getEffectiveBobRadius(pendulumHandle) * (behavior.trailRadiusFraction ?? 2.5);
      for (const h of zonesOnTrail(field.zones, tail, r)) {
        scoreZoneHit(h, tip, now, true, behavior.popValue ?? 0.8);
      }
    }

    function behaviorScales(): { size: number; rope: number; weight: number } {
      const f = frenzyMultipliers();
      const s = splitterFactors();
      return {
        size: f.size * s.size * chaosSizeCur * singularityScale(behavior, singularityHits),
        rope: s.rope * chaosRopeCur,
        weight: s.weight * chaosWeightCur,
      };
    }

    // Angular-speed-cap multiplier from the same behaviors. Kept separate so the
    // afterUpdate clamp can read it without recomputing the frame's full scales.
    function behaviorCapMult(): number {
      return frenzyMultipliers().speed * splitterFactors().cap * chaosCapCur;
    }

    // teleport (TP): blink the rig to a random spot in the cage on a cadence.
    // teleportRig drops the bob at that spot — out past the rope's reach, in
    // open field — and the stretched rope reels it back in, so a short rope
    // hauls it home hard and a long rope lets it roam.
    function teleportTick(now: number) {
      if (behavior?.kind !== "teleport") return;
      if (now - lastTeleportAt < (behavior.teleportIntervalMs ?? 1100)) return;
      // No per-run cap — the rope's durability is the limiter while strung.
      lastTeleportAt = now;
      const cage = wallField.bounds;
      const tx = cage.minX + Math.random() * (cage.maxX - cage.minX);
      const ty = cage.minY + Math.random() * (cage.maxY - cage.minY);
      // Once snapped the rope can't reel the bob back, so the blink-fling decays
      // per proc (teleportCount is reset to 0 at snap): each freed blink lands it
      // with less speed until it drops below the stall threshold and idles out.
      const speed =
        (behavior.teleportSpeed ?? 42) *
        (pendulumHandle.snapped ? Math.pow(POST_SNAP_PROC_DECAY, teleportCount) : 1);
      teleportCount += 1;
      if (pendulumHandle.snapped) {
        // No rope to re-lay — blink the freed bob straight to the spot and fling
        // it off in a random direction so it keeps ricocheting and scoring.
        for (const bob of getOrderedBobBodies(pendulumHandle)) {
          Matter.Body.setPosition(bob, { x: tx, y: ty });
          const ang = Math.random() * Math.PI * 2;
          Matter.Body.setVelocity(bob, {
            x: Math.cos(ang) * speed,
            y: Math.sin(ang) * speed,
          });
        }
      } else {
        teleportRig(pendulumHandle, tx, ty, speed);
      }
      const at = pendulumHandle.bobs[pendulumHandle.bobs.length - 1].position;
      playGameSound("token-spawn", { pitch: 1.4, volume: 0.4 });
      emitHit(effects, { x: at.x, y: at.y }, now, {
        color: "#a78bfa",
        points: 0,
        intensity: 1,
      });
      emitManeuver(effects, { x: at.x, y: at.y }, effectText.blink, now);
    }

    // rocket (Rocket): continuous thrust along the bob's heading that ramps up
    // from launch and stacks hard with an active Speed Ramp. No launch kick —
    // the bob starts near-still (see the launch handler) and builds speed here.
    function rocketTick(now: number, dt: number) {
      if (behavior?.kind !== "rocket" || dt <= 0) return;
      const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
      const pivot = pendulumHandle.pivot.position;
      const sp = Math.hypot(tip.velocity.x, tip.velocity.y);
      let tx: number;
      let ty: number;
      if (sp > 0.5) {
        tx = tip.velocity.x / sp;
        ty = tip.velocity.y / sp;
      } else {
        // Stalled: thrust along the orbital tangent so it spins back up.
        const rx = tip.position.x - pivot.x;
        const ry = tip.position.y - pivot.y;
        const r = Math.hypot(rx, ry) || 1;
        tx = -ry / r;
        ty = rx / r;
      }
      const ramp = Math.min(1, (now - rocketLaunchAt) / (behavior.rocketRampMs ?? 3500));
      let thrust = (behavior.rocketAccel ?? 120) * (dt / 1000) * ramp;
      const rampMult = getSpeedRampMultiplier(useGameStore.getState().activeModifiers, now);
      if (rampMult > 1) thrust *= 1 + (rampMult - 1) * (behavior.rampSynergy ?? 3);
      let cap = behavior.rocketMaxSpeed ?? 138;
      // Post-snap there's no rope to fray, so the engine winds down on its own:
      // decay both the thrust and the speed cap per second since the snap.
      // Decaying the cap (not just the thrust) is what actively brakes the freed
      // bob — thrust alone would just hold it pinned at full cap speed.
      if (pendulumHandle.snapped) {
        const decay = Math.pow(POST_SNAP_THRUST_DECAY_PER_SEC, (now - snappedAt) / 1000);
        thrust *= decay;
        cap *= decay;
      }
      for (const bob of pendulumHandle.bobs) {
        let nx = bob.velocity.x + tx * thrust;
        let ny = bob.velocity.y + ty * thrust;
        const mag = Math.hypot(nx, ny);
        if (mag > cap) {
          const s = cap / mag;
          nx *= s;
          ny *= s;
        }
        Matter.Body.setVelocity(bob, { x: nx, y: ny });
      }
    }

    // rocket durability: the rope only frays while the bob is flung out at the
    // very edge of its reach. Returns true when wear should accrue this frame.
    function rocketRopeAtLimit(): boolean {
      if (behavior?.kind !== "rocket") return true;
      const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
      const pivot = pendulumHandle.pivot.position;
      const dist = Math.hypot(tip.position.x - pivot.x, tip.position.y - pivot.y);
      const reach =
        rigReach(pendulumHandle) + Math.max(4, getEffectiveBobRadius(pendulumHandle) * 0.35);
      return dist >= reach * (behavior.limitDrainFraction ?? 0.95);
    }

    // splitter: chip a free-flying piece off the core, flung in a random
    // direction. Pieces carry a `bob-shard-*` label so the existing wall/token
    // collision paths treat them as bobs, and they're added to the zone-hit
    // sweep as half-value (echo) hitters so they score without snowballing.
    function shedShard(now: number, fromPos: { x: number; y: number }) {
      if (behavior?.kind !== "splitter") return;
      if (shedCount >= (behavior.maxShards ?? 10)) return;
      shedCount += 1;
      const baseR = getEffectiveBobRadius(pendulumHandle);
      const r = Math.max(6, baseR * (behavior.shardRadiusFraction ?? 0.45));
      const ang = Math.random() * Math.PI * 2;
      const speed = behavior.shedSpeed ?? 48;
      const body = Matter.Bodies.circle(fromPos.x, fromPos.y, r, {
        label: `bob-shard-${shedCount}`,
        frictionAir: 0.006,
        restitution: 0.5,
        friction: 0.05,
        // Shed pieces are scoring bobs, so they bounce off in-field ring walls.
        collisionFilter: { category: COLLISION.BOB },
      });
      const mass = Math.max(0.5, pendulumHandle.baseMass * 0.5);
      Matter.Body.setMass(body, mass);
      Matter.Body.setInertia(body, Math.max(1, mass * r * r));
      Matter.World.add(engineHandle.world, body);
      Matter.Body.setVelocity(body, {
        x: Math.cos(ang) * speed,
        y: Math.sin(ang) * speed,
      });
      Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.4);
      shards.push(body);
      playGameSound("rope-snap", { volume: 0.35, pitch: 1.3 });
      emitHit(effects, fromPos, now, { color: "#fca5a5", points: 0, intensity: 1.1 });
    }

    // chaos (Random): every reroll, pick fresh random targets bounded by the
    // roster's stat extremes (relative to this bob's own base), then smoothly
    // blend the current multipliers toward them so the rig is in constant flux.
    function chaosTick(now: number, dt: number) {
      if (behavior?.kind !== "chaos") return;
      if (now - lastChaosRollAt > (behavior.chaosRerollMs ?? 900)) {
        lastChaosRollAt = now;
        const t = rollChaosTargets(rosterChaosBounds, {
          radius: bobRadius(pendulum),
          weight: pendulum.weight,
          angVel: pendulum.maxAngularVelocity,
        });
        chaosSizeTarget = t.size;
        chaosWeightTarget = t.weight;
        chaosCapTarget = t.cap;
        chaosRopeTarget = t.rope;
      }
      const next = lerpChaos(
        { size: chaosSizeCur, weight: chaosWeightCur, cap: chaosCapCur, rope: chaosRopeCur },
        { size: chaosSizeTarget, weight: chaosWeightTarget, cap: chaosCapTarget, rope: chaosRopeTarget },
        behavior.chaosLerpRate ?? 3,
        dt
      );
      chaosSizeCur = next.size;
      chaosWeightCur = next.weight;
      chaosCapCur = next.cap;
      chaosRopeCur = next.rope;
    }

    // --- Behavior ropes --------------------------------------------------

    // flux (Random Rope): churn the length + durability-drain multipliers toward
    // fresh random targets, mirroring the Chaos bob but for the line. The drain
    // multiplier feeds the durability tick; the length feeds ropeBehaviorLenMult.
    function fluxTick(now: number, dt: number) {
      if (ropeBehavior?.kind !== "flux" || dt <= 0) return;
      if (now - lastFluxRollAt > (ropeBehavior.fluxRerollMs ?? 850)) {
        lastFluxRollAt = now;
        fluxLenTarget = 0.55 + Math.random() * 1.15; // 0.55× … 1.7× reach
        fluxDrainTarget = 0.5 + Math.random() * 2.5; // 0.5× … 3× wear speed
      }
      const a = 1 - Math.exp(-(ropeBehavior.fluxLerpRate ?? 3) * (dt / 1000));
      fluxLenCur += (fluxLenTarget - fluxLenCur) * a;
      fluxDrainCur += (fluxDrainTarget - fluxDrainCur) * a;
    }

    // The per-frame length multiplier contributed by the rope's own behavior,
    // multiplied into setRopeLengthScale alongside the modifier + bob factors.
    //   metronome — sinusoidal pump in/out on a steady beat (self-pumping rig).
    //   flux      — the random length churn above.
    // 1 (a no-op) for every other rope.
    function ropeBehaviorLenMult(now: number): number {
      if (ropeBehavior?.kind === "metronome") {
        const period = ropeBehavior.swingPeriodMs ?? 2600;
        const depth = ropeBehavior.swingDepth ?? 0.28;
        return 1 + depth * Math.sin((2 * Math.PI * (now - ropeEpoch)) / period);
      }
      if (ropeBehavior?.kind === "flux") return fluxLenCur;
      return 1;
    }

    // Legacy belt feed for non-Mechanic-Belt ropes only.
    // The true Mechanic Belt no longer uses payout/stress — the ride only ends
    // when the bob naturally loses speed and grip fades.
    function beltFeed(dt: number) {
      if (ropeBehavior?.kind !== "belt" || pendulumHandle.snapped || dt <= 0) return;

      if (isBeltTunnelAttachment(attachment)) {
        // Stress retired for Mechanic Belt. No payout accumulation.
        return;
      }

      const payoutRate = ropeBehavior.beltPayoutRate ?? 0.07;
      const delta = payoutRate * (dt / 1000);
      const baseLen = attachment.length * pendulumHandle.ropeLengthScale;
      feedBeltRope(pendulumHandle, baseLen * delta);
    }

    // Helper: reset rest pose but leave bobs that were ejected from a Mechanic Belt
    // ride completely alone (they should keep flying as free projectiles).
    function resetPendulumToRestExcludingEjected(handle: PendulumHandle) {
      const originalBobs = handle.bobs;
      handle.bobs = originalBobs.filter((b: any) => !(b as any)._beltEjected);
      resetPendulumToRest(handle);
      handle.bobs = originalBobs;
    }

    // belt conveyor + hard walls: the bob is completely unattached.
    // It gets an initial kick and rides the physical tunnel. The conveyor keeps
    // pushing as long as speed is maintained. When speed drops, grip fades and
    // the bob transitions to bouncing inside the strict tube until the exit.
    function beltConveyor(dt: number, now: number) {
      if (ropeBehavior?.kind !== "belt" || !beltTunnel || pendulumHandle.snapped || dt <= 0)
        return;
      // Once the bob has been thrown out of the exit this run, the conveyor is
      // done with it — never re-rail it or pull it back to the start. It stays a
      // free projectile until the next launch (which clears beltRideEjected).
      if (beltRideEjected) return;

      const conveyorSpeed = (ropeBehavior.beltConveyorSpeed ?? 22) * WORLD_SCALE;
      const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];

      // --- Grip fade: when bob speed is low for a while, the conveyor loses its hold ---
      const currentSpeed = Math.hypot(tip.velocity.x, tip.velocity.y);
      const MIN_CONVEYOR_SPEED = conveyorSpeed * 0.35;
      const LOW_SPEED_FRAMES_TO_RELEASE = 28; // ~0.45s at 60fps physics

      if (currentSpeed < MIN_CONVEYOR_SPEED) {
        beltLowSpeedFrames++;
      } else {
        beltLowSpeedFrames = Math.max(0, beltLowSpeedFrames - 2);
      }

      // Decay grip when stuck slow; recover quickly when moving well.
      // Slower decay helps light bobs (wooden etc.) not feel like they
      // "suddenly snap" off the conveyor.
      if (beltLowSpeedFrames > LOW_SPEED_FRAMES_TO_RELEASE) {
        beltGrip = Math.max(0, beltGrip - 0.011);
      } else if (currentSpeed > MIN_CONVEYOR_SPEED * 1.1) {
        beltGrip = Math.min(1, beltGrip + 0.09);
      }

      // When grip is very low, the powered conveyor has mostly failed, but we
      // still want the physical tunnel walls to constrain the bob (user request).
      // We switch to "degraded / loose in tunnel" mode: almost no propulsion,
      // but full multilayer wall containment keeps the bob inside the hitbox.
      const degraded = beltGrip < 0.18;
      if (beltGrip < 0.04) {
        beltGrip = 0;
      }

      // Golden Token bonus: extra speed along the conveyor while the token-bonus
      // modifier is active. This is specific to the Mechanic Belt experience.
      const activeMods = useGameStore.getState().activeModifiers;
      const hasGoldenBoost = activeMods.some((m) => m.defId === "token-bonus");
      const goldenSpeedMult = hasGoldenBoost ? 1.58 : 1.0;

      const grip = beltGrip; // 0..1 multiplier on all conveyor effects
      const effectiveGrip = degraded ? Math.min(0.09, grip) : grip;

      // Advance the "head" of the conveyor ride (extra speed from Golden Token)
      beltPathT = advanceTunnelProgress(
        beltTunnel,
        beltPathT,
        tip.position.x,
        tip.position.y,
        conveyorSpeed * effectiveGrip * goldenSpeedMult * (dt / 1000)
      );

      // === Strict mid-line conveyor rail (constant speed following) ===
      // The bobs are hard-locked onto the center of the generated path and step
      // along it at a constant conveyor speed (driven by `_beltRailT`, not by
      // velocity). At the exit they're thrown free.
      const activeConveyorSpeed = conveyorSpeed * goldenSpeedMult * Math.max(1.5, effectiveGrip);

      // Only initialize the strict rail once per conveyor activation (on launch).
      // After bobs eject at the end, we do NOT want to automatically re-attach them
      // to the start of the path (that was causing the infinite loop).
      const anyOnRail = pendulumHandle.bobs.some((b: any) => typeof (b as any)._beltRailT === 'number');
      if (!anyOnRail && !beltRailRideInitialized) {
        // Place each bob at the path entry and put it on the rail. Position +
        // velocity are then owned entirely by applyStrictConveyorRail (called
        // just below this frame), so we don't apply a launch kick here — that
        // only fed the old runaway-velocity path.
        const entry = sampleTunnel(beltTunnel, 0);
        for (let i = 0; i < pendulumHandle.bobs.length; i++) {
          const bob = pendulumHandle.bobs[i];
          // Small negative offset so a chain of bobs looks like a short train entering together
          (bob as any)._beltRailT = -i * 0.018;
          Matter.Body.setPosition(bob, entry);
          Matter.Body.setVelocity(bob, { x: 0, y: 0 });
        }
        beltPathT = 0;
        beltRailRideInitialized = true;   // Mark that this conveyor ride has started. No more auto re-attach after ejection.
      }

      // Apply strict center-line following + constant speed.
      // When any bob reaches the end of the path, it is released (ejected) with its current
      // velocity and flies freely into the field like an ejector.
      const didEject = applyStrictConveyorRail(
        beltTunnel,
        pendulumHandle.bobs,
        activeConveyorSpeed,
        dt,
        0.98
      );

      if (didEject) {
        // A bob reached the conveyor exit and was flung free (position + velocity
        // already set on it by applyStrictConveyorRail). The belt bob is a free
        // body with no rope, so there is nothing to detach — we just latch the
        // ejected state so beltConveyor never re-rails it, and finalize the
        // free-projectile physics.
        beltRideEjected = true;
        beltEjectAt = now;

        // Clamp to a strong-but-safe throw: a free body faster than the 200-thick
        // cage wall jumps clean through it in one Matter step (no continuous
        // collision) and vanishes. Well under that, the thrown bob ricochets and
        // stays in play (a normal launch is ~60/step, so this still reads hard).
        const MAX_EJECT_SPEED = 30 * WORLD_SCALE;
        for (const b of pendulumHandle.bobs) {
          delete (b as any)._beltRailT;
          (b as any)._beltEjected = true;
          const sp = Math.hypot(b.velocity.x, b.velocity.y);
          if (sp > MAX_EJECT_SPEED) {
            const k = MAX_EJECT_SPEED / sp;
            Matter.Body.setVelocity(b, { x: b.velocity.x * k, y: b.velocity.y * k });
          }
          b.restitution = 0.5;
          b.friction = 0.05;
          b.frictionAir = 0.006;
          Matter.Body.setAngularVelocity(b, (Math.random() - 0.5) * 0.4);
        }
        syncEchoBobs(0);
        playGameSound("rope-snap");
        const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
        emitManeuver(effects, tip.position, effectText.ejected, now);
      }

      // IMPORTANT: During active strict rail mode, we do NOT touch the bob with containment/walls.
      // All behavior (position on the exact mid line + high velocity from the kick) is handled
      // exclusively by applyStrictConveyorRail on the bob itself.
      // This prevents anything else from fighting the strong kick and speed the bob needs.
      // (Containment is only used in the loose/bouncy phase after the conveyor power ends.)
    }

    // bulwark: harden a fresh random stretch of rope (from the anchor toward the
    // bob) into a rigid wall by stiffening that many leading rope constraints.
    function bulwarkHardenRandomStretch() {
      const ropeLinks = pendulumHandle.constraints.filter(
        (c) => /^rope-\d+$/.test(c.label ?? "")
      );
      if (ropeLinks.length === 0) return;
      const count = 1 + Math.floor(Math.random() * ropeLinks.length);
      for (let i = 0; i < count; i++) {
        const c = ropeLinks[i];
        if (!bulwarkSaved.has(c)) {
          bulwarkSaved.set(c, { stiffness: c.stiffness ?? 0.9, damping: c.damping ?? 0.02 });
        }
        c.stiffness = 1;
        c.damping = 0.18;
      }
      bulwarkActive = true;
    }

    // bulwark (Wall Rope): every wallIntervalMs it hardens a random stretch into
    // a wall; it can't pick up repair drops (handled in collectToken). When the
    // bob whips fast enough it "breaks" the wall — the hardened stretch is
    // repaired (re-softened) and, after a short cooldown, a new wall forms.
    function bulwarkTick(now: number) {
      if (ropeBehavior?.kind !== "bulwark" || pendulumHandle.snapped) return;
      const interval = ropeBehavior.wallIntervalMs ?? 500;
      const breakSpeed = (ropeBehavior.wallBreakSpeed ?? 30) * WORLD_SCALE;
      const repairMs = ropeBehavior.wallRepairMs ?? 700;
      const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
      const tipSpeed = Math.hypot(tip.velocity.x, tip.velocity.y);
      if (bulwarkActive && tipSpeed >= breakSpeed) {
        restoreBulwarkWall();
        bulwarkActive = false;
        bulwarkBrokenUntil = now + repairMs;
        playGameSound("rope-snap", { volume: 0.4, pitch: 1.5 });
        emitManeuver(effects, tip.position, effectText.wallBreak, now);
        return;
      }
      if (!bulwarkActive && now >= bulwarkBrokenUntil && now - lastBulwarkRollAt > interval) {
        lastBulwarkRollAt = now;
        bulwarkHardenRandomStretch();
      }
    }

    // Black Hole map: drag every bob (and Breakable's shed shards) toward the
    // singularity with an inverse-ish pull that strengthens near the core, and
    // "capture" the tip bob when it reaches the event horizon — killing its
    // motion and lighting Run Again so the player can relaunch from the brink.
    // Shards that cross the core are consumed outright.
    function blackHolePullBody(body: Matter.Body, seconds: number) {
      if (!blackHole) return;
      const dx = blackHole.x - body.position.x;
      const dy = blackHole.y - body.position.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist > BLACK_HOLE_REACH) return;
      // Falloff: gentle at the rim, fierce near the core (clamped so it never
      // explodes into a NaN at dist→0).
      const norm = 1 - dist / BLACK_HOLE_REACH;
      const pull = 26 * WORLD_SCALE * (0.25 + norm * norm) * seconds;
      Matter.Body.setVelocity(body, {
        x: body.velocity.x + (dx / dist) * pull,
        y: body.velocity.y + (dy / dist) * pull,
      });
    }

    function blackHoleTick(dt: number) {
      if (!blackHole || dt <= 0) return;
      const seconds = dt / 1000;
      for (const bob of getOrderedBobBodies(pendulumHandle)) {
        blackHolePullBody(bob, seconds);
      }
      for (const shard of shards) {
        blackHolePullBody(shard, seconds);
      }
      // Consume shed pieces that reach the core.
      for (let i = shards.length - 1; i >= 0; i--) {
        const shard = shards[i];
        if (
          Math.hypot(blackHole.x - shard.position.x, blackHole.y - shard.position.y) <=
          BLACK_HOLE_CORE_R
        ) {
          Matter.World.remove(engineHandle.world, shard);
          shards.splice(i, 1);
        }
      }
      // Capture check on the tip bob (the one the player tracks).
      const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
      if (Math.hypot(blackHole.x - tip.position.x, blackHole.y - tip.position.y) <= BLACK_HOLE_CORE_R) {
        if (!blackHoleCaptured) {
          blackHoleCaptured = true;
          playGameSound("token-spawn", { pitch: 0.6, volume: 0.6 });
          emitManeuver(effects, { x: blackHole.x, y: blackHole.y }, effectText.eventHorizon, performance.now());
          const store = useGameStore.getState();
          store.recordBlackHoleCapture();
          store.checkAchievements();
          store.markRunStalled();
        }
        // Drain its motion so it settles into the core (and the idle timer can
        // still close the run if the player doesn't relaunch).
        for (const bob of getOrderedBobBodies(pendulumHandle)) {
          Matter.Body.setVelocity(bob, { x: bob.velocity.x * 0.85, y: bob.velocity.y * 0.85 });
        }
        for (const shard of shards) {
          Matter.Body.setVelocity(shard, {
            x: shard.velocity.x * 0.85,
            y: shard.velocity.y * 0.85,
          });
        }
      }
    }

    // Auto end-of-run (the "hard end" — idle timeout or every freed bob having
    // escaped the cage). On top of stopping the run, this rebuilds the arena:
    // every shattered wall is restored and all durability topped back to
    // pristine, so the next run starts against whole walls.
    function hardEndRun(at: { x: number; y: number }, now: number) {
      useGameStore.getState().endRun();
      if (wallField.breakable) {
        regenerateWallField(engineHandle.world, wallField);
      }
      // Sweep up any of Breakable's shed pieces still bouncing around.
      clearShards();
      // Drop any standing Wall Rope wall so the rig hangs soft between runs.
      restoreBulwarkWall();
      bulwarkActive = false;
      playGameSound("run-complete");
      emitManeuver(effects, at, effectText.runComplete, now);
    }

    function handleCollision(evt: Matter.IEventCollision<Matter.Engine>) {
      if (worldIsStale()) return;
      const now = performance.now();
      for (const pair of evt.pairs) {
        const a = pair.bodyA;
        const b = pair.bodyB;
        const bobBody = a.label.startsWith("bob-")
          ? a
          : b.label.startsWith("bob-")
            ? b
            : null;
        if (!bobBody) continue;

        // Walls have a live hitbox at all times — both during the run (a long
        // swing or an extended Multi-Bob can drive a bob into the cage) and
        // while the freed bobs ricochet after a snap. The dynamic tip/free bobs
        // resolve here via Matter; the kinematic chain/echo bobs that ride the
        // rope are contained separately in containRopeBobsInWalls.
        if (wallField.walls.length > 0 || wallField.obstacles.length > 0) {
          const wallBody =
            a.label === "wall" || a.label === "ring-wall"
              ? a
              : b.label === "wall" || b.label === "ring-wall"
                ? b
                : null;
          if (wallBody) {
            handleWallHit(wallBody, bobBody, now);
            continue;
          }
        }

        const tokenBody = isTokenBody(a) ? a : isTokenBody(b) ? b : null;
        if (!tokenBody) continue;
        const tHandle = findTokenByBody(tokenField, tokenBody);
        if (tHandle) collectToken(tHandle, bobBody, now);
      }
    }

    Matter.Events.on(engineHandle.engine, "collisionStart", handleCollision);

    // Enforce the pendulum's max swing speed every physics step. Done here
    // (not in the RAF loop) so velocity can never escape the cap between the
    // Runner's fixed steps and the next animation frame.
    const clampSwingSpeed = () => {
      // While snapped the bobs are free projectiles, not orbiting the pivot —
      // the angular-velocity clamp assumes an orbit and would mangle them.
      if (pendulumHandle.snapped) return;
      // Mechanic Belt rides a conveyor tunnel — not a pivot orbit — so the
      // angular cap would fight the path follower every step.
      if (ropeBehavior?.kind === "belt") return;
      // Behavior bobs raise their own swing-speed ceiling (Frenzy with combo,
      // Breakable as it sheds, Chaos at random) so their speed scaling isn't
      // immediately clamped back down. behaviorCapMult is 1 for plain bobs.
      const cap = pendulum.maxAngularVelocity * behaviorCapMult();
      clampAngularVelocity(pendulumHandle, cap);
    };
    Matter.Events.on(engineHandle.engine, "afterUpdate", clampSwingSpeed);

    // Hold rope links to their material's stretch limit after every solver
    // step, so heavy bobs don't turn steel rope into a rubber band.
    const ropeStretchGuard = () => enforceRopeStretchLimit(pendulumHandle);
    Matter.Events.on(engineHandle.engine, "afterUpdate", ropeStretchGuard);

    // Catch fast bobs that would otherwise tunnel through the Layers map's thin
    // ring walls between fixed steps. Runs every physics step (including while
    // snapped, when the freed bobs ricochet out through the rings) so a crossing
    // can never slip past unresolved.
    const ringTunnelGuard = () => sweepRingTunneling(performance.now());
    Matter.Events.on(engineHandle.engine, "afterUpdate", ringTunnelGuard);

    // Catch bobs that out-ran the boundary walls within a step (drag-spring
    // whips most of all) and pin them back inside before the frame renders.
    const boundaryTunnelGuard = () => containDynamicBobsInBounds(performance.now());
    Matter.Events.on(engineHandle.engine, "afterUpdate", boundaryTunnelGuard);

    // Render interpolation (high-refresh screens): remember every moving
    // body's pose before each fixed physics step, then draw between that and
    // the current pose (see game/renderInterp.ts). Draw-only; restored in the
    // frame's `finally`, so physics results are unchanged.
    const interpSnap = createInterpSnapshot();
    const snapForInterp = () =>
      snapshotBodies(Matter.Composite.allBodies(engineHandle.world), interpSnap);
    Matter.Events.on(engineHandle.engine, "beforeUpdate", snapForInterp);

    let lastT = performance.now();
    let raf = 0;
    const ctx = canvas.getContext("2d", { alpha: false })!;

    // The live grab that holds the rope under the player's pointer during a
    // hand-swing. Created lazily on the first dragging frame on the rope node
    // nearest the pointer, torn down on release (with a throw). Kept here so it
    // survives across frames within this run's effect.
    let dragConstraint: Matter.Constraint | null = null;
    let dragGrab: GrabTarget | null = null;
    const dragSamples: PointerSample[] = [];

    function frame(now: number) {
      if (worldIsStale()) return;
      const inHitStop = now < hitStopUntil && !dragRef.current;
      // During hit-stop we still keep `lastT` moving forward so we don't
      // dump a huge accumulated delta into particles/effects the frame the
      // freeze ends — instead we just feed dt=0 to everything.
      const dt = inHitStop ? 0 : Math.min(64, now - lastT);
      lastT = now;
      engineHandle.engine.timing.timeScale = inHitStop ? 0 : 1;
      const store = useGameStore.getState();
      store.expireModifiers(now);
      const comboWindowMs =
        COMBO_DECAY_MS *
        aggregateEffects(store.activeModifiers, store.persistentBonuses).comboWindowMult;
      const feverOn = store.isRunning && isFever(fever, now);
      // Fever freezes the combo clock; it restarts from full when Fever ends.
      if (feverWasOn && !feverOn) store.refreshCombo(now);
      else if (!feverOn) store.decayCombo(now, comboWindowMs);
      feverWasOn = feverOn;

      const pulseSeq = useRunFx.getState().pulseSeq;
      if (pulseSeq !== handledPulseSeq) {
        handledPulseSeq = pulseSeq;
        firePulse(now);
      } else if (perks$.autoPulse && store.autoRun && store.isRunning && canPulse(pulse, now)) {
        // Autopilot perk: takes only sure PERFECTs, never the finale dash.
        const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
        if (
          !pendulumHandle.snapped &&
          ropeBehavior?.kind !== "belt" &&
          isPerfectPulse(pendulumHandle.pivot.position, tip.position, tip.velocity, 0.4)
        ) {
          firePulse(now);
        }
      }

      // --- Manual swing: spring the grabbed bob toward the pointer ----------
      // A live grab (mouse or touch) pulls the tip bob toward the world point
      // under the player's finger, so the rope swings by hand. Disabled for a
      // snapped/flying rig and the unattached belt bob.
      const drag = dragRef.current;
      const dragging =
        drag != null &&
        !pendulumHandle.snapped &&
        !isBeltTunnelAttachment(attachment);
      if (dragging) {
        const tip = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];
        if (tip) {
          const pivot = pendulumHandle.pivot.position;
          const bobR = getEffectiveBobRadius(pendulumHandle);
          const bobLinkLen = Math.max(4, bobR * 0.35);
          if (!dragGrab) {
            // Hold the rope where the player grabbed it: the nearest rope node
            // (or the tip bob), not always the tip.
            dragGrab = pickGrabTarget(
              pendulumHandle,
              { x: drag!.worldX, y: drag!.worldY },
              rigReach(pendulumHandle) + bobLinkLen
            );
          }
          // The rope can never be stretched by the hand: the player only sets
          // the swing ANGLE. Clamp the grab target onto the pivot-centered reach
          // circle of the held point so pulling outward just rotates the taut
          // line, never extends it. Pulling inward is allowed (the line below
          // the hand goes slack), exactly like a real rope.
          const maxReach = dragGrab?.reach ?? rigReach(pendulumHandle) + bobLinkLen;
          let tx = drag!.worldX - pivot.x;
          let ty = drag!.worldY - pivot.y;
          const d = Math.hypot(tx, ty);
          if (d > maxReach && d > 1e-3) {
            const s = maxReach / d;
            tx *= s;
            ty *= s;
          }
          let targetX = pivot.x + tx;
          let targetY = pivot.y + ty;
          // The cage bounds the hand too. Matter solves constraints BEFORE
          // collision detection, so a spring target inside/behind a wall drags
          // the bob into it — and a hard whip moves it farther than the wall's
          // thickness in one step, ending the step beyond the wall with no
          // contact ever generated. Clamp the target so the whole bob stays
          // inside every standing wall; broken sides stay open.
          if (wallField.walls.length > 0) {
            const { minX, minY, maxX, maxY } = wallField.bounds;
            if (wallForSide("left") && targetX < minX + bobR) targetX = minX + bobR;
            if (wallForSide("right") && targetX > maxX - bobR) targetX = maxX - bobR;
            if (wallForSide("top") && targetY < minY + bobR) targetY = minY + bobR;
            if (wallForSide("bottom") && targetY > maxY - bobR) targetY = maxY - bobR;
          }

          if (!dragConstraint) {
            dragSamples.length = 0;
            dragConstraint = Matter.Constraint.create({
              pointA: { x: targetX, y: targetY },
              bodyB: dragGrab?.body ?? tip,
              pointB: { x: 0, y: 0 },
              stiffness: GRAB_STIFFNESS,
              damping: GRAB_DAMPING,
              length: 0,
              label: "manual-drag",
            });
            Matter.Composite.add(engineHandle.world, dragConstraint);
            // Grabbing an idle pendulum begins a run so the released swing
            // scores and persists. Suppress the launch slingshot — the player's
            // own drag is the launch.
            if (!store.isRunning) {
              suppressLaunchImpulseRef.current = true;
              store.startRun();
            } else if (store.runStalled) {
              useGameStore.setState({ runStalled: false });
            }
            runIdleMs = 0;
            runStallLowMs = 0;
          }
          dragConstraint.pointA = { x: targetX, y: targetY };
          pushPointerSample(dragSamples, { t: now, x: targetX, y: targetY });
        }
      } else if (dragConstraint) {
        // Release: throw the held point with the hand's recent velocity so the
        // rope whips instead of just drifting off the spring.
        const held = dragConstraint.bodyB;
        Matter.Composite.remove(engineHandle.world, dragConstraint);
        dragConstraint = null;
        if (held && !pendulumHandle.snapped) {
          const v = throwVelocity(dragSamples);
          if (v.x !== 0 || v.y !== 0) Matter.Body.setVelocity(held, v);
        }
        dragGrab = null;
        dragSamples.length = 0;
      } else {
        dragGrab = null;
      }

      const effects$ = aggregateEffects(store.activeModifiers, store.persistentBonuses);
      // Behavior bobs scale their rig on top of modifier effects: Frenzy grows
      // with the combo, Breakable shrinks as it sheds, Chaos churns everything.
      // For a plain bob every factor is 1 (a no-op).
      const scales = behaviorScales();
      const sizeScaleNow = effects$.bobSizeMult * scales.size;
      const weightScaleNow = effects$.weightMult * scales.weight;
      // Apply the radius scale BEFORE the weight scale: Matter.Body.scale()
      // recomputes mass from area, so if it ran last it would drag the bob's
      // mass with its size and the two could never diverge. Setting weight last
      // makes mass = baseMass * weightScale the final authority (inertia stays
      // geometry-consistent), so the Chaos Bob can roll a tiny-but-heavy
      // wrecking ball or a huge-but-light balloon independently.
      // Rope behaviors churn the effective length too: flux randomly, metronome
      // sinusoidally. `ropeBehaviorLenMult` is 1 for ordinary ropes.
      fluxTick(now, dt);
      setBobRadiusScale(pendulumHandle, sizeScaleNow);
      setPendulumWeightScale(pendulumHandle, weightScaleNow);
      setRopeLengthScale(
        pendulumHandle,
        effects$.ropeLengthMult * scales.rope * ropeBehaviorLenMult(now)
      );
      setGravity(
        engineHandle,
        site.gravity *
          effects$.accelerationMult *
          (tideMechanic && useGameStore.getState().isRunning ? tideAt(tideMechanic, now - gustEpoch).mult : 1)
      );
      // Mass-per-area: how dense the bob currently is relative to a plain rig.
      // >1 reads heavy (dark core), <1 reads hollow. Drives the render cue so a
      // small heavy bob looks distinct from a small light one.
      const bobDensity = weightScaleNow / Math.max(0.15, sizeScaleNow * sizeScaleNow);

      // Conveyor feeds rope before physics reads stretch for this frame.
      if (store.isRunning && !pendulumHandle.snapped && dt > 0) {
        beltFeed(dt);
      }

      // --- Rope durability: drain while swinging, snap at zero ---
      if (store.isRunning && !pendulumHandle.snapped && dt > 0) {
        if (ropeBehavior?.kind !== "belt") {
          // Heavier bobs (and the weight-mult modifier) wear the rope faster. A
          // Nitro (glass-cannon) bob multiplies the drain so it snaps early; the
          // Random Rope (flux) multiplies it by its churning drain factor.
          const wearWeight = pendulum.weight * effects$.weightMult;
          const drainMult =
            effects$.durabilityDrainMult *
            perks$.drainMult *
            (feverOn ? FEVER.drainMult : 1) *
            (rigCombo?.drainMult ?? 1) *
            (behavior?.durabilityDrainMult ?? 1) *
            (ropeBehavior?.kind === "flux" ? fluxDrainCur : 1);
          // Rocket's rope only wears while the bob is flung out at the very edge
          // of its reach — gentle near the pivot, frays hard at full extension.
          if (rocketRopeAtLimit()) {
            durability -=
              durabilityDrainPerSec(ropeMaterial, wearWeight) * drainMult * (dt / 1000);
          }
        }
        if (durability <= 0 && ropeBehavior?.kind !== "belt") {
          durability = 0;
          snappedAt = now;
          // Seed the post-snap wind-down. Zeroing lastDashAt/lastTeleportAt lets
          // the first freed proc fire promptly, and zeroing dashCount/teleportCount
          // restarts them as the decay index (proc 0 = full strength, then each
          // subsequent freed proc adds POST_SNAP_PROC_DECAY^N less) so the freed
          // bob tapers to a natural idle-end.
          lastDashAt = 0;
          dashCount = 0;
          lastTeleportAt = 0;
          teleportCount = 0;
          // A Ravager (hunter) keeps its momentum with no random scatter so the
          // homing steering can immediately aim the freed bob at live circles.
          const hunting = behavior?.kind === "hunter";
          snapRope(pendulumHandle, { scatter: !hunting });
          if (hunting) {
            homingActive = true;
            homingEats = 0;
            homingStartedAt = now;
          }
          syncEchoBobs(0);
          playGameSound("rope-snap");
          emitManeuver(
            effects,
            pendulumHandle.bobs[pendulumHandle.bobs.length - 1].position,
            hunting ? effectText.feast : effectText.snap,
            now,
            { scale: 1.8, shake: 8, color: "#fca5a5" }
          );
        }
      }

      // While snapped the rope is detached — its constraint forces and the
      // chain-bob repositioning no longer apply to the free-flying bobs.
      if (!pendulumHandle.snapped) tickAttachmentPhysics(pendulumHandle);

      // Stress-based snap for the Mechanic Belt has been retired.
      // The conveyor ride now only ends naturally when grip decays (bob loses speed).
      const snapped = pendulumHandle.snapped;

      if (store.isRunning && dt > 0 && !snapped) {
        const targetRampMult = getSpeedRampMultiplier(store.activeModifiers, now);
        if (targetRampMult <= 1) {
          speedRampAppliedMult = 1;
        } else {
          speedRampAppliedMult = applySpeedRampDelta(
            pendulumHandle,
            targetRampMult,
            speedRampAppliedMult
          );
        }
      }
      // Behavior identity carries through the snap finale: these keep driving
      // the freed bob (or the field around it) after a snap too, not just while
      // strung. The passive churns (frenzy speed-bleed, magnet pull, chaos
      // stat-churn) run for the whole finale; the re-energizing effects (piercer
      // dash, teleport blink, rocket thrust) also keep firing the whole time,
      // but post-snap they decay per proc (see dashPiercer / teleportTick /
      // rocketTick) so the freed bob still winds down to a natural escape/idle end.
      if (store.isRunning && dt > 0) {
        // Frenzy: ramp swing speed with the combo (bidirectional — bleeds back
        // down when the chain breaks). No-op (target 1) for non-frenzy bobs.
        applyFrenzyScale(frenzyMultipliers().speed);
        // Lodestone: drag nearby circles + loose tokens toward the bob.
        if (pulseMechanic) {
          // Magnet Storm: the map's own pulse, on top of any bob/modifier pull.
          const pulse = magnetPulseAt(pulseMechanic, now - gustEpoch);
          if (pulse.strength > 0) {
            const k = pulseMechanic.pullStrength * pulse.strength;
            magnetPull(dt, { pullStrength: k, tokenPullStrength: k * 1.6, radius: pulseMechanic.radius });
          }
        }
        if (conveyorMechanic) {
          const dx = conveyorAt(conveyorMechanic, now - gustEpoch).velocity * (dt / 1000);
          conveyorOffset += dx;
          shiftZones(field.zones, dx, field.bounds);
        }
        if (behavior?.kind === "magnet" || behavior?.kind === "singularity") magnetPull(dt);
        else if (effects$.orbPullStrength > 0) {
          // Orb Magnet modifier: a weaker, timed version of the Lodestone pull.
          magnetPull(dt, { pullStrength: effects$.orbPullStrength, tokenPullStrength: effects$.orbPullStrength * 1.6 });
        }
        // Chaos: stat churn (size/weight/cap), applied via the per-frame scales.
        if (behavior?.kind === "chaos") chaosTick(now, dt);
        // Pulsar shockwaves + Comet tail pops.
        lateBobTick(now);
        // Rope behaviors: belt conveyor steering + bulwark wall cycle (both
        // self-guard to the strung phase). Black hole pull runs whole-field on
        // its map (strung and freed alike).
        if (ropeBehavior?.kind === "belt") beltConveyor(dt, now);

        // Always keep the bob constrained inside the conveyor tunnel walls
        // (the physical "tube" hitbox). After the conveyor snaps we switch to
        // bouncy mode so the bob ricochets energetically off the walls instead
        // of sliding gently.
        if (ropeBehavior?.kind === "belt" && beltTunnel && beltTunnelWallsActive) {
          const corridor = (ropeBehavior.beltCorridorWidth ?? 39) * WORLD_SCALE;
          const isLoose = beltGrip < 0.22; // after conveyor snap / loose phase

          // Only keep walls for bobs still on the conveyor rail.
          // Once a bob reaches the end of the path it is ejected and should fly free.
          const activeBobs = pendulumHandle.bobs.filter((b: any) => typeof b._beltRailT === 'number');

          for (const bob of activeBobs) {
            applyBeltTunnelContainment(beltTunnel, [bob], corridor * 0.5, {
              restitution: isLoose ? 0.72 : 0.32,
              bouncy: isLoose,
              strict: isLoose,
            });
          }
        }

        if (ropeBehavior?.kind === "bulwark") bulwarkTick(now);
        blackHoleTick(dt);
        if (gustSchedule && gustMechanic) {
          gustNow = gustAt(gustSchedule, now - gustEpoch);
          applyGust(
            snapped
              ? [...getOrderedBobBodies(pendulumHandle), ...shards]
              : [...getOrderedBobBodies(pendulumHandle), ...pendulumHandle.ropeSegments, ...shards],
            gustNow,
            gustMechanic.accel,
            dt
          );
        }
        if (bumperField) {
          // Strung, only the tip can reach the orbit (chain bobs are placed
          // on the rope each frame); after a snap every freed body can.
          const bobR = getEffectiveBobRadius(pendulumHandle);
          const hits = bumperField.tick(
            snapped
              ? [...getOrderedBobBodies(pendulumHandle), ...shards]
              : [pendulumHandle.bobs[pendulumHandle.bobs.length - 1]],
            (b) => (shards.includes(b) ? b.circleRadius ?? bobR : bobR),
            ANCHOR,
            rigReach(pendulumHandle),
            now,
            now
          );
          for (const hit of hits) {
            emitHit(effects, hit.at, now, { color: "#f1f5f9", points: 0, intensity: 1.1 });
            if (now - lastBumperHitAt > 150) {
              emitManeuver(effects, hit.at, effectText.bumperHit, now);
              playGameSound("zone-hit", { pitch: 1.35, volume: 0.45 });
            }
            lastBumperHitAt = now;
          }
        }
        // Re-energizing effects fire every frame they're due, strung or freed —
        // the rope economy limits them while strung, the per-proc/per-second
        // decay (applied inside each) winds them down once freed.
        // Piercer: periodic straight-line dash through a row of circles.
        if (behavior?.kind === "piercer") dashPiercer(now);
        // TP: random blinks. Rocket: continuous thrust.
        if (behavior?.kind === "teleport") teleportTick(now);
        if (behavior?.kind === "rocket") rocketTick(now, dt);
      }
      if (site.ambient && store.isRunning) {
        applyAmbientForce(engineHandle, pendulumHandle.bobs, site.ambient);
        if (!snapped) {
          applyAmbientForce(engineHandle, pendulumHandle.ropeSegments, {
            x: site.ambient.x * 0.35,
            y: site.ambient.y * 0.35,
          });
        }
      }

      // Spawn / despawn echo sensor bodies to match the active Multi-Bob
      // modifier, then snap them onto the rope line trailing the real bob.
      // Echoes are rope-relative, so they're suppressed during a free-fly.
      // Hydra grows its own scoring "heads" (echoes) as it hits, on top of any
      // Multi-Bob echoes. `hydraBonusEcho` is 0 for every other bob.
      syncEchoBobs(snapped ? 0 : effects$.echoCount + hydraBonusEcho);
      syncEchoBobScales();
      if (!snapped) {
        positionChainBobs(pendulumHandle);
        positionEchoBobs();
        // Give the rope-riding bobs (twin/triple links + Multi-Bob echoes) a
        // real wall hitbox during the run: clamp them inside the cage and let
        // them wear down breakable walls, just like the freed bobs after a snap.
        containRopeBobsInWalls(now, dt);
      }
      if (store.isRunning && !pendulumHandle.snapped && dt > 0) {
        // Hits refill it too. After the snap only hits don't: the finale is
        // played with the charges that are left, so it always ends.
        rechargePulse(pulse, PULSE.perSecond * (dt / 1000), maxPulseCharges());
      }
      tickPendingPops(now);
      tickBobZoneHits(now);
      tickTokens(tokenField, now);
      const reaped = reapTokens(engineHandle.world, tokenField, now);
      if (reaped.expired.length > 0) {
        playGameSound("token-expire", { volume: 0.7 });
      }

      if (prepRunPendingRef.current) {
        prepRunPendingRef.current = false;
        // A snapped rig (e.g. Run Again pressed mid-finale) must be re-strung
        // before it can swing again, and the fresh run starts at full durability.
        if (pendulumHandle.snapped) restoreRope(pendulumHandle);
        if (ropeBehavior?.kind === "belt") {
          if (isBeltTunnelAttachment(attachment)) {
            beltVirtualPayout = resetBeltVirtual();
          } else {
            resetBeltPayout(pendulumHandle);
          }
        }
        durability = 1;
        perks$ = perkEffects(useGameStore.getState().perks);
        pulse.charges = maxPulseCharges();
        pulse.lastAt = -Infinity;
        pulsedThisRun = false;
        resetFeverRun(fever);
        feverWasOn = false;
        behaviorHits = 0;
        pendingPops.length = 0;
        motionTrail.length = 0;
        hitterPrev.clear();
        // Every fresh run starts against a pristine arena: rebuild any walls
        // shattered last run and top all durability back up. This runs on every
        // launch (manual Run Again or Auto-Run), which bypass the hard-end
        // timeout, so walls always reset between runs — not only on a hard end.
        if (wallField.breakable) {
          regenerateWallField(engineHandle.world, wallField);
        }
        // Reroll every hit zone (new positions and new multipliers) so each
        // new run gets a fresh playfield. Stale tokens from a prior run go
        // with it — they shouldn't survive into a new launch.
        // A run started by grabbing the idle rig keeps the field the player is
        // looking at: rerolling circles and wiping tokens under their hand made
        // the scene jump the moment they grabbed the rope.
        if (!suppressLaunchImpulseRef.current) {
          field.bounds = zoneSpawnBounds();
          regenerateHitZones(
            engineHandle.world,
            field,
            pendulumReach,
            spawnClearance
          );
          for (const h of field.zones) rollOrb(h);
          destroyTokenField(engineHandle.world, tokenField);
        }
        resetBehaviorRunState();
        if (suppressLaunchImpulseRef.current) {
          // A hand-swing started this run: no slingshot, no reset-to-rest. The
          // bob stays under the player's grip and their drag drives the swing.
          suppressLaunchImpulseRef.current = false;
        } else if (ropeBehavior?.kind === "belt" && beltTunnel) {
          resetPendulumToRest(pendulumHandle);
          applyBeltLaunchKick(
            pendulumHandle,
            beltTunnel,
            ropeBehavior.beltKickSpeed ?? 20
          );
        } else {
          // Plan C separation: the Workshop Pump is the dedicated earner; the
          // arena is a spectacle you actually launch into, so Start Run imparts
          // the initial impulse directly.
          launchPendulum(pendulumHandle, attachment, pendulum, {
            twistPowerMult: effects$.twistPowerMult * (rigCombo?.kickMult ?? 1),
          });
        }
        if (rigCombo) {
          emitManeuver(
            effects,
            pendulumHandle.bobs[pendulumHandle.bobs.length - 1].position,
            effectText.rigCombo(
              `${rigCombo.icon} ${locName(lang, "combo", rigCombo.id, rigCombo.name)}`,
              rigCombo.pointMult
            ),
            now
          );
        }
        store.registerSwing();
        runIdleMs = 0;
        runStallLowMs = 0;
        speedRampAppliedMult = 1;
        syncEchoBobs(0);
        maneuvers.reset();
        // Rocket has no launch slingshot: bleed the kick down to a seed so the
        // continuous thrust (rocketTick) builds the swing from near-still. We
        // keep a sliver of the launch direction so the first thrust has a
        // tangent to push along.
        if (behavior?.kind === "rocket") {
          for (const bob of pendulumHandle.bobs) {
            Matter.Body.setVelocity(bob, {
              x: bob.velocity.x * 0.1,
              y: bob.velocity.y * 0.1,
            });
          }
          rocketLaunchAt = now;
        }
        playGameSound("launch");
        emitManeuver(effects, pendulumHandle.bobs[0].position, effectText.launch, now, { shake: 3 });
      }

      if (tokenLaunchPendingRef.current > 0) {
        // Drain one queued spend per frame. Any extras stay in the counter
        // and fire on subsequent frames, so spending N tokens produces N
        // sequential re-launch impulses instead of collapsing into one beat.
        tokenLaunchPendingRef.current -= 1;
        // The store's spendGoldenToken() already guarded on isRunning, but the
        // run may have ended in the gap before the next frame fired. Double-
        // check so we never apply a re-launch to a stopped pendulum.
        if (store.isRunning) {
          // A Golden Token re-strings a snapped rig and refills durability, so
          // any bobs freed by the snap finale come back onto the rope and the
          // run keeps going on a whole rope — on top of the usual re-launch +
          // bonus below.
          hitterPrev.clear();
          if (pendulumHandle.snapped) {
            restoreRope(pendulumHandle);
            // The rig is whole again — a Ravager mid-feast stops hunting.
            homingActive = false;
          }
          // Mechanic Rope: spending a token re-rolls its tunnel route. Wall
          // Rope: the re-strung rope drops any standing wall so it re-cycles.
          rerollBeltTunnel();
          restoreBulwarkWall();
          bulwarkActive = false;
          if (ropeBehavior?.kind === "belt") {
          if (isBeltTunnelAttachment(attachment)) {
            beltVirtualPayout = resetBeltVirtual();
          } else {
            resetBeltPayout(pendulumHandle);
          }
        }
          durability = 1;
          // Spending the token also resets the arena: every shattered wall is
          // rebuilt and all durability topped back up to pristine.
          if (wallField.breakable) {
            regenerateWallField(engineHandle.world, wallField);
          }

          // Each spent Golden Token extends the active bonus and stacks a
          // matching persistent layer — both capped per modifier defId.
          const bonusMs =
            GOLDEN_TOKEN_BASE_DURATION_MS + store.goldenTokenBonusMs + perks$.goldenBonusMs;
          pulse.charges = maxPulseCharges();
          store.pushModifier("token-bonus", now, bonusMs);
          useGameStore.getState().addPersistentBonus("token-bonus", now, bonusMs);

          const boostedState = useGameStore.getState();
          const boostedEffects = aggregateEffects(
            boostedState.activeModifiers,
            boostedState.persistentBonuses
          );
          // Breakable Bob: same fresh core as a new launch — full mass, can shed
          // again on the next zone hits (shards from before the spend are cleared).
          if (behavior?.kind === "splitter") {
            resetSplitterProgress();
            const freshScales = behaviorScales();
            setBobRadiusScale(
              pendulumHandle,
              boostedEffects.bobSizeMult * freshScales.size
            );
            setPendulumWeightScale(
              pendulumHandle,
              boostedEffects.weightMult * freshScales.weight
            );
            setRopeLengthScale(
              pendulumHandle,
              boostedEffects.ropeLengthMult *
                freshScales.rope *
                ropeBehaviorLenMult(now)
            );
          }
          if (ropeBehavior?.kind === "belt" && beltTunnel) {
            // Un-eject so a token spent after the bob was thrown out of the exit
            // puts it back on a fresh conveyor ride from the start, then give it a
            // much stronger launch kick along the path.
            beltRideEjected = false;
            beltEjectAt = 0;
            for (const b of pendulumHandle.bobs) {
              delete (b as any)._beltEjected;
              delete (b as any)._beltRailT;
            }
            beltRailRideInitialized = false;
            resetPendulumToRest(pendulumHandle);
            applyBeltLaunchKick(
              pendulumHandle,
              beltTunnel,
              (ropeBehavior.beltKickSpeed ?? 20) * 1.75
            );
          } else {
            relaunchPendulum(pendulumHandle, attachment, {
              twistPowerMult: boostedEffects.twistPowerMult * (rigCombo?.kickMult ?? 1),
            });
          }
          useGameStore.getState().registerSwing();
          // The pendulum is alive again — clear stall state so Run Again doesn't
          // stay falsely lit during the boost.
          runIdleMs = 0;
          runStallLowMs = 0;
          if (store.runStalled) {
            useGameStore.setState({ runStalled: false });
          }

          // Drop a fresh batch of multiplier circles into the run for the
          // boosted spin to gobble up. Stacking tokens stacks playfield
          // density too — up to the field cap — so the snowball loop has
          // more fuel each successive spend.
          const newZones = spawnExtraZones(
            engineHandle.world,
            field,
            bonusZonesPerGolden(site.hitZoneCount),
            pendulumReach,
            spawnClearance
          );
          for (const nz of newZones) {
            rollOrb(nz);
            emitHit(effects, nz.zone.position, now, {
              color: "#fde047",
              points: 0,
              intensity: 1.1,
            });
          }
          playGameSound("bonus-zones-spawn");
          playGameSound("token-relaunch");

          emitManeuver(
            effects,
            pendulumHandle.bobs[pendulumHandle.bobs.length - 1].position,
            effectText.tokenRelaunch,
            now
          );
        }
      }

      const last = pendulumHandle.bobs[pendulumHandle.bobs.length - 1];

      if (store.isRunning) {
        // Ravager: while the freed bob is still hunting, steer it onto live
        // circles before measuring speed / escape so the homing actually
        // counts toward this frame's motion.
        if (snapped && homingActive) steerHomingBobs(now);

        let maxSpeed = 0;
        // Include the freed chain bobs while snapped so the run only ends once
        // every flying bob has settled, not just the tip.
        for (const bob of getOrderedBobBodies(pendulumHandle)) {
          const s = Math.hypot(bob.velocity.x, bob.velocity.y);
          if (s > maxSpeed) maxSpeed = s;
        }

        // Escape end: once the rope has snapped and every freed bob has flown
        // clear off the field, the run can produce nothing more. End it now so
        // Run Again lights up — without this, the accelerating bobs falling
        // into the void never drop below the idle-speed threshold and the run
        // would hang forever (the wall-less Workshop relies entirely on this).
        // The Mechanic Belt throws its bob free at the conveyor exit without
        // entering the global `snapped` state, so the escape check must also
        // close the run for an ejected belt bob that flies clear of the field
        // (e.g. a wall-less site) — otherwise it would hang forever. Give the
        // freshly-thrown bob a grace window first so it flies its arc / bounces
        // around the cage instead of ending the instant it clips the margin.
        const beltEjected = beltEjectAt > 0;
        const beltEjectFlying =
          beltEjected && now - beltEjectAt < BELT_EJECT_FLY_MS;
        if ((snapped || beltEjected) && !beltEjectFlying) {
          // Escape is measured against the cage rectangle (which grows with the
          // site's cageScale), so a bob still ricocheting inside a large arena
          // isn't mistaken for one that has flown clear of the field.
          const cage = wallField.bounds;
          let allEscaped = true;
          for (const bob of getOrderedBobBodies(pendulumHandle)) {
            if (
              bob.position.x >= cage.minX - FIELD_ESCAPE_MARGIN &&
              bob.position.x <= cage.maxX + FIELD_ESCAPE_MARGIN &&
              bob.position.y >= cage.minY - FIELD_ESCAPE_MARGIN &&
              bob.position.y <= cage.maxY + FIELD_ESCAPE_MARGIN
            ) {
              allEscaped = false;
              break;
            }
          }
          if (allEscaped) {
            hardEndRun(last.position, now);
          }
        }
        // Idle timer with hysteresis: count up once the rig is below the rest
        // threshold, but only zero it back out on a genuine re-swing (a token
        // re-launch crossing the stall speed) — NOT on the low-amplitude rope
        // jitter that lingers as the swing dies. Without the hysteresis a single
        // jitter spike above 0.45 would keep resetting the timer and the run
        // would never auto-end.
        if (dragging) {
          // Held in hand — the run must not idle-out while the player is still
          // grabbing the bob, even if they're holding it nearly still.
          runIdleMs = 0;
        } else if (maxSpeed < RUN_END_SPEED_THRESHOLD) {
          runIdleMs += dt;
        } else if (maxSpeed > STALL_SPEED_THRESHOLD) {
          runIdleMs = 0;
        }
        // Soft stall detection: pendulum has decelerated past its prime and
        // can no longer reasonably reach a hit zone. This flips the launch
        // button into a clickable "Run Again" state before the harder auto
        // end-of-run condition fires.
        if (!dragging && maxSpeed < STALL_SPEED_THRESHOLD) {
          runStallLowMs += dt;
        } else {
          runStallLowMs = 0;
        }
        // The "dead tail": the swing is spent and the run is just waiting to
        // auto-end. We key this off the local stall timer (not store.runStalled)
        // so a Golden Token re-launch — which resets runStallLowMs to 0 above —
        // immediately pulls us back out of it.
        // A player who has been pulsing and still holds a charge gets a moment to
        // rescue a dying swing before the run is called.
        const canRescue = pulsedThisRun && !snapped && !blackHoleCaptured && pulse.charges >= 1;
        const inDeadTail = runStallLowMs >= (canRescue ? PULSE.rescueMs : STALL_TIME_MS);
        if (inDeadTail && !store.runStalled) {
          useGameStore.getState().markRunStalled();
          playGameSound("run-stall", { volume: 0.6 });
        }

        // Only score maneuvers while the swing is still live. Past the stall
        // point the rope is just soft-constraint jitter settling out, and that
        // jitter flips the bob's spin sign back and forth fast enough — with the
        // odd residual speed spike — to register phantom "double swing" events.
        // Stop detecting once the run is spent. Snapped bobs aren't orbiting
        // the pivot any more, so maneuver detection is meaningless then too.
        if (!inDeadTail && !snapped) {
          const events = maneuvers.push(now, last, pendulumHandle.pivot.position);
          for (const ev of events) {
            const st = useGameStore.getState();
            const manBonus = scaleFlatBonus(ev.def.bonus, st);
            st.addMomentum(manBonus);
            st.track("maneuvers");
            playGameSound("maneuver", { variant: ev.def.id });
            emitManeuver(
              effects,
              last.position,
              effectText.maneuverBonus(
                locName(lang, "maneuver", ev.def.id, ev.def.name),
                fmt(manBonus)
              ),
              now
            );
          }
        }

        // Natural air resistance: a smooth, speed-aware decay applied every
        // frame instead of a binary stall switch. Above SETTLE_REF_SPEED no
        // extra drag is applied (the swing breathes freely on its built-in
        // frictionAir); below it the decay rate eases up quadratically toward
        // SETTLE_PEAK_RATE, so the soft rope settles cleanly without ever
        // feeling a sudden grab — and without springing back hard enough to
        // register phantom Double Swings on the way down.
        // Skip all rest-settling while snapped: it pulls bodies toward the rope
        // rest pose, which would teleport the free-flying bobs back to the line.
        if (!snapped && !dragging && dt > 0 && maxSpeed < SETTLE_REF_SPEED) {
          const t = (SETTLE_REF_SPEED - maxSpeed) / SETTLE_REF_SPEED;
          const rate = SETTLE_PEAK_RATE * t * t;
          if (rate > 1e-4) {
            dampPendulumMotion(pendulumHandle, dt, rate);
          }
        }
        // Then, once the rig is essentially still, also lerp rope+bob toward
        // their hanging rest pose. This is the only thing that actually kills
        // the gravity-vs-spring "bounce" loop: damping bleeds KE, but the
        // constraint solver keeps re-injecting it from the bob's weight. The
        // pull strength fades with speed so it's invisible above the rest
        // threshold and feels like the rig naturally settling, not snapping.
        if (!snapped && !dragging && dt > 0 && maxSpeed < SETTLE_REST_THRESHOLD) {
          const t = (SETTLE_REST_THRESHOLD - maxSpeed) / SETTLE_REST_THRESHOLD;
          const alpha = 1 - Math.exp(-SETTLE_REST_RATE * t * t * (dt / 1000));
          if (alpha > 1e-4) {
            // Skip ejected belt bobs so they aren't pulled back toward the platform
            // while still in their ejector arc.
            const originalBobs = pendulumHandle.bobs;
            pendulumHandle.bobs = originalBobs.filter((b: any) => !(b as any)._beltEjected);
            settlePendulumTowardRest(pendulumHandle, alpha);
            pendulumHandle.bobs = originalBobs;
          }
        }
        if (runIdleMs >= RUN_END_IDLE_MS + (canRescue ? PULSE.rescueMs : 0)) {
          runIdleMs = 0;
          hardEndRun(last.position, now);
        }
      } else if (dragging) {
        // Hand-swinging an idle rig (the grab's startRun hasn't propagated to
        // this frame's store snapshot yet): let the drag spring move the bob
        // freely instead of pinning it back to the hanging rest pose.
        maneuvers.reset();
        runIdleMs = 0;
        runStallLowMs = 0;
      } else {
        maneuvers.reset();
        runIdleMs = 0;
        runStallLowMs = 0;
        if (pendulumHandle.snapped && wallless) {
          // Workshop: the snap threw the bobs clean off the bench, so there's
          // nothing to bring back. By design we do NOT auto-restore here —
          // we hold the snapped pose (empty rope dangling, bobs gone) until the
          // player hits Run Again, which re-strings the rope and relaunches.
          settleEmptyRope(pendulumHandle);
        } else {
          // The run ended on a snapped rig in a walled arena: re-string the rope
          // so the between-runs idle pose is whole again, and restore full
          // durability for the next launch.
          if (pendulumHandle.snapped) {
            restoreRope(pendulumHandle);
            durability = 1;
          }
          // Between runs the engine keeps stepping, and the rope is a chain of
          // soft spring constraints — under gravity those light, whippy links
          // never fully settle, so the bob/rope jitter ("bounce") forever in
          // repose. Runs only ever end after the rig has already gone quiet, so
          // we can simply pin it to its rest pose every idle frame: the residual
          // constraint jitter the runner introduces between frames is overwritten
          // before it's ever rendered.
          //
          // For Mechanic Belt ejector bobs, we skip the platform rest pose so they
          // can enjoy their free-flight ejection arc instead of being yanked back.
          resetPendulumToRestExcludingEjected(pendulumHandle);
        }
      }

      tickEffects(effects, dt, now);

      if (store.isRunning) pushTrail(motionTrail, last.position, now, TRAIL_MS);
      else motionTrail.length = 0;
      publishRunFx(
        {
          charges: pulse.charges,
          maxCharges: maxPulseCharges(),
          fever: feverOn ? 1 : fever.meter / feverNeed(fever),
          feverUntil: feverOn ? fever.until : 0,
          feverMs,
          durability: ropeBehavior?.kind === "belt" ? null : durability,
          snapped: store.isRunning && (pendulumHandle.snapped || beltRideEjected),
          comboWindowMs,
        },
        now
      );
      const prefs = useUiPrefs.getState();

      const interpSaved = applyInterpolation(
        interpSnap,
        runnerAlpha(engineHandle.runner),
        INTERP_MAX_JUMP
      );
      try {
        const view = viewRef.current;
        const dpr = canvas.width / Math.max(1, view.displayWidth);
        const { cameraZoom: zoom, cameraPanX, cameraPanY } = useGameStore.getState();

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.scale(dpr, dpr);
        drawScreenBackdrop(ctx, view.displayWidth, view.displayHeight, site, {
          panX: cameraPanX,
          panY: cameraPanY,
          scale: view.coverScale * zoom,
          now,
        });

        ctx.save();
        if (prefs.screenShake) {
          applyShake(
            { ctx, width: view.displayWidth, height: view.displayHeight, now },
            effects
          );
        }
        applyWorldCamera(ctx, view, ANCHOR, zoom, cameraPanX, cameraPanY);

        const rc: RenderContext = { ctx, width: VIRTUAL_WIDTH, height: VIRTUAL_HEIGHT, now };
        drawSiteAnchor(rc, ANCHOR);
        if (blackHole) {
          drawBlackHole(rc, blackHole.x, blackHole.y, BLACK_HOLE_CORE_R, BLACK_HOLE_REACH, now);
        }
        if (gustMechanic) {
          drawWindStreaks(
            rc,
            wallField.bounds,
            (store.isRunning && gustNow) || { dir: { x: 1, y: 0 }, strength: 0, phase: "calm", nextInMs: 0 }
          );
        }
        if (conveyorMechanic) {
          drawConveyorChevrons(
            rc,
            field.bounds,
            conveyorOffset,
            store.isRunning ? conveyorAt(conveyorMechanic, now - gustEpoch).dir : 1
          );
        }
        if (pulseMechanic && store.isRunning) {
          const pulse = magnetPulseAt(pulseMechanic, now - gustEpoch);
          if (pulse.strength > 0) {
            drawMagnetPulse(rc, pendulumHandle.bobs[pendulumHandle.bobs.length - 1].position, pulseMechanic.radius, pulse.strength);
          }
        }
        drawWalls(rc, wallField);
        if (springMechanic) drawSpringWalls(rc, wallField, springHitAt);
        drawObstacles(rc, wallField);
        if (bumperField && bumperMechanic) {
          const reach = rigReach(pendulumHandle);
          drawBumpers(
            rc,
            ANCHOR,
            bumperOrbitRadius(bumperMechanic, reach),
            bumperPositions(bumperMechanic, ANCHOR, reach, now),
            bumperMechanic.radius,
            bumperField.flashUntil
          );
        }
        drawHitZones(rc, field);
        if (beltTunnel && ropeBehavior?.kind === "belt" && !pendulumHandle.snapped) {
          drawBeltTunnel(rc, beltTunnel, beltPathT, now);
        }
        const strung = !pendulumHandle.snapped && ropeBehavior?.kind !== "belt";
        if (store.isRunning && !store.runStalled && strung && prefs.timingGuide) {
          const pivot = pendulumHandle.pivot.position;
          const bobR = getEffectiveBobRadius(pendulumHandle);
          const dist = Math.hypot(last.position.x - pivot.x, last.position.y - pivot.y);
          const half = PULSE.perfectHalfAngle * perks$.perfectWindowMult;
          drawPerfectWindow(
            rc,
            pivot,
            Math.max(rigReach(pendulumHandle), dist) + bobR + 26,
            half,
            pulse.charges >= 1,
            Math.abs(angleFromBottom(pivot, last.position)) <= half &&
              Math.hypot(last.velocity.x, last.velocity.y) >= PULSE.perfectMinSpeed
          );
        }
        if (behavior?.kind !== "comet") {
          const heat = comboTier(store.combo.count);
          drawMotionTrail(
            rc,
            motionTrail,
            getEffectiveBobRadius(pendulumHandle),
            TRAIL_MS,
            feverOn ? "#fb923c" : heat?.color ?? "#94a3b8",
            feverOn ? 1 : heat ? 0.8 : 0.45
          );
        }
        drawTokens(rc, tokenField);
        const echoRender: EchoBobRender[] = [
          ...echoBobs.map((e) => ({
            x: e.body.position.x,
            y: e.body.position.y,
            radius: getEffectiveBobRadius(pendulumHandle),
          })),
          // Breakable's shed pieces ride along as extra echo-styled circles.
          ...shards.map((b) => ({
            x: b.position.x,
            y: b.position.y,
            radius: b.circleRadius ?? getEffectiveBobRadius(pendulumHandle),
          })),
        ];
        const { skin: activeSkin, shape: activeShape } = resolveEquippedCosmetics(
          store.equipped
        );
        drawEchoBobs(rc, pendulumHandle.pivot.position, echoRender, activeSkin, activeShape.shape);
        if (behavior?.kind === "comet" && store.isRunning) {
          drawCometTrail(
            rc,
            cometTrail,
            getEffectiveBobRadius(pendulumHandle) * (behavior.trailRadiusFraction ?? 2.5),
            behavior.trailMs ?? 600
          );
        }
        drawPendulum(
          rc,
          pendulumHandle,
          pendulum,
          attachment,
          activeSkin,
          pendulumHandle.physics.stretchRatio,
          activeShape.shape,
          durability,
          bobDensity
        );
        drawEffects(rc, effects);
        ctx.restore();
        if (feverOn && prefs.feverFrame) {
          drawFeverFrame(ctx, view.displayWidth, view.displayHeight, now, (fever.until - now) / feverMs);
        }
        if (gustMechanic) {
          const running = store.isRunning && gustNow != null;
          drawWindIndicator(
            ctx,
            view.displayWidth,
            running ? gustNow! : { dir: { x: 1, y: 0 }, strength: 0, phase: "calm", nextInMs: 0 },
            { gust: effectText.windGust, next: effectText.windNext, idle: effectText.windMap },
            !running
          );
        }
        if (tideMechanic) {
          const running = store.isRunning;
          const tide = tideAt(tideMechanic, running ? now - gustEpoch : 0);
          drawMapGauge(
            ctx,
            view.displayWidth,
            running ? effectText.tideGauge(Math.round(tide.mult * 100), tide.falling) : effectText.tideMap,
            tide.mult / tideMechanic.maxGravity,
            "rgba(196, 181, 253, 0.95)",
            "☾"
          );
        }
        if (conveyorMechanic) {
          const running = store.isRunning;
          const belt = conveyorAt(conveyorMechanic, running ? now - gustEpoch : 0);
          drawMapGauge(
            ctx,
            view.displayWidth,
            running ? effectText.conveyorGauge(belt.dir, Math.ceil(belt.nextFlipMs / 1000)) : effectText.conveyorMap,
            running ? belt.nextFlipMs / conveyorMechanic.flipMs : 1,
            "rgba(251, 191, 36, 0.95)",
            belt.dir > 0 ? "»" : "«"
          );
        }
        if (pulseMechanic) {
          const running = store.isRunning;
          const pulse = magnetPulseAt(pulseMechanic, running ? now - gustEpoch : 0);
          drawMapGauge(
            ctx,
            view.displayWidth,
            !running
              ? effectText.pulseMap
              : pulse.active
                ? effectText.pulseNow
                : effectText.pulseNext(Math.ceil(pulse.nextInMs / 1000)),
            pulse.active ? pulse.strength : 1 - pulse.nextInMs / pulseMechanic.calmMs,
            "rgba(244, 114, 182, 0.95)",
            "🧲"
          );
        }
        if (springMechanic) {
          drawMapHint(
            ctx,
            view.displayWidth,
            effectText.springMap,
            Math.max(0, Math.min(1, 1 - (now - lastSpringLabelAt) / 400))
          );
        }
        if (bumperMechanic) {
          drawMapHint(
            ctx,
            view.displayWidth,
            effectText.bumperMap,
            Math.max(0, Math.min(1, 1 - (now - lastBumperHitAt) / 400))
          );
        }
        ctx.restore();
      } catch (err) {
        console.error("[GameCanvas] render frame failed:", err);
      } finally {
        restoreBodies(interpSaved);
      }

      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      Matter.Events.off(engineHandle.engine, "collisionStart", handleCollision);
      Matter.Events.off(engineHandle.engine, "afterUpdate", clampSwingSpeed);
      Matter.Events.off(engineHandle.engine, "afterUpdate", ropeStretchGuard);
      Matter.Events.off(engineHandle.engine, "afterUpdate", ringTunnelGuard);
      Matter.Events.off(engineHandle.engine, "afterUpdate", boundaryTunnelGuard);
      Matter.Events.off(engineHandle.engine, "beforeUpdate", snapForInterp);
      destroyHitZones(engineHandle.world, field);
      destroyTokenField(engineHandle.world, tokenField);
      destroyWallField(engineHandle.world, wallField);
      clearShards();
      for (const e of echoBobs) Matter.World.remove(engineHandle.world, e.body);
      echoBobs.length = 0;
      destroyPendulum(engineHandle.world, pendulumHandle);
      destroyEngine(engineHandle);
      pendulumHandleRef.current = null;
      dragConstraint = null;
      dragGrab = null;
      dragRef.current = null;
      suppressLaunchImpulseRef.current = false;
    };
    // Rebuild whenever equipped items, worldVersion, or localized canvas labels change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendulum.id, attachment.id, site.id, worldVersion, lang]);

  return (
    <div ref={containerRef} className="absolute inset-0 overflow-hidden">
      <canvas
        ref={canvasRef}
        className="block h-full w-full select-none"
        style={{ touchAction: "none" }}
      />
    </div>
  );
}

// Start Run / Run Again use the same capped relaunch as a Golden Token spend,
// after settling the rope so leftover motion from the prior run cannot whip it.
function launchPendulum(
  handle: PendulumHandle,
  attachment: import("../types").AttachmentDef,
  pendulum: import("../types").PendulumDef,
  effects$: { twistPowerMult: number }
) {
  resetPendulumToRest(handle);
  relaunchPendulum(handle, attachment, effects$);
  void pendulum;
}

// Golden Token spend: re-launch the pendulum WITHOUT throwing away its
// current swing. The token never resets velocity — it STACKS it. We:
//   1. Pick the direction that matches the bob's current motion so we
//      never fight the player's existing impulse.
//   2. Multiply each bob's existing velocity by VELOCITY_STACK_MULT so
//      consecutive spends genuinely compound (chain N tokens → velocity
//      multiplied by MULT^N, capped per-bob so physics stays sane).
//   3. Add a tangential kick on top of that so even a fully stalled
//      pendulum gets a usable fresh swing from a single spend.
function relaunchPendulum(
  handle: PendulumHandle,
  attachment: import("../types").AttachmentDef,
  effects$: { twistPowerMult: number }
) {
  const last = handle.bobs[handle.bobs.length - 1];
  const rx = last.position.x - handle.pivot.position.x;
  const ry = last.position.y - handle.pivot.position.y;
  // Tangent for positive (CCW) rotation around the pivot.
  const posTangentX = -ry;
  const posTangentY = rx;
  const dot = last.velocity.x * posTangentX + last.velocity.y * posTangentY;
  // Threshold avoids flipping direction when the bob is essentially still —
  // we just pick CCW arbitrarily so dead pendulums still get a kick.
  const dir = dot >= 0 ? 1 : -1;

  const twistBonus = attachment.bonuses.twistPowerBonus ?? 0;
  const velBonus = attachment.bonuses.velocityBonus ?? 0;
  // Modestly stronger than a regular launch — enough to reach circles without
  // the old token slingshot feel.
  const baseSpeed = 17 * WORLD_SCALE;
  const kick =
    baseSpeed *
    (1 + twistBonus) *
    (1 + velBonus) *
    effects$.twistPowerMult *
    (0.95 + Math.random() * 0.1);
  // Preserve and nudge existing velocity per spend; lower mult keeps chains
  // from snowballing while still compounding on back-to-back spends.
  const VELOCITY_STACK_MULT = 1.28;
  const MAX_SPEED_PER_AXIS = 72 * WORLD_SCALE;

  for (let i = 0; i < handle.bobs.length; i++) {
    const bob = handle.bobs[i];
    const bx = bob.position.x - handle.pivot.position.x;
    const by = bob.position.y - handle.pivot.position.y;
    const len = Math.hypot(bx, by) || 1;
    const tx = -by / len;
    const ty = bx / len;
    const segmentBoost = 1 - i * 0.05;
    const stackedX = bob.velocity.x * VELOCITY_STACK_MULT;
    const stackedY = bob.velocity.y * VELOCITY_STACK_MULT;
    const nextX = stackedX + tx * dir * kick * segmentBoost;
    const nextY = stackedY + ty * dir * kick * segmentBoost;
    Matter.Body.setVelocity(bob, {
      x: Math.max(-MAX_SPEED_PER_AXIS, Math.min(MAX_SPEED_PER_AXIS, nextX)),
      y: Math.max(-MAX_SPEED_PER_AXIS, Math.min(MAX_SPEED_PER_AXIS, nextY)),
    });
    if (i === handle.bobs.length - 1) {
      propagateRopeWhip(handle, { x: nextX, y: nextY }, 0.05);
    }
  }
}

// Velocity Surge token: amplifies every bob's current velocity in-place. We
// keep the direction the bob is already moving in (so we don't fight against
// the swing) and add a modest multiplicative kick plus a small floor for stalled bobs.
function applyVelocityKick(
  handle: PendulumHandle,
  opts: { mult?: number; floor?: number } = {}
) {
  const KICK_MULT = opts.mult ?? 1.28;
  const FLOOR = opts.floor ?? 4.5;
  for (const bob of handle.bobs) {
    const vx = bob.velocity.x;
    const vy = bob.velocity.y;
    const speed = Math.hypot(vx, vy);
    if (speed < 0.001) {
      const dir = Math.random() < 0.5 ? -1 : 1;
      Matter.Body.setVelocity(bob, { x: FLOOR * dir, y: 0 });
      continue;
    }
    const scale = KICK_MULT + (FLOOR / Math.max(speed, 1)) * 0.35;
    Matter.Body.setVelocity(bob, { x: vx * scale, y: vy * scale });
    propagateRopeWhip(handle, { x: vx * scale, y: vy * scale }, 0.04);
  }
}
