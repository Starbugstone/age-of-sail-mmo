import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Bone } from '@babylonjs/core/Bones/bone';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import { restSkeleton } from './index';

it('works out the bones again only when a joint has moved', () => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    const skeleton = new Skeleton('rig', 'rig', scene);
    const yard = new TransformNode('yard', scene);
    new Bone('yard', skeleton, null, Matrix.Identity()).linkTransformNode(yard);
    let worked = 0;
    skeleton.onBeforeComputeObservable.add(() => worked++);
    restSkeleton(skeleton);
    const frame = () => {
      scene.incrementRenderId();
      skeleton.prepare();
    };
    frame();
    frame();
    expect(worked).toBe(1);
    yard.rotation.y = 0.3;
    frame();
    frame();
    expect(worked).toBe(2);
    expect(skeleton.bones[0]!.rotation.y).toBeCloseTo(0.3);
    skeleton.prepare(true);
    expect(worked).toBe(3);
  } finally {
    engine.dispose();
  }
});
