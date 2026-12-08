/**
 * Turns a Blender-built glb (docs/wildlife.md §9.7) into the model data the renderer draws, and
 * refuses a file that breaks that contract with every reason at once. Pure: no Babylon, no fetch.
 *
 * The file and the renderer differ in three ways, all undone here so that a Blender level and a
 * procedural level of one species can stand in for each other:
 * - The file is right-handed with +X on the animal's left. X is mirrored and the triangles turned.
 * - The file models each pose around its own contact point (feet, belly, waterline). The renderer
 *   holds one origin per species and lifts it, so each pose is lowered by that lift.
 * - The file names its weights and joints. The shader wants them packed per motion class.
 */
import { Glb, GlbWriter, type GlbNode, type GlbPrimitive } from './glb';
import type { ModelData, Point } from './model';

export const ASSET_LEVELS = ['lod0c', 'lod0', 'lod1'] as const;
export type AssetLevel = (typeof ASSET_LEVELS)[number];
export type AssetPose = 'rest' | 'perch';

/** The atlas every model's UVs point into, pixels. */
export const ASSET_ATLAS_PX = 1024;

/** What the contract fixes for one species. */
export interface AssetRules {
  readonly id: string;
  readonly motion: 'bird' | 'swimmer' | 'walker';
  /** Shape keys, in the file's order. */
  readonly poses: readonly AssetPose[];
  /** Nose to tail tip and wingspan in the base pose, metres; 0 where the contract gives none. */
  readonly lengthM: number;
  readonly spanM: number;
  /** Every vertex of every pose lies within this distance of the origin. */
  readonly boundM: number;
  /** Triangle caps for the close, full and simplified levels. */
  readonly triangles: readonly [number, number, number];
  /** The species' rectangle in the atlas: x, y, width, height in pixels from the top left. */
  readonly atlas: readonly [number, number, number, number];
  /** How far above its contact point the renderer holds the origin in each pose, metres. */
  readonly lift: { readonly base: number; readonly rest: number; readonly perch: number };
  /** Poses that stand or lie on the ground: their lowest point is at y = 0 in the file. */
  readonly grounded: readonly ('base' | AssetPose)[];
  /** How far a leg swings in a stride, metres. */
  readonly strideM: number;
  readonly joints: readonly string[];
}

export interface SpeciesAsset {
  readonly id: string;
  /** By `ASSET_LEVELS`; the close level is always there. */
  readonly levels: readonly [ModelData, ModelData | undefined, ModelData | undefined];
  /** The shader's shape constants for these meshes, from the file's joints. */
  readonly shape: readonly [number, number, number, number];
  /** Joints in the renderer's frame, before any lift. */
  readonly joints: Readonly<Record<string, Point>>;
}

/** A file that breaks the contract: `problems` lists every breach found. */
export class AssetError extends Error {
  constructor(
    readonly speciesId: string,
    readonly problems: readonly string[],
  ) {
    super(`${speciesId}: ${problems.join('; ')}`);
    this.name = 'AssetError';
  }
}

const CONTACT_M = 0.005;
const SIZE_TOLERANCE = 0.03;
const WEIGHTS = ['_WILD_WING', '_WILD_TIP', '_WILD_LEG', '_WILD_HEAD'] as const;
const FORBIDDEN = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_mesh_quantization'];

const still = (node: GlbNode, allowMove: boolean): boolean =>
  !node.matrix &&
  (!node.rotation || (node.rotation[0] === 0 && node.rotation[1] === 0 && node.rotation[2] === 0)) &&
  (!node.scale || node.scale.every((s) => s === 1)) &&
  (allowMove || !node.translation || node.translation.every((t) => t === 0));

function unit(normals: Float32Array): void {
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
    normals[i] = normals[i]! / length;
    normals[i + 1] = normals[i + 1]! / length;
    normals[i + 2] = normals[i + 2]! / length;
  }
}

/**
 * `shape` is the species' procedural shape constants: a swimmer keeps its wave number and its
 * side-to-side flag, which are tuning and not geometry.
 */
export function readSpeciesAsset(
  bytes: ArrayBuffer | Uint8Array,
  rules: AssetRules,
  shape: readonly [number, number, number, number],
): SpeciesAsset {
  const problems: string[] = [];
  const fail = (): never => {
    throw new AssetError(rules.id, problems);
  };
  let glb: Glb;
  try {
    glb = Glb.parse(bytes);
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
    return fail();
  }
  const { json } = glb;
  for (const extension of json.extensionsRequired ?? [])
    if (FORBIDDEN.includes(extension)) problems.push(`uses ${extension}`);
  const nodes = json.nodes ?? [];
  const children = new Set(nodes.flatMap((node) => node.children ?? []));

  // Joints: empties at the root, moved but never turned or scaled. Mirrored into the renderer's frame.
  const joints: Record<string, Point> = {};
  for (const name of rules.joints) {
    const index = nodes.findIndex((node) => node.name === `${rules.id}.joint.${name}`);
    const node = nodes[index];
    if (!node) {
      problems.push(`no joint ${name}`);
      continue;
    }
    if (children.has(index) || !still(node, true)) problems.push(`joint ${name} is not a plain empty at the root`);
    const [x = 0, y = 0, z = 0] = node.translation ?? [];
    joints[name] = [-x, y, z];
  }
  if (problems.length > 0) fail();
  const joint = (name: string): Point => joints[name]!;

  // The shader's constants, and each leg's hip for a walker.
  const hips = rules.motion === 'walker' ? ['hip.fl', 'hip.fr', 'hip.hl', 'hip.hr'].map(joint) : [];
  const legM = hips.length > 0 ? hips.reduce((sum, hip) => sum + hip[1], 0) / hips.length : 0;
  let packed: readonly [number, number, number, number];
  if (rules.motion === 'bird') {
    const shoulder = joint('shoulder'),
      wrist = joint('wrist');
    packed = [Math.abs(shoulder[0]), shoulder[1], Math.abs(wrist[0]), wrist[1]];
  } else if (rules.motion === 'swimmer') packed = [rules.lengthM, shape[1], joint('fluke')[2], shape[3]];
  else packed = [rules.strideM, legM, legM - rules.lift.base, 0];

  const [left, top, wide, high] = rules.atlas;
  const levels = ASSET_LEVELS.map((level, l): ModelData | undefined => {
    const name = `${rules.id}.${level}`;
    const at = (text: string): number => problems.push(`${level}: ${text}`);
    const index = nodes.findIndex((node) => node.name === name && node.mesh !== undefined);
    const node = nodes[index];
    if (!node) {
      if (l === 0) at(`no mesh object named ${name}`);
      return undefined;
    }
    if (children.has(index) || !still(node, false)) at('the mesh object is moved, turned, scaled or parented');
    const mesh = json.meshes?.[node.mesh!];
    const primitive: GlbPrimitive | undefined = mesh?.primitives[0];
    if (!mesh || !primitive || mesh.primitives.length !== 1) {
      at('the mesh needs exactly one primitive');
      return undefined;
    }
    const attribute = primitive.attributes;
    if ((primitive.mode ?? 4) !== 4) at('the primitive is not a triangle list');
    for (const need of ['POSITION', 'NORMAL', 'TEXCOORD_0']) if (attribute[need] === undefined) at(`no ${need}`);
    if (primitive.indices === undefined) at('no indices');
    const names = mesh.extras?.targetNames ?? [];
    const targets = primitive.targets ?? [];
    if (names.length !== rules.poses.length || names.some((pose, i) => pose !== rules.poses[i]))
      at(`shape keys are [${names.join(', ')}], not [${rules.poses.join(', ')}]`);
    if (targets.length !== names.length) at('shape key names and morph targets differ in number');
    if (targets.some((target) => target.POSITION === undefined || target.NORMAL === undefined))
      at('a shape key lacks its positions or its normals');
    if (problems.length > 0) return undefined;

    let positions: Float32Array, normals: Float32Array, uvs: Float32Array, raw: Uint32Array;
    const weights: Float32Array[] = [];
    const moved: { positions: Float32Array; normals: Float32Array }[] = [];
    try {
      positions = glb.floats(attribute.POSITION!);
      normals = glb.floats(attribute.NORMAL!);
      uvs = glb.floats(attribute.TEXCOORD_0!);
      raw = glb.indices(primitive.indices!);
      for (const weight of WEIGHTS) {
        const accessor = attribute[weight];
        weights.push(accessor === undefined ? new Float32Array(positions.length / 3) : glb.floats(accessor));
      }
      for (const target of targets)
        moved.push({ positions: glb.floats(target.POSITION!), normals: glb.floats(target.NORMAL!) });
    } catch (error) {
      at(error instanceof Error ? error.message : String(error));
      return undefined;
    }
    const vertices = positions.length / 3,
      triangles = raw.length / 3;
    if (normals.length !== vertices * 3 || uvs.length !== vertices * 2) at('attributes differ in length');
    if (weights.some((weight) => weight.length !== vertices)) at('a _WILD weight is not one float per vertex');
    if (moved.some((pose) => pose.positions.length !== vertices * 3 || pose.normals.length !== vertices * 3))
      at('a shape key differs in length from the mesh');
    if (!Number.isInteger(triangles) || raw.some((i) => i >= vertices)) at('indices do not form triangles of the mesh');
    if (vertices > 65535) at('more than 65,535 vertices');
    // Nothing can be measured on a mesh that does not hold together.
    if (problems.length > 0) return undefined;
    const cap = rules.triangles[l] ?? 0;
    if (triangles > cap) at(`${triangles} triangles, over the cap of ${cap}`);
    if (vertices > triangles) at(`${vertices} vertices for ${triangles} triangles: too many seams or hard edges`);

    // The poses in the file's own frame, where the contract's measurements are checked.
    const pose = (k: number): { positions: Float32Array; normals: Float32Array } => {
      const delta = moved[k]!;
      const p = Float32Array.from(positions, (value, i) => value + delta.positions[i]!);
      const n = Float32Array.from(normals, (value, i) => value + delta.normals[i]!);
      unit(n);
      return { positions: p, normals: n };
    };
    const restAt = rules.poses.indexOf('rest'),
      perchAt = rules.poses.indexOf('perch');
    const rest = restAt < 0 ? undefined : pose(restAt),
      perch = perchAt < 0 ? undefined : pose(perchAt);
    const named: [string, Float32Array][] = [['base', positions]];
    if (rest) named.push(['rest', rest.positions]);
    if (perch) named.push(['perch', perch.positions]);

    const low = [Infinity, Infinity, Infinity],
      highest = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i++) {
      low[i % 3] = Math.min(low[i % 3]!, positions[i]!);
      highest[i % 3] = Math.max(highest[i % 3]!, positions[i]!);
    }
    const sized = (what: string, measured: number, wanted: number): void => {
      if (wanted > 0 && Math.abs(measured / wanted - 1) > SIZE_TOLERANCE)
        at(`${what} is ${measured.toFixed(3)} m, not ${wanted} m`);
    };
    sized('length', highest[2]! - low[2]!, rules.lengthM);
    sized('wingspan', highest[0]! - low[0]!, rules.spanM);
    for (const [which, points] of named) {
      let reach = 0,
        lowest = Infinity;
      for (let i = 0; i < points.length; i += 3) {
        reach = Math.max(reach, Math.hypot(points[i]!, points[i + 1]!, points[i + 2]!));
        lowest = Math.min(lowest, points[i + 1]!);
      }
      if (!(reach <= rules.boundM)) at(`${which} pose reaches ${reach.toFixed(3)} m, beyond ${rules.boundM} m`);
      if (rules.grounded.includes(which as 'base') && Math.abs(lowest) > CONTACT_M)
        at(`${which} pose's lowest point is at y = ${lowest.toFixed(3)} m, not on the ground`);
    }
    for (let i = 0; i < normals.length; i += 3)
      if (Math.abs(Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) - 1) > 0.01) {
        at('a normal is not unit length');
        break;
      }
    const edge = 0.5 / ASSET_ATLAS_PX;
    for (let i = 0; i < uvs.length; i += 2) {
      const u = uvs[i]! * ASSET_ATLAS_PX,
        v = uvs[i + 1]! * ASSET_ATLAS_PX;
      if (u < left - edge || u > left + wide + edge || v < top - edge || v > top + high + edge) {
        at(`a UV lies outside the species' atlas rectangle (${left}, ${top}, ${wide}, ${high})`);
        break;
      }
    }
    if (weights.some((weight) => weight.some((value) => !(value >= 0 && value <= 1))))
      at('a _WILD weight is outside 0 to 1');
    if (problems.length > 0) return undefined;

    // Into the renderer's frame and conventions.
    const mirror = (data: Float32Array, lift: number, liftAxis: boolean): Float32Array => {
      const out = new Float32Array(data.length);
      for (let i = 0; i < data.length; i += 3) {
        out[i] = -data[i]!;
        out[i + 1] = data[i + 1]! - (liftAxis ? lift : 0);
        out[i + 2] = data[i + 2]!;
      }
      return out;
    };
    const { lift } = rules;
    const drawn = mirror(positions, lift.base, true),
      drawnNormals = mirror(normals, 0, false);
    const restDrawn = rest ? mirror(rest.positions, lift.rest, true) : drawn,
      restNormals = rest ? mirror(rest.normals, 0, false) : drawnNormals;
    const perchDrawn = perch ? mirror(perch.positions, lift.perch, true) : restDrawn,
      perchNormals = perch ? mirror(perch.normals, 0, false) : restNormals;
    const indices = new Uint16Array(raw.length);
    for (let i = 0; i < raw.length; i += 3) {
      indices[i] = raw[i]!;
      indices[i + 1] = raw[i + 2]!;
      indices[i + 2] = raw[i + 1]!;
    }

    const [wing, tip, leg, head] = weights as [Float32Array, Float32Array, Float32Array, Float32Array];
    const anim = new Float32Array(vertices * 4);
    const half = rules.lengthM / 2;
    for (let v = 0; v < vertices; v++) {
      const x = drawn[v * 3]!,
        z = drawn[v * 3 + 2]!;
      const side = x < 0 ? -1 : 1;
      if (rules.motion === 'bird') {
        anim[v * 4] = side * wing[v]!;
        anim[v * 4 + 1] = tip[v]!;
        anim[v * 4 + 2] = side * leg[v]! * rules.strideM;
      } else if (rules.motion === 'swimmer') {
        anim[v * 4] = z / half;
        anim[v * 4 + 1] = tip[v]!;
      } else {
        anim[v * 4 + 1] = head[v]!;
        if (leg[v]! > 0) {
          // The nearest hip is the leg's own. Diagonal legs swing together.
          let hip = hips[0]!;
          for (const other of hips)
            if (Math.hypot(other[0] - x, other[2] - z) < Math.hypot(hip[0] - x, hip[2] - z)) hip = other;
          const pair = hip[0] > 0 === hip[2] > 0 ? -1 : 1;
          anim[v * 4] = pair * rules.strideM * leg[v]!;
          anim[v * 4 + 2] = hip[2];
          anim[v * 4 + 3] = hip[0];
        }
      }
    }
    return {
      positions: drawn,
      normals: drawnNormals,
      // The painted atlas carries the colour; `tintFromAtlas` copies it here for the impostor painter.
      colors: new Float32Array(vertices * 4).fill(1),
      uvs,
      anim,
      rest: restDrawn,
      restNormals,
      perch: perchDrawn,
      perchNormals,
      indices,
      triangles,
    };
  });
  const close = levels[0];
  if (problems.length > 0 || !close) return fail();
  return { id: rules.id, levels: [close, levels[1], levels[2]], shape: packed, joints };
}

/**
 * Gives each vertex the atlas colour under its UV, times `gain`. The impostor painter draws cards
 * from vertex colours, so a card of a painted model shows that model's paint as the model shows it.
 */
export function tintFromAtlas(
  model: ModelData,
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  gain = 1,
): void {
  const { uvs, colors } = model;
  if (!uvs) return;
  const scale = gain / 255;
  for (let v = 0; v < uvs.length / 2; v++) {
    const x = Math.min(width - 1, Math.max(0, Math.floor(uvs[v * 2]! * width))),
      y = Math.min(height - 1, Math.max(0, Math.floor(uvs[v * 2 + 1]! * height)));
    const k = (y * width + x) * 4;
    colors[v * 4] = pixels[k]! * scale;
    colors[v * 4 + 1] = pixels[k + 1]! * scale;
    colors[v * 4 + 2] = pixels[k + 2]! * scale;
  }
}

/**
 * The inverse of `readSpeciesAsset`: writes procedural levels as a glb in the contract's form. The
 * game ships no file made this way. Tests use it to prove the reader against models they already
 * trust, and the turntable uses it to exercise the painted render path before a real asset exists.
 * UVs are a flat side view laid into the species' atlas rectangle.
 */
export function writeSpeciesAsset(
  rules: AssetRules,
  shape: readonly [number, number, number, number],
  levels: readonly (ModelData | undefined)[],
  blowhole: Point = [0, 0, 0],
): Uint8Array {
  const writer = new GlbWriter();
  const { lift } = rules;
  const [left, top, wide, high] = rules.atlas;
  levels.forEach((model, l) => {
    if (!model) return;
    const vertices = model.positions.length / 3;
    const unmirror = (data: Float32Array, raise: number): Float32Array => {
      const out = new Float32Array(data.length);
      for (let i = 0; i < data.length; i += 3) {
        out[i] = -data[i]!;
        out[i + 1] = data[i + 1]! + raise;
        out[i + 2] = data[i + 2]!;
      }
      return out;
    };
    const positions = unmirror(model.positions, lift.base),
      normals = unmirror(model.normals, 0);
    const uvs = new Float32Array(vertices * 2);
    const weights = WEIGHTS.map(() => new Float32Array(vertices));
    for (let v = 0; v < vertices; v++) {
      const y = model.positions[v * 3 + 1]!,
        z = model.positions[v * 3 + 2]!;
      // Nose to the right, back up, four pixels clear of the rectangle's edge.
      const across = 0.5 + z / (2 * rules.boundM),
        down = 0.5 - y / (2 * rules.boundM);
      uvs[v * 2] = (left + 4 + across * (wide - 8)) / ASSET_ATLAS_PX;
      uvs[v * 2 + 1] = (top + 4 + down * (high - 8)) / ASSET_ATLAS_PX;
      const a = v * 4;
      if (rules.motion === 'bird') {
        weights[0]![v] = Math.abs(model.anim[a]!);
        weights[1]![v] = model.anim[a + 1]!;
        weights[2]![v] = rules.strideM > 0 ? Math.abs(model.anim[a + 2]!) / rules.strideM : 0;
      } else if (rules.motion === 'swimmer') weights[1]![v] = model.anim[a + 1]!;
      else {
        weights[2]![v] = Math.abs(model.anim[a]!) / rules.strideM;
        weights[3]![v] = model.anim[a + 1]!;
      }
    }
    const indices = Uint16Array.from(model.indices);
    for (let i = 0; i < indices.length; i += 3) {
      indices[i + 1] = model.indices[i + 2]!;
      indices[i + 2] = model.indices[i + 1]!;
    }
    const attributes: Record<string, number> = {
      POSITION: writer.floats(positions, 3),
      NORMAL: writer.floats(normals, 3),
      TEXCOORD_0: writer.floats(uvs, 2),
    };
    WEIGHTS.forEach((name, w) => (attributes[name] = writer.floats(weights[w]!, 1)));
    const targets = rules.poses.map((pose) => {
      const moved = unmirror(pose === 'rest' ? model.rest : model.perch, lift[pose]);
      const turned = unmirror(pose === 'rest' ? model.restNormals : model.perchNormals, 0);
      return {
        POSITION: writer.floats(
          moved.map((value, i) => value - positions[i]!),
          3,
        ),
        NORMAL: writer.floats(
          turned.map((value, i) => value - normals[i]!),
          3,
        ),
      };
    });
    writer.meshes.push({
      name: `${rules.id}.${ASSET_LEVELS[l]!}`,
      primitives: [{ attributes, indices: writer.indices(indices), mode: 4, targets }],
      extras: { targetNames: [...rules.poses] },
    });
    writer.nodes.push({ name: `${rules.id}.${ASSET_LEVELS[l]!}`, mesh: writer.meshes.length - 1 });
  });

  const first = levels.find((model) => model !== undefined);
  const place = (name: string, x: number, y: number, z: number): void => {
    writer.nodes.push({ name: `${rules.id}.joint.${name}`, translation: [-x, y, z] });
  };
  if (rules.motion === 'bird') {
    place('shoulder', -shape[0], shape[1], 0);
    place('wrist', -shape[2], shape[3], 0);
  } else if (rules.motion === 'swimmer') {
    place('fluke', 0, 0, shape[2]);
    if (rules.joints.includes('blowhole')) place('blowhole', ...blowhole);
  } else if (first) {
    // A leg vertex carries its hip's place ahead and to the right; the hip's height is the leg's length.
    const seen = new Set<string>();
    for (let v = 0; v < first.anim.length / 4; v++) {
      const hipZ = first.anim[v * 4 + 2]!,
        hipX = first.anim[v * 4 + 3]!;
      if (first.anim[v * 4] === 0) continue;
      const name = `hip.${hipZ > 0 ? 'f' : 'h'}${hipX < 0 ? 'l' : 'r'}`;
      if (seen.has(name)) continue;
      seen.add(name);
      place(name, hipX, shape[1], hipZ);
    }
  }
  return writer.finish();
}
