/**
 * Read-only render-state inspection for the verification recipes (`window.__aosLab.control.inspect()`).
 * Client-only test surface, like the rest of control.ts: it reads what the renderer is doing now
 * (blended weather, rendered ship attitude, active LOD, cloth morph weights, particle meshes, wake
 * history) and changes nothing. The game app must not use it.
 */
import type { SeaAudioInspection } from '@aos/audio';
import { shipLodCoverage, type BowerState, type NetInspection } from '@aos/ships';
import type {
  CrewInspection,
  QualityPreset,
  ShipRowing,
  ShipVisual,
  ShipAnchor,
  WeatherState,
  WildlifeEvent,
} from '@aos/contracts';
import type { TradeLabSnapshot } from '@aos/trade-lab';

import type { RouteSnapshot } from './route';

export interface ShipVisualInspection {
  readonly crew: CrewInspection;
  readonly damageFraction: number;
  readonly smouldering: boolean;
  /** Dominant detail level: 0 closest … 2 farthest; null if none is enabled. */
  readonly lod: number | null;
  /** Fraction of pixels assigned to each detail level, from near to far. */
  readonly lodCoverage: readonly number[];
  /** Whether the ship root is enabled (traffic is hidden beyond its visible range). */
  readonly visible: boolean;
  /** Current morph target weights of the active level, by target name (sail fill, luff, flag...). */
  readonly cloth: Readonly<Record<string, number>>;
}

export interface TrafficInspection extends ShipVisualInspection {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly speedKn: number;
  readonly grounded: boolean;
  /** Terrain elevation under the vessel, metres (negative = depth). */
  readonly elevationM: number;
}

export interface LabInspection {
  readonly waterQuality: QualityPreset;
  /** Sea and sky the renderer is using now. Lags `environment` while a transition blends. */
  readonly weather: WeatherState & { readonly windFromDeg: number; readonly windKn: number };
  /** Rendered (cosmetic) attitude of the player ship from the buoyancy solver. */
  readonly ship: ShipVisualInspection & {
    readonly rowing: ShipRowing;
    readonly net: NetInspection;
    readonly decorativeCannons: boolean;
    readonly anchorVisual: BowerState;
    readonly anchor: ShipAnchor['phase'] | null;
    readonly route: RouteSnapshot | null;
    readonly heaveM: number;
    readonly pitchDeg: number;
    readonly rollDeg: number;
    /** Camera to ship root, metres: the LOD input. */
    readonly cameraDistanceM: number;
  };
  /** Particle meshes currently enabled: rain curtain and bow spray emitters. null if the mesh is not found. */
  readonly effects: { readonly rain: boolean | null; readonly spray: number };
  /** Player wake history: samples younger than the wake lifetime and the oldest one's age. */
  readonly wake: { readonly samples: number; readonly oldestAgeSec: number | null };
  readonly wildlife: {
    readonly mode: 'off' | 'on' | 'fixture';
    readonly events: readonly WildlifeEvent[];
    readonly animals: number;
    readonly samplesUsed: number;
    readonly sampleBudget: number;
    readonly drawCalls: number;
    /** Splashes, blows and contact shadows in the last frame's spray draw; absent with wildlife off. */
    readonly bursts?: number;
    /**
     * Tuna boils drawn now: the churned water's centre, radius and strength (0–1), the fish
     * breaking the surface, the birds over it, those of them in or on the water, and the fishing
     * ground the boil is the cue of. Empty outside a feeding bout at a ground.
     */
    readonly boils: readonly {
      readonly x: number;
      /** The sea's height at the centre, metres. */
      readonly y: number;
      readonly z: number;
      readonly radiusM: number;
      readonly strength: number;
      readonly fish: number;
      readonly birds: number;
      readonly plunging: number;
      readonly groundId: string | null;
    }[];
    /**
     * Fishing grounds whose fish are drawn in the water now (docs/wildlife.md §9.9): which fish,
     * pods or schools, single fish, glints, ripples, how well they show for the light and the sea
     * state (0–1) and the range of the nearest. Empty away from every ground and with wildlife off.
     */
    readonly groundFish: readonly {
      readonly groundId: string;
      readonly speciesId: string;
      readonly form: 'pelagic' | 'school';
      readonly schools: number;
      readonly fish: number;
      readonly glints: number;
      readonly ripples: number;
      readonly visibility: number;
      readonly nearestM: number;
    }[];
  };
  /**
   * What the sound engine is playing now, from conditions refreshed for this call: the tuna boil's
   * voice (heard only while a boil is drawn), its splashes, the gull rate and the gull calls played.
   */
  readonly audio: SeaAudioInspection;
  readonly traffic: readonly TrafficInspection[];
  /** Lab trading and fishing: purse, hold, dock, market and nets as the lab authority holds them. */
  readonly economy: TradeLabSnapshot;
}

const LOD_NAME = /^LOD(\d)_/;

/** Detail level, visibility and cloth weights of a ship loaded by @aos/ships. */
export function inspectShipVisual(ship: ShipVisual): ShipVisualInspection {
  const { root } = ship;
  let lod: number | null = null;
  const lodCoverage = [0, 0, 0];
  const cloth: Record<string, number> = {};
  let smouldering = false;
  for (const mesh of root.getChildMeshes(false)) {
    if (mesh.name === 'smouldering quarterdeck') smouldering = mesh.isEnabled();
    const match = LOD_NAME.exec(mesh.name);
    if (!match || !mesh.isEnabled(false)) continue;
    const level = Number(match[1]);
    const weight = shipLodCoverage(mesh);
    lodCoverage[level] = weight;
    if (lod === null || weight > lodCoverage[lod]!) lod = level;
    const manager = mesh.morphTargetManager;
    if (!manager) continue;
    for (let i = 0; i < manager.numTargets; i++) {
      const target = manager.getTarget(i);
      cloth[target.name] = target.influence;
    }
  }
  return {
    crew: ship.inspectCrew(),
    damageFraction: ship.damageFraction,
    smouldering,
    lod,
    lodCoverage,
    visible: root.isEnabled(false),
    cloth,
  };
}
