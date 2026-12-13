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
  type ShipVisual,
  type Vec2,
  type WaveSampler,
  type WindState,
  type WorldQuery,
} from '@aos/contracts';
import { createBuoyancy } from '@aos/ocean';
import { HULLS, apparentWind, windHeel } from '@aos/sailing-model';
import { loadLabShip } from '../modelAssets';
import { captainLabel, planViews, quantizedOpacity, type WantedShip } from './rosterView';
import './multiplayer.css';

/** One remote ship's drawable state this frame, from the roster at the estimated server time. */
export interface RemoteSample {
  readonly actorId: number;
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
  readonly actorId: number;
  readonly name: string;
  readonly hullId: string;
  readonly x: number;
  readonly z: number;
  readonly headingDeg: number;
  readonly speedMs: number;
  readonly opacity: number;
  readonly visible: boolean;
  readonly label: string | null;
}

export interface RemoteFleetOptions {
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly ocean: Pick<OceanSystem, 'addWakeSource'>;
  readonly sampler: WaveSampler;
  readonly world: WorldQuery;
  readonly quality: QualityPreset;
  readonly assetBaseUrl: string;
}

interface RemoteShip {
  readonly actorId: number;
  readonly hullId: string;
  visual: ShipVisual | null;
  buoyancy: BuoyancySolver | null;
  unregisterWake: () => void;
  readonly label: HTMLDivElement;
  readonly labelPosition: Vector3;
  pos: Vec2;
  headingRad: number;
  speedMs: number;
  yawRateRadS: number;
  pose: ShipPose | undefined;
  opacity: number;
  appliedOpacity: number;
  visible: boolean;
  name: string;
  disposed: boolean;
}

const VISIBLE_RANGE_M = 6000;
/** Labels stop at this range: beyond it the name would cover more sea than the ship. */
const LABEL_RANGE_M = 3000;
/** A remote ship under way below this water speed is drawn with furled sails. */
const SAILING_SPEED_MS = 0.3;

export class RemoteFleet {
  private readonly ships = new Map<number, RemoteShip>();
  private readonly viewport = new Viewport(0, 0, 1, 1);
  private readonly screen = new Vector3();
  private quality: QualityPreset;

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

  /** Place, float and label every ship for this frame. */
  update(ctx: FrameContext, samples: readonly RemoteSample[], wind: WindState, lightsOn: boolean, showLabels: boolean) {
    for (const sample of samples) {
      const ship = this.ships.get(sample.actorId);
      if (!ship) continue;
      if (ctx.dtSec > 0) ship.yawRateRadS = angleDelta(ship.headingRad, sample.h) / ctx.dtSec;
      ship.pos = { x: sample.x, z: sample.z };
      ship.headingRad = sample.h;
      ship.speedMs = sample.moving ? sample.v : 0;
      ship.opacity = sample.opacity;
      ship.name = sample.name;
      ship.pose = undefined;
      const visual = ship.visual;
      const range = Math.hypot(sample.x - ctx.focus.x, sample.z - ctx.focus.z);
      ship.visible = !!visual && sample.opacity > 0 && range < VISIBLE_RANGE_M;
      if (!visual || !ship.buoyancy) continue;
      visual.root.setEnabled(ship.visible);
      if (!ship.visible) {
        ship.label.hidden = true;
        continue;
      }
      const sails: SailPlan = ship.speedMs > SAILING_SPEED_MS ? 'full' : 'furled';
      const sailFill = sails === 'full' ? 1 : 0;
      const apparent = apparentWind(wind, ship.headingRad, ship.speedMs);
      ship.pose = ship.buoyancy.step(ctx.dtSec, ctx.timeSec, {
        pos: ship.pos,
        headingRad: ship.headingRad,
        speedMs: ship.speedMs,
        yawRateRadS: ship.yawRateRadS,
        windHeelRad: windHeel(apparent, sailFill),
        loadFraction: 0,
        grounded: false,
      });
      visual.applyPose(ship.pose);
      visual.updateRig(ctx, {
        reducedMotion: ctx.reducedMotion,
        apparentWindRelRad: apparent.relRad,
        apparentWindSpeedMs: apparent.speedMs,
        sails,
        sailFill,
        speedMs: ship.speedMs,
        lightsOn,
      });
      this.applyOpacity(ship, visual);
      const top = visual.spec.anchors.flagTop?.y ?? 20;
      ship.labelPosition.set(ship.pos.x, ship.pose.heaveM + top + 4, ship.pos.z);
      this.placeLabel(ship, showLabels && range < LABEL_RANGE_M);
    }
  }

  setQuality(q: QualityPreset): void {
    this.quality = q;
    for (const ship of this.ships.values()) {
      ship.buoyancy?.setQuality?.(q);
      ship.visual?.setQuality(q);
    }
  }

  inspect(): RemoteShipInspection[] {
    return [...this.ships.values()].map((s) => ({
      actorId: s.actorId,
      name: s.name,
      hullId: s.hullId,
      x: s.pos.x,
      z: s.pos.z,
      headingDeg: (s.headingRad * 180) / Math.PI,
      speedMs: s.speedMs,
      opacity: s.opacity,
      visible: s.visible,
      label: s.label.hidden ? null : s.label.textContent,
    }));
  }

  dispose(): void {
    for (const id of [...this.ships.keys()]) this.remove(id);
  }

  private add({ actorId, hullId }: WantedShip): void {
    const label = document.createElement('div');
    label.className = 'mp-captain-label';
    label.dataset.testid = `mp-captain-${actorId}`;
    label.setAttribute('aria-hidden', 'true');
    label.hidden = true;
    this.opts.canvas.after(label);
    const ship: RemoteShip = {
      actorId,
      hullId,
      visual: null,
      buoyancy: null,
      unregisterWake: () => {},
      label,
      labelPosition: new Vector3(),
      pos: { x: 0, z: 0 },
      headingRad: 0,
      speedMs: 0,
      yawRateRadS: 0,
      pose: undefined,
      opacity: 0,
      appliedOpacity: 1,
      visible: false,
      name: '',
      disposed: false,
    };
    this.ships.set(actorId, ship);
    const hull = HULLS[hullId];
    if (!hull) return;
    loadLabShip(this.opts.scene, {
      id: hullId,
      instanceId: `captain-${actorId}`,
      quality: this.quality,
      traffic: true,
      assetBaseUrl: this.opts.assetBaseUrl,
    }).then(
      (visual) => {
        // The captain left, or changed hull, while the model loaded.
        if (ship.disposed) {
          visual.dispose();
          return;
        }
        visual.root.setEnabled(false);
        ship.visual = visual;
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
      },
      (err: unknown) => console.error(`[multiplayer] could not load ${hullId} for captain ${actorId}`, err),
    );
  }

  private remove(actorId: number): void {
    const ship = this.ships.get(actorId);
    if (!ship) return;
    ship.disposed = true;
    ship.unregisterWake();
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

  private placeLabel(ship: RemoteShip, show: boolean): void {
    const label = ship.label;
    if (!show) {
      label.hidden = true;
      return;
    }
    const p = Vector3.ProjectToRef(
      ship.labelPosition,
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
    label.hidden = !onScreen;
    if (!onScreen) return;
    const text = captainLabel(ship.name);
    if (label.textContent !== text) label.textContent = text;
    label.style.opacity = String(quantizedOpacity(ship.opacity));
    label.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) translate(-50%, -100%)`;
  }
}
