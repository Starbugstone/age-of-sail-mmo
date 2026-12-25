/**
 * Other captains' ships, drawn where their server-approved plans put them. Same path as the NPC
 * traffic (traffic.ts): the lab's hull models, cosmetic buoyancy and wakes computed locally. Only
 * the horizontal pose comes from the plan; nothing here feeds back into any simulation.
 */
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { Scene } from '@babylonjs/core/scene';
import {
  angleDelta,
  type BuoyancySolver,
  type FrameContext,
  type OceanSystem,
  type QualityPreset,
  type SailPlan,
  type ShipPose,
  type ShipRowing,
  type ShipVisual,
  type Vec2,
  type WaveSampler,
  type WindState,
  type WorldQuery,
} from '@aos/contracts';
import { createBuoyancy } from '@aos/ocean';
import { HULLS, advanceSweeps, apparentWind, windHeel } from '@aos/sailing-model';
import { visibleWear } from '@aos/ships';
import { loadLabShip } from '../modelAssets';
import { readBadge } from '../atlas/calling/callingRules';
import { company } from '../atlas/fleet';
import { turnout } from '../atlas/livery';
import { turnOut } from '../atlas/story/turnOut';
import { createPirateFlag } from '../pirateFlag';
import type { ActorKind } from '@aos/net-sync';
import { createLoadQueue } from './loadQueue';
import {
  DEFAULT_NAMEPLATE_RULES,
  AWAY_MARK,
  GUEST_TAG,
  layoutNameplates,
  nameplateSpoken,
  nameplateText,
  type NameplateCandidate,
  type NameplateFilter,
} from './nameplates';
import {
  fishingActorBase,
  planViews,
  quantizedOpacity,
  outOfView,
  takesTurn,
  VISIBLE_RANGE_M,
  type WantedShip,
} from './rosterView';
import './multiplayer.css';

/** One remote ship's drawable state this frame, from the roster at the estimated server time. */
export interface RemoteSample {
  readonly wear?: 'scarred' | 'battered';
  readonly patrol?: 'pirate' | 'escort' | 'ally';
  readonly gunPairs?: number;
  /** What her captain hung on her (atlas/story/dress.ts). */
  readonly dress?: string | undefined;
  /** Her captain's calling and level (atlas/calling/callingRules.ts). */
  readonly calling?: string | undefined;
  readonly damageFraction?: number;
  readonly duel?: { sails: SailPlan; rowing: boolean };
  readonly offlineVoyage?: boolean;
  readonly actorId: number;
  readonly kind: ActorKind | 'npc';
  /** A disconnected captain whose ship keeps sailing its plan (offline voyages). */
  readonly away: boolean;
  readonly name: string;
  readonly hullId: string;
  readonly x: number;
  readonly z: number;
  /** Radians clockwise from north. */
  readonly h: number;
  /** Water speed, m/s. */
  readonly v: number;
  readonly moving: boolean;
  /** 1 while listed, falling to 0 as the ship leaves the roster. */
  readonly opacity: number;
}

export interface RemoteShipInspection {
  dress?: string | undefined;
  readonly actorId: number;
  readonly kind: ActorKind | 'npc';
  readonly name: string;
  readonly hullId: string;
  readonly x: number;
  readonly z: number;
  readonly headingDeg: number;
  readonly speedMs: number;
  readonly opacity: number;
  readonly visible: boolean;
  /** The nameplate as read aloud ("Guest 4821 (guest)"), or null when none is drawn. */
  readonly label: string | null;
  /** The drawn nameplate's parts, or null when none is drawn. */
  /** A disconnected captain whose ship keeps sailing its plan (offline voyages). */
  readonly away: boolean;
  readonly nameplate: {
    readonly text: string;
    readonly tag: string | null;
    /** The "away" marker is drawn. */
    readonly away: boolean;
    readonly opacity: number;
  } | null;
}

export interface RemoteFleetOptions {
  readonly labelInset?: (width: number) => number;
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly ocean: Pick<OceanSystem, 'addWakeSource'>;
  readonly sampler: WaveSampler;
  readonly world: WorldQuery;
  readonly quality: QualityPreset;
  readonly assetBaseUrl: string;
}

interface RemoteShip {
  /** What a calling has made of her captain. */
  title?: string | undefined;
  dress?: string | undefined;
  readonly actorId: number;
  rowing?: ShipRowing;
  readonly hullId: string;
  visual: ShipVisual | null;
  colours?: ReturnType<typeof createPirateFlag>;
  buoyancy: BuoyancySolver | null;
  unregisterWake: () => void;
  readonly label: HTMLDivElement;
  readonly labelName: HTMLSpanElement;
  readonly labelTag: HTMLSpanElement;
  readonly labelAway: HTMLSpanElement;
  /** Text and kind the label was last measured with, and its size in CSS pixels. */
  labelKey: string;
  labelSize: { width: number; height: number };
  labelOpacity: number;
  readonly labelPosition: Vector3;
  /** Where the label anchor projects this frame, or null when behind the camera or off screen. */
  screen: { x: number; y: number } | null;
  range: number;
  pos: Vec2;
  headingRad: number;
  speedMs: number;
  yawRateRadS: number;
  pose: ShipPose | undefined;
  /** Time passed since this ship was last moved. */
  owedSec: number;
  opacity: number;
  appliedOpacity: number;
  visible: boolean;
  name: string;
  kind: ActorKind | 'npc';
  patrol?: RemoteSample['patrol'];
  readonly baseTag: string;
  away: boolean;
  disposed: boolean;
  /** After a failed load: the pause before the next try, and its timer. */
  pauseMs: number;
  retry?: ReturnType<typeof setTimeout>;
}

/** A remote ship under way below this water speed is drawn with furled sails. */
const SAILING_SPEED_MS = 0.3;
const FIRST_PAUSE_MS = 2000;
const LONGEST_PAUSE_MS = 30_000;

export class RemoteFleet {
  private readonly ships = new Map<number, RemoteShip>();
  private readonly viewport = new Viewport(0, 0, 1, 1);
  private readonly screen = new Vector3();
  private quality: QualityPreset;
  /** Ten hulls built at once would hold up several frames. */
  private readonly build = createLoadQueue(2, 8000);
  private frame = 0;

  constructor(private readonly opts: RemoteFleetOptions) {
    this.quality = opts.quality;
    this.resize();
  }

  resize(): void {
    this.viewport.width = this.opts.canvas.clientWidth;
    this.viewport.height = this.opts.canvas.clientHeight;
  }

  /** Load models for new actors and drop the ones that left; called when the roster changes. */
  reconcile(wanted: readonly WantedShip[]): void {
    const drawn = new Map<number, string>();
    for (const [id, ship] of this.ships) drawn.set(id, ship.hullId);
    const plan = planViews(drawn, wanted);
    for (const id of plan.dispose) this.remove(id);
    for (const ship of plan.create) this.add(ship);
  }

  /** Current rendered hull, used only to place smoke at a captain's gun ports. */
  visual(id: number) {
    return this.ships.get(id)?.visual ?? undefined;
  }

  /**
   * Place, float and label every ship for this frame. `nameplates` is the player's "Names over
   * ships" preference, or 'off' while the HUD is hidden. `selfActorId` never gets a label.
   */
  update(
    ctx: FrameContext,
    samples: readonly RemoteSample[],
    wind: WindState,
    lightsOn: boolean,
    nameplates: NameplateFilter,
    selfActorId: number | null = null,
  ) {
    // A canvas without layout when the fleet was made (hidden behind a loading screen) measures
    // 0×0, which would put every ship off screen until the next window resize.
    if (this.viewport.width < 2 || this.viewport.height < 2) this.resize();
    this.frame++;
    for (const ship of this.ships.values()) ship.screen = null;
    for (const sample of samples) {
      const ship = this.ships.get(sample.actorId);
      if (!ship) continue;
      if (ship.visual && ship.dress !== sample.dress) {
        const { dress } = sample;
        ship.dress = dress;
        void turnOut(ship.visual, dress, () => !ship.disposed && ship.dress === dress);
      }
      ship.owedSec += ctx.dtSec;
      if (ship.pose && ship.visible && this.resting(ship, sample, ctx)) {
        if (nameplates !== 'off') ship.screen = this.project(ship.labelPosition);
        continue;
      }
      const dtSec = ship.owedSec;
      ship.owedSec = 0;
      if (dtSec > 0) ship.yawRateRadS = angleDelta(ship.headingRad, sample.h) / dtSec;
      ship.pos = { x: sample.x, z: sample.z };
      ship.headingRad = sample.h;
      ship.speedMs = sample.moving ? sample.v : 0;
      ship.opacity = sample.opacity;
      ship.name = sample.name;
      ship.kind = sample.kind;
      ship.patrol = sample.patrol;
      ship.away = sample.away;
      ship.title = readBadge(sample.calling)?.title;
      ship.pose = undefined;
      const visual = ship.visual;
      const range = Math.hypot(sample.x - ctx.focus.x, sample.z - ctx.focus.z);
      ship.range = range;
      ship.visible = !!visual && sample.opacity > 0 && range < VISIBLE_RANGE_M;
      if (!visual || !ship.buoyancy) continue;
      visual.root.setEnabled(ship.visible);
      if (!ship.visible) continue;
      if (visual.setGunPairs(sample.gunPairs ?? 0)) ship.appliedOpacity = -1;
      const sails: SailPlan = sample.duel?.sails ?? (ship.speedMs > SAILING_SPEED_MS ? 'full' : 'furled');
      const sailFill = sails === 'full' ? 1 : sails === 'reefed' ? 0.6 : 0;
      ship.rowing = sample.duel ? advanceSweeps(ship.rowing, sample.duel.rowing, dtSec) : undefined;
      const apparent = apparentWind(wind, ship.headingRad, ship.speedMs);
      ship.pose = ship.buoyancy.step(dtSec, ctx.timeSec, {
        pos: ship.pos,
        headingRad: ship.headingRad,
        speedMs: ship.speedMs,
        yawRateRadS: ship.yawRateRadS,
        windHeelRad: windHeel(apparent, sailFill),
        loadFraction: 0,
        grounded: false,
      });
      visual.applyPose(ship.pose);
      ship.colours?.update(apparent.relRad, 0, ctx.timeSec, !!ctx.reducedMotion);
      visual.updateRig(ctx, {
        duelParticipant: !!sample.duel,
        rowing: ship.rowing,
        damageFraction: sample.damageFraction,
        priorDamageFraction: visibleWear(sample.wear),
        reducedMotion: ctx.reducedMotion,
        apparentWindRelRad: apparent.relRad,
        apparentWindSpeedMs: apparent.speedMs,
        sails,
        sailFill,
        speedMs: ship.speedMs,
        lightsOn,
      });
      this.applyOpacity(ship, visual);
      const top = (visual.spec.anchors.flagTop?.y ?? 20) + (ship.colours?.heightM ?? 0);
      ship.labelPosition.set(ship.pos.x, ship.pose.heaveM + top + 4, ship.pos.z);
      if (nameplates !== 'off') ship.screen = this.project(ship.labelPosition);
    }
    this.placeLabels(nameplates, ctx.reducedMotion ?? false, selfActorId);
  }

  /** Leaves a ship as it stands this frame, unless something about it changed at once. */
  private resting(ship: RemoteShip, sample: RemoteSample, ctx: FrameContext) {
    if (ctx.dtSec === 0 || ship.owedSec > 0.1 || sample.duel || sample.opacity !== ship.opacity) return false;
    // The world's origin moved.
    if (Math.abs(sample.x - ship.pos.x) + Math.abs(sample.z - ship.pos.z) > 20) return false;
    if (outOfView(this.opts.scene.frustumPlanes, ship.pos)) return true;
    const range = Math.hypot(sample.x - ctx.focus.x, sample.z - ctx.focus.z);
    return !takesTurn(ship.actorId, this.frame, range, ctx.camera.fov);
  }

  setQuality(q: QualityPreset): void {
    this.quality = q;
    for (const ship of this.ships.values()) {
      ship.buoyancy?.setQuality?.(q);
      ship.visual?.setQuality(q);
    }
  }

  pick(x: number, y: number, touch: boolean) {
    const canvas = this.opts.canvas.getBoundingClientRect();
    let best = touch ? 36 : 24,
      id: number | undefined;
    for (const ship of this.ships.values()) {
      if (!ship.visible || !ship.pose || ship.actorId <= -fishingActorBase) continue;
      if (!ship.label.hidden) {
        const rect = ship.label.getBoundingClientRect();
        if (
          x + canvas.left >= rect.left &&
          x + canvas.left <= rect.right &&
          y + canvas.top >= rect.top &&
          y + canvas.top <= rect.bottom
        )
          return ship.actorId;
      }
      const p = this.project(new Vector3(ship.pos.x, ship.pose.heaveM + 4, ship.pos.z));
      if (!p) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < best) {
        best = d;
        id = ship.actorId;
      }
    }
    return id;
  }

  inspect(): RemoteShipInspection[] {
    return [...this.ships.values()].map((s) => ({
      actorId: s.actorId,
      kind: s.kind,
      name: s.name,
      hullId: s.hullId,
      x: s.pos.x,
      z: s.pos.z,
      headingDeg: (s.headingRad * 180) / Math.PI,
      speedMs: s.speedMs,
      opacity: s.opacity,
      visible: s.visible,
      away: s.away,
      label: s.label.hidden
        ? null
        : s.kind === 'npc'
          ? `${s.labelName.textContent} (${s.labelTag.textContent?.toLowerCase()})`
          : nameplateSpoken(s.kind, s.name, s.away),
      nameplate: s.label.hidden
        ? null
        : {
            text: s.labelName.textContent ?? '',
            tag: s.labelTag.hidden ? null : s.labelTag.textContent,
            away: !s.labelAway.hidden,
            opacity: s.labelOpacity,
          },
    }));
  }

  dispose(): void {
    for (const id of [...this.ships.keys()]) this.remove(id);
  }

  private add({ actorId, hullId }: WantedShip): void {
    const fishing = actorId <= -fishingActorBase;
    const npc = actorId < 0 ? company(-actorId, fishing ? false : undefined) : undefined;
    const pirate = npc?.faction === 'Pirates';
    const label = document.createElement('div');
    label.className = 'mp-captain-label';
    if (npc) label.dataset.faction = npc.faction;
    label.dataset.testid = actorId < 0 ? `npc-ship-${-actorId}` : `mp-captain-${actorId}`;
    label.setAttribute('aria-hidden', 'true');
    label.hidden = true;
    const labelName = document.createElement('span');
    labelName.className = 'mp-name';
    const labelTag = document.createElement('span');
    labelTag.className = 'mp-guest-tag';
    labelTag.textContent = fishing ? 'FISHING' : npc ? (pirate ? 'PIRATE' : 'MERCHANT') : GUEST_TAG;
    labelTag.hidden = true;
    const labelAway = document.createElement('span');
    labelAway.className = 'mp-away';
    labelAway.textContent = AWAY_MARK;
    labelAway.hidden = true;
    label.append(labelName, labelTag, labelAway);
    this.opts.canvas.after(label);
    const ship: RemoteShip = {
      actorId,
      hullId,
      visual: null,
      buoyancy: null,
      unregisterWake: () => {},
      label,
      labelName,
      labelTag,
      baseTag: labelTag.textContent,
      labelAway,
      labelKey: '',
      labelSize: { width: 0, height: 0 },
      labelOpacity: -1,
      labelPosition: new Vector3(),
      screen: null,
      range: Infinity,
      pos: { x: 0, z: 0 },
      headingRad: 0,
      speedMs: 0,
      yawRateRadS: 0,
      pose: undefined,
      owedSec: 0,
      opacity: 0,
      appliedOpacity: 1,
      visible: false,
      name: '',
      kind: 'captain',
      away: false,
      disposed: false,
      pauseMs: 0,
    };
    this.ships.set(actorId, ship);
    this.load(ship, npc);
  }

  /** Puts her model in the queue. After a failure she waits outside it, so the others go on. */
  private load(ship: RemoteShip, npc: ReturnType<typeof company> | undefined): void {
    const { actorId, hullId } = ship;
    const hull = HULLS[hullId];
    if (!hull) return;
    const build = () =>
      loadLabShip(this.opts.scene, {
        id: hullId,
        instanceId: `captain-${actorId}`,
        quality: this.quality,
        traffic: true,
        sweepWater: this.opts.sampler,
        ...(npc && turnout(actorId, hullId)),
        assetBaseUrl: this.opts.assetBaseUrl,
      });
    this.build(async () => {
      if (ship.disposed) return;
      let visual: ShipVisual | undefined;
      try {
        visual = await build();
        // The captain left, or changed hull, while the model loaded.
        if (ship.disposed) {
          visual.dispose();
          return;
        }
        visual.root.setEnabled(false);
        if (npc?.faction === 'Pirates') ship.colours = createPirateFlag(visual);
        ship.buoyancy = createBuoyancy(visual.spec, this.opts.sampler, hull, this.opts.world);
        ship.unregisterWake = this.opts.ocean.addWakeSource({
          get pose() {
            return ship.visible ? ship.pose : undefined;
          },
          afloat: () => ship.visible,
          position: () => ship.pos,
          headingRad: () => ship.headingRad,
          speedMs: () => (ship.visible ? ship.speedMs : 0),
          lengthM: visual.spec.lengthM,
          beamM: visual.spec.beamM,
        });
        ship.visual = visual;
      } catch (err) {
        visual?.dispose();
        if (!ship.pauseMs) console.error(`[multiplayer] could not load ${hullId} for captain ${actorId}`, err);
        if (ship.disposed) return;
        // The network may be gone for a moment, and she stays listed for as long as she is near.
        ship.pauseMs = Math.min(ship.pauseMs * 2 || FIRST_PAUSE_MS, LONGEST_PAUSE_MS);
        ship.retry = setTimeout(() => this.load(ship, npc), ship.pauseMs);
      }
    });
  }

  private remove(actorId: number): void {
    const ship = this.ships.get(actorId);
    if (!ship) return;
    ship.disposed = true;
    clearTimeout(ship.retry);
    ship.unregisterWake();
    ship.colours?.dispose();
    ship.visual?.dispose();
    ship.label.remove();
    this.ships.delete(actorId);
  }

  private applyOpacity(ship: RemoteShip, visual: ShipVisual): void {
    const opacity = quantizedOpacity(ship.opacity);
    if (opacity === ship.appliedOpacity) return;
    ship.appliedOpacity = opacity;
    for (const mesh of visual.root.getChildMeshes(false)) mesh.visibility = opacity;
  }

  /** CSS-pixel position of a world point, or null when it is behind the camera or off screen. */
  private project(world: Vector3): { x: number; y: number } | null {
    const p = Vector3.ProjectToRef(
      world,
      Matrix.IdentityReadOnly,
      this.opts.scene.getTransformMatrix(),
      this.viewport,
      this.screen,
    );
    const onScreen =
      Number.isFinite(p.z) &&
      p.z >= 0 &&
      p.z <= 1 &&
      p.x >= 0 &&
      p.x <= this.viewport.width &&
      p.y >= 0 &&
      p.y <= this.viewport.height;
    return onScreen ? { x: p.x, y: p.y } : null;
  }

  /** Fills the label with the ship's name and tag; measures it only when they change. */
  private prepareLabel(ship: RemoteShip): void {
    const text = nameplateText(ship.kind === 'npc' ? ship.name.replace(/^NPC · /, '') : ship.name);
    const key = `${ship.kind}:${ship.patrol ?? ''}:${ship.away}:${ship.title ?? ''}:${text}`;
    if (ship.labelKey === key) return;
    ship.labelKey = key;
    ship.labelName.textContent = text;
    ship.label.toggleAttribute('data-attacking', ship.patrol === 'escort' || ship.patrol === 'pirate');
    ship.labelTag.textContent =
      ship.patrol === 'ally' ? 'ALLY' : ship.patrol === 'escort' ? 'ESCORT' : (ship.title ?? ship.baseTag);
    ship.labelTag.hidden = ship.kind === 'captain' && !ship.title;
    ship.labelAway.hidden = !ship.away;
    ship.label.dataset.kind = ship.kind;
    // One layout read per name change, not per frame.
    const wasHidden = ship.label.hidden;
    ship.label.hidden = false;
    const box = ship.label.getBoundingClientRect();
    ship.label.hidden = wasHidden;
    ship.labelSize = { width: box.width, height: box.height };
  }

  /** Chooses the labels (nameplates.ts) and draws them; every other label is hidden. */
  private placeLabels(filter: NameplateFilter, reducedMotion: boolean, selfActorId: number | null): void {
    const candidates: NameplateCandidate[] = [];
    if (filter !== 'off') {
      for (const ship of this.ships.values()) {
        if (!ship.visible || ship.screen === null) continue;
        this.prepareLabel(ship);
        candidates.push({
          actorId: ship.actorId,
          kind: ship.kind,
          name: ship.name,
          rangeM: ship.range,
          screen: ship.screen,
          widthPx: ship.labelSize.width,
          heightPx: ship.labelSize.height,
          shipOpacity: ship.opacity,
          shipVisible: ship.visible,
          away: ship.away,
        });
      }
    }
    const shown = new Map(
      layoutNameplates(candidates, filter, {
        rules: DEFAULT_NAMEPLATE_RULES,
        reducedMotion,
        selfActorId,
        viewportWidth: this.viewport.width,
        reservedTopPx: this.opts.labelInset?.(this.viewport.width) ?? 0,
      }).map((p) => [p.actorId, p]),
    );
    for (const ship of this.ships.values()) {
      const plate = shown.get(ship.actorId);
      if (!plate) {
        ship.label.hidden = true;
        continue;
      }
      ship.label.hidden = false;
      const opacity = quantizedOpacity(plate.opacity);
      if (opacity !== ship.labelOpacity) {
        ship.labelOpacity = opacity;
        ship.label.style.opacity = String(opacity);
      }
      ship.label.style.transform = `translate3d(${plate.x}px, ${plate.y}px, 0) translate(-50%, -100%)`;
    }
  }
}
