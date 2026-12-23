// The first ship needs these. Babylon fetches them a few at a time, each after the one that names it,
// so load them with the engine instead.
import '@babylonjs/core/Shaders/default.vertex';
import '@babylonjs/core/Shaders/default.fragment';
import '@babylonjs/core/Shaders/pbr.vertex';
import '@babylonjs/core/Shaders/pbr.fragment';
import '@babylonjs/core/Shaders/postprocess.vertex';
import '@babylonjs/core/Shaders/rgbdDecode.fragment';
import '@babylonjs/core/Shaders/ShadersInclude/helperFunctions';
import '@babylonjs/loaders/glTF/2.0/pbrMaterialLoadingAdapter';
import '@babylonjs/core/Materials/Textures/textureProcessor';
