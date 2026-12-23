import { Constants } from '@babylonjs/core/Engines/constants';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';

/**
 * The frame as it stands once the land, the towns and the sky are drawn: what still water mirrors.
 * One copy on the GPU, in place of a second drawing of the town.
 */
export function createWorldCopy(scene: Scene) {
  const engine = scene.getEngine() as Engine;
  // The null engine of the unit tests has no context to copy from.
  const gl = engine._gl as WebGL2RenderingContext | undefined;
  let texture: RawTexture | undefined;
  let takenAt = -1;
  return {
    /** Copies the frame once, however often it is asked. Returns null where there is no frame to copy. */
    take(): RawTexture | null {
      if (!gl?.copyTexSubImage2D) return null;
      const width = engine.getRenderWidth(),
        height = engine.getRenderHeight();
      const size = texture?.getSize();
      if (!texture || size?.width !== width || size.height !== height) {
        texture?.dispose();
        texture = new RawTexture(
          null,
          width,
          height,
          gl.getContextAttributes()?.alpha === false ? Constants.TEXTUREFORMAT_RGB : Constants.TEXTUREFORMAT_RGBA,
          scene,
          false,
          false,
          Texture.BILINEAR_SAMPLINGMODE,
        );
        texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
        takenAt = -1;
      }
      const frame = scene.getFrameId();
      if (takenAt === frame) return texture;
      takenAt = frame;
      engine._bindTextureDirectly(gl.TEXTURE_2D, texture.getInternalTexture(), true);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
      engine._bindTextureDirectly(gl.TEXTURE_2D, null);
      return texture;
    },
    dispose() {
      texture?.dispose();
    },
  };
}
