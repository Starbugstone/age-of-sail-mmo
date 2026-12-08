import type { Scene } from '@babylonjs/core/scene';
import type {
  EnvironmentState,
  FrameContext,
  QualityPreset,
  Vec2,
  WaveSampler,
  WildlifeEvent,
  WildlifeSystem,
  WorldQuery,
} from '@aos/contracts';
import type { LabInspection } from './inspect';
import type { LabStartParams } from './testParams';

interface Options {
  sampler: WaveSampler;
  world: WorldQuery;
  quality: QualityPreset;
  ship: () => { pos: Vec2; headingRad: number; speedMs: number };
  environment: () => EnvironmentState;
}

type Counts = Pick<LabInspection['wildlife'], 'animals' | 'samplesUsed' | 'sampleBudget' | 'drawCalls'>;
type Factory = (scene: Scene, options: Options & { fixture: boolean }) => WildlifeSystem & { inspect(): Counts };

export async function createLabWildlife(scene: Scene, params: LabStartParams, options: Options) {
  const mode = params.wildlife ?? 'off';
  const events: readonly WildlifeEvent[] = [];
  let system: ReturnType<Factory> | undefined;
  if (mode !== 'off') {
    // The independently developed renderer can land after the composition hook.
    const view: { createWildlife?: Factory } = (await import('@aos/wildlife-view')) as { createWildlife?: Factory };
    system = view.createWildlife?.(scene, { ...options, fixture: mode === 'fixture' });
  }
  return {
    update(ctx: FrameContext) {
      system?.update(ctx);
    },
    setQuality(q: QualityPreset) {
      system?.setQuality(q);
    },
    inspect(): LabInspection['wildlife'] {
      return { mode, events, animals: 0, samplesUsed: 0, sampleBudget: 0, drawCalls: 0, ...system?.inspect() };
    },
    dispose() {
      system?.dispose();
    },
  };
}
