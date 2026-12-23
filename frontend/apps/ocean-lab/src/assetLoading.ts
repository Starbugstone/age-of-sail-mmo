import { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { IOfflineProvider } from '@babylonjs/core/Offline/IOfflineProvider';
import type { GLTFLoader } from '@babylonjs/loaders/glTF/2.0/glTFLoader';
import type { IGLTFLoaderExtension } from '@babylonjs/loaders/glTF/2.0/glTFLoaderExtension';
import type { ITexture } from '@babylonjs/loaders/glTF/2.0/glTFLoaderInterfaces';
import { registerGLTFExtension } from '@babylonjs/loaders/glTF/2.0/glTFLoaderExtensionRegistry';
import { unpack } from '@aos/contracts';

/** Babylon asks this for each model file. On an error it makes its own request, which reports the reason. */
export const packedFiles: IOfflineProvider = {
  enableSceneOffline: true,
  enableTexturesOffline: false,
  open: (ready) => ready(),
  loadImage: () => undefined,
  loadFile(url, loaded, _progress, failed, binary) {
    fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return binary ? unpack(await response.arrayBuffer()) : response.text();
      })
      .then(loaded, () => failed?.());
  },
};

const name = 'AOS_shared_images';

/**
 * The ships name the same image files, all repeating and trilinear. Each file is decoded and sent to
 * the graphics card once.
 */
class SharedImages implements IGLTFLoaderExtension {
  readonly name = name;
  enabled = true;
  constructor(private readonly loader: GLTFLoader) {}
  dispose() {}
  _loadTextureAsync(context: string, texture: ITexture, assign: (texture: BaseTexture) => void) {
    const { gltf, parent, babylonScene, rootUrl } = this.loader;
    const uri = gltf.images?.[texture.source ?? -1]?.uri;
    if (!uri || uri.startsWith('data:') || rootUrl === null) return null;
    return parent.preprocessUrlAsync(rootUrl + uri).then(
      (url) =>
        new Promise<BaseTexture>((resolve, reject) => {
          const shared = new Texture(url, babylonScene, {
            invertY: false,
            useSRGBBuffer: !texture._textureInfo.nonColorData && parent.useSRGBBuffers,
            onLoad: () => resolve(shared),
            onError: (message) => reject(new Error(`${context}: ${message ?? 'Failed to load ' + uri}`)),
          });
          assign(shared);
        }),
    );
  }
}

/**
 * True when the browser decodes an image off the main thread and leaves its numbers alone. Older
 * Safari ignores the options, and several images carry data in their alpha.
 */
export function decodesOffThread() {
  const read = new Set<string | symbol>();
  try {
    const options = new Proxy({}, { get: (_target, key) => void read.add(key) });
    void createImageBitmap(new ImageData(1, 1), options).then((image) => image.close());
  } catch {
    return false;
  }
  return ['premultiplyAlpha', 'colorSpaceConversion', 'imageOrientation'].every((key) => read.has(key));
}

// Babylon reads the factory when it creates an engine, so this runs on import.
AbstractEngine.OfflineProviderFactory = (_url, ready) => {
  queueMicrotask(() => {
    ready(true);
  });
  return packedFiles;
};
registerGLTFExtension(name, true, (loader) => new SharedImages(loader));

export function decodeOffThread(engine: AbstractEngine) {
  engine._features.forceBitmapOverHTMLImageElement ||= decodesOffThread();
}
