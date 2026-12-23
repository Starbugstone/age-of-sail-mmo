import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Scene } from '@babylonjs/core/scene';
import type { ShipVisual } from '@aos/contracts';

const head = 5.45,
  hoist = 4.2,
  fly = 7.1,
  line = 0.21;

/** The heel overlaps the mizzen topmast. Lashings, truck and hemp share the timber draw. */
function createStaff(scene: Scene) {
  const parts: Mesh[] = [];
  function spar(bottom: number, top: number, diameter: number, colour: string, z = 0, tip = diameter) {
    const mesh = CreateCylinder(
      'staff fitting',
      {
        height: top - bottom,
        diameterBottom: diameter,
        diameterTop: tip,
        tessellation: 7,
      },
      scene,
    );
    mesh.position.set(0, (top + bottom) / 2, z);
    const c = Color3.FromHexString(colour);
    const colors = [];
    for (let i = 0; i < mesh.getTotalVertices(); i++) colors.push(c.r, c.g, c.b, 1);
    mesh.setVerticesData(VertexBuffer.ColorKind, colors);
    parts.push(mesh);
  }
  spar(-1.35, head + 0.19, 0.29, '#b07840', 0, 0.18);
  for (const y of [-1.25, -0.18]) spar(y, y + 0.17, 0.35, '#382821');
  spar(head + 0.09, head + 0.27, 0.53, '#ca9757');
  spar(-1.15, head + 0.16, 0.072, '#c6a575', -line);
  for (const y of [head, head - hoist]) spar(y - 0.08, y + 0.08, 0.31, '#96522f', -0.1);
  const staff = Mesh.MergeMeshes(parts, true)!;
  staff.name = 'ensign staff';
  staff.isPickable = false;
  const wood = new StandardMaterial('staff', scene);
  wood.specularColor.setAll(0.045);
  staff.material = wood;
  return staff;
}

/** Kestrel wings in red earth, bone-white death's head and salt-worn black bunting. */
function paintColours(scene: Scene) {
  const flag = new DynamicTexture('pirate colours', { width: 512, height: 320 }, scene, true);
  const c = flag.getContext() as CanvasRenderingContext2D;
  const black = '#131923',
    bone = '#f6e8c6';
  const field = c.createLinearGradient(0, 0, 512, 120);
  field.addColorStop(0, '#302d2a');
  field.addColorStop(0.12, black);
  field.addColorStop(0.72, '#171e26');
  field.addColorStop(1, '#373937');
  c.fillStyle = field;
  c.fillRect(0, 0, 512, 320);
  c.fillStyle = '#9b402c';
  c.fillRect(5, 0, 14, 320);
  c.fillStyle = '#c99a61';
  c.fillRect(21, 0, 3, 320);
  function paint(colour: string, path: string) {
    c.fillStyle = colour;
    c.fill(new Path2D(path));
  }
  c.save();
  c.translate(239, 0);
  for (const sign of [-1, 1]) {
    c.save();
    c.scale(sign, 1);
    paint('#bd4a2c', 'M58 91 Q112 36 201 27 L169 66 L122 78 L169 76 L138 103 L104 111 L138 110 L90 143 Z');
    paint('#e99b53', 'M77 83 Q116 42 195 30 L174 47 Q129 51 77 83');
    // Each bone crosses below the teeth, clear of the cheek on either side.
    c.translate(0, 10);
    paint(
      bone,
      'M-130 178 Q-161 184 -156 163 Q-174 139 -147 136 Q-123 130 -126 160 L136 252 Q165 242 163 266 Q178 290 150 291 Q128 293 131 273 Z',
    );
    c.restore();
  }
  paint(
    bone,
    'M-78 133 C-113 66 -63 24 -4 23 C69 20 106 75 78 132 L83 160 L56 174 L48 191 L-49 191 L-57 173 L-83 161 Z',
  );
  paint('#c5a77e', 'M-81 134 Q-91 63 -39 45 Q-81 80 -65 138 L-74 155 L-49 171 L-47 190 L-58 171 L-83 161 Z');
  paint(
    black,
    'M-67 107 Q-61 83 -13 110 Q-5 153 -45 144 Q-68 139 -67 107 M67 107 Q61 83 13 110 Q5 153 45 144 Q68 139 67 107 M0 132 L16 163 L0 158 L-16 163 Z',
  );
  for (let i = -2; i <= 2; i++) c.fillRect(i * 19 - 4, 174, 8, 18);
  c.restore();
  // Broken threads and faded weft are filtered by the texture's mip chain.
  for (let i = 0; i < 320; i += 3) {
    c.fillStyle = i % 2 ? '#f5cb8210' : '#100e1430';
    c.fillRect(0, i, 512, 1);
    c.fillRect((i * 73) % 512, i + 1, 6 + (i % 41), 1);
  }
  flag.update();
  return flag;
}

export function createPirateFlag({ root, spec }: Pick<ShipVisual, 'root' | 'spec'>) {
  const scene = root.getScene();
  const top = spec.anchors.flagTop!;
  const staff = createStaff(scene);
  staff.parent = root;
  staff.position.set(top.x, top.y, top.z);
  const cloth = new Mesh('black colours', scene);
  cloth.parent = staff;
  cloth.position.set(0, head, -line);
  cloth.isPickable = false;
  const ink = new StandardMaterial('Jolly Roger', scene);
  ink.backFaceCulling = false;
  ink.twoSidedLighting = true;
  ink.specularColor.setAll(0);
  ink.diffuseTexture = paintColours(scene);
  cloth.material = ink;

  // Uneven tears shorten the fly without stretching the painted device.
  const fray = [0.08, 0.45, 0.16, 0.24, 0.81, 0.3, 0.48, 0.13, 0.52, 0.31, 0.97, 0.35, 0];
  const nx = 18,
    ny = fray.length - 1;
  const positions = new Float32Array((nx + 1) * (ny + 1) * 3);
  const normals = new Float32Array(positions.length);
  const data = new VertexData();
  const uv: number[] = [],
    indices: number[] = [];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const along = i / nx;
      const u = along - (along ** 6 * fray[j]!) / fly;
      uv.push(u, 1 - j / ny);
      const k = j * (nx + 1) + i;
      positions[k * 3 + 2] = -fly * u;
      if (i < nx && j < ny) indices.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1);
    }
  function ripple(t: number) {
    for (let k = 0; k < positions.length; k += 3) {
      const u = -positions[k + 2]! / fly,
        v = 1 - uv[2 * (k / 3) + 1]!;
      const swell = 8 * u + 1.1 * v - t * 4.1;
      const flutter = 17 * u - 2 * v - t * 7.2;
      const wave = 0.59 * Math.sin(swell) + 0.13 * Math.sin(flutter);
      positions[k] = u * wave;
      positions[k + 1] = -hoist * v - u * (0.64 - 0.42 * u + 0.18 * Math.sin(swell + v));
      // Slopes of the two travelling folds. The material normalises them on both faces.
      const a = u * 0.59 * Math.cos(swell),
        b = u * 0.13 * Math.cos(flutter);
      normals[k] = 1;
      normals[k + 1] = (1.1 * a - 2 * b) / hoist;
      normals[k + 2] = (wave + 8 * a + 17 * b) / fly;
    }
  }
  ripple(0);
  data.positions = positions;
  data.uvs = uv;
  data.indices = indices;
  data.normals = normals;
  data.applyToMesh(cloth, true);
  let lastTime = 0;
  return {
    heightM: head,
    update(wind: number, _view: number, time: number, still: boolean) {
      staff.rotation.y = wind;
      const t = still ? 0 : time;
      if (t === lastTime) return;
      lastTime = t;
      ripple(t);
      cloth.getVertexBuffer(VertexBuffer.PositionKind)!.update(positions);
      cloth.getVertexBuffer(VertexBuffer.NormalKind)!.update(normals);
    },
    dispose() {
      cloth.dispose(false, true);
      staff.dispose(false, true);
    },
  };
}
