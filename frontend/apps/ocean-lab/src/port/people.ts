import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateDiscVertexData } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { angleDelta, smooth, type Vec2 } from '@aos/contracts';
import { giverDress } from './giverDress';
import { noticeBoard } from './noticeBoard';
import type { Meeting } from './meetings';
import { berth, merchants as islandMerchants, type StreetPlan } from './paths';
import { promenades } from './promenades';
import { chin, figureRig, stride } from './figureRig';
import { swatch } from './finish';
import { dressOf, townsfolk, townsperson, type Dress } from './townsfolk';
import type { MarketGood } from './district';
import type { Faith } from '../atlas/regions';

const figureHeight = 1.85;

function resident(scene: Scene, wool: StandardMaterial, dress: Dress) {
  const rig = figureRig(scene, dress.build);
  const mesh = new Mesh('Velastra • shopkeeper', scene);
  townsperson(dress, rig).applyToMesh(mesh);
  // GPU skinning moves boots and outstretched hands beyond the bind pose. Keep one
  // local envelope for all outfits and let the world matrix handle height and heading.
  // A long hem swings out with the stride, and a load on the head with a bow.
  const spare = dress.load || dress.skirt ? 0.12 : 0;
  mesh.setBoundingInfo(
    new BoundingInfo(
      new Vector3(-0.43 - spare, -0.02, -0.45 - spare),
      new Vector3(0.43 + spare, dress.load ? 2.2 : figureHeight, 0.56 + spare),
    ),
  );
  mesh.skeleton = rig.skeleton;
  mesh.numBoneInfluencers = 2;
  mesh.material = wool;
  mesh.scaling.setAll(dress.height);
  mesh.receiveShadows = true;
  return { mesh, rig };
}

function attendant({ mesh, rig }: ReturnType<typeof resident>, index: number) {
  const hand = index % 2 ? -1 : 1;
  // Portrait eye lines in metres, including the merchant's relaxed knee bend.
  const captainEyes = 1.668;
  const eyeHeight = (chin + 0.114 - 0.014) * mesh.scaling.y;
  const pose = { attention: 0, yaw: 0, pitch: 0, offer: 0 };
  let greetedAt = -Infinity;
  let away = 0;
  return (position: Vec2, time: number, dt: number) => {
    const dx = position.x - mesh.position.x;
    const dz = position.z - mesh.position.z;
    const distance = Math.hypot(dx, dz);
    const bearing = angleDelta(mesh.rotation.y, Math.atan2(dx, dz));
    // Fade the target to zero on either flank, well before the bearing wraps behind the stall.
    const focus = smooth((5.5 - distance) / 2) * smooth((1.95 - Math.abs(bearing)) / 0.8);
    const follow = 1 - Math.exp(-(focus < pose.attention ? 4.5 : 7) * dt);
    pose.attention += (focus - pose.attention) * follow;
    pose.yaw += (focus * bearing - pose.yaw) * follow;
    pose.pitch += (focus * Math.atan2(eyeHeight - captainEyes, Math.max(0.65, distance)) - pose.pitch) * follow;

    // Circling the counter or stepping back briefly is still the same visit.
    away = distance < 5.5 ? 0 : away + dt;
    if (away > 1.5) greetedAt = -Infinity;
    if (greetedAt === -Infinity && distance < 3.2 && Math.abs(bearing) < 1.15) greetedAt = time;
    const age = (time - greetedAt) / (1 + 0.08 * index);
    const lift = smooth((age - 0.14) / 0.42) * smooth((1.54 - age) / 0.72);
    pose.offer = pose.attention * lift * (0.9 - index * 0.04);
    rig.stand(time + index * 2.7, hand, pose);
  };
}

export async function createPeople(
  scene: Scene,
  shadows: ShadowGenerator,
  rank = 4,
  utcNow?: () => number,
  townId = '',
  streets?: StreetPlan,
  marketGood?: MarketGood,
  pause?: () => Promise<void>,
  light?: (material: StandardMaterial) => void,
  faith: Faith = 'latin',
) {
  const merchants = streets?.merchants ?? islandMerchants;
  const shade = new StandardMaterial('contact shadow', scene);
  shade.disableLighting = true;
  shade.emissiveColor = Color3.FromHexString('#201425');
  shade.backFaceCulling = false;
  const disc = CreateDiscVertexData({ radius: 0.54, tessellation: 24 });
  disc.colors = Array.from({ length: disc.positions!.length / 3 }, (_, i) => [1, 1, 1, i === 0 ? 0.68 : 0]).flat();
  const contact = new Mesh('Captain • contact', scene);
  disc.applyToMesh(contact);
  contact.material = shade;
  contact.hasVertexAlpha = true;
  contact.scaling.y = 0.76;
  contact.rotation.x = Math.PI / 2;
  const wool = new StandardMaterial('wool', scene);
  wool.diffuseTexture = swatch(scene, 'twill');
  wool.specularColor = Color3.Black();
  wool.ambientColor.set(0.62, 0.54, 0.43);
  light?.(wool);
  const halo = new StandardMaterial('course marker', scene);
  halo.disableLighting = true;
  halo.emissiveColor = Color3.FromHexString('#ffdc83');
  const marker = CreateTorus('destination', { diameter: 0.72, thickness: 0.038, tessellation: 32 }, scene);
  marker.material = halo;
  marker.setEnabled(false);
  const residents: { mesh: Mesh; feet: Mesh }[] = [];
  function addResident(index: number, label: string) {
    const dress = dressOf(index, faith, index === 0 ? marketGood : undefined);
    const person = { ...resident(scene, wool, dress), feet: contact.clone(label) };
    shadows.addShadowCaster(person.mesh, false);
    residents.push(person);
    return person;
  }
  const crowd: ReturnType<typeof attendant>[] = [];
  for (const [i, stop] of merchants.entries()) {
    await pause?.();
    const vendor = addResident(i, 'Vendor • contact');
    vendor.mesh.position.set(stop.x, 0, stop.z);
    vendor.feet.position.set(stop.x, 0.038, stop.z);
    vendor.mesh.rotation.y = Math.PI + 0.58;
    crowd.push(attendant(vendor, i));
  }
  // Straight promenades clear of the service counters and the planted beds.
  const townOffset = Number(townId.slice(3)) % 86400;
  const lanes = (
    streets
      ? promenades(streets)
      : ([
          [-27, 3, -3, 3],
          [-9, 3.8, 12, 3.8],
          [8, -1.7, 18, -1.7],
          [-18, 4, -18, 23],
          [18, 23, 18, 4],
          [-28, 16, -3, 16],
          [15, 24, 27, 24], // Beyond the tavern approach and the turn at (18, 23).
          [-14, 22, 1, 22],
          [10, 17, 28, 17],
          [-28, -2, -25, -2],
          [-14, -2.8, -1.4, -2.8],
          [10, 2, 28, 2],
          [-23, 20, -11, 20],
          [3, 23, 14, 23],
          [20, -3.3, 29, -3.3],
          [-28, 4.8, -13, 4.8],
          [12, 15.2, 28, 15.2],
        ] as const)
  ).slice(0, 9 + Math.min(8, (4 - rank) * 3));
  const locals: ((time: number, reduced: boolean) => void)[] = [];
  for (const [i, [x, z, u, v]] of lanes.entries()) {
    await pause?.();
    const dx = u - x,
      dz = v - z,
      length = Math.hypot(dx, dz);
    const person = addResident(merchants.length + (i % (townsfolk.length - merchants.length)), 'Pedestrian • contact');
    const height = person.mesh.scaling.y;
    const speed = 1 + (i % 3) * 0.14;
    const heading = Math.atan2(dx, dz);
    // Fit whole strides between two half-length steps. The remaining clearance
    // is shared between the ends, so neither turn moves outside the lane.
    const step = (stride * height) / 2;
    const run = Math.floor((length - step) / (2 * step)) * (2 * step);
    const inset = (length - run - step) / 2;
    const pivot = 1.28 * speed;
    const period = run + 2 * step + pivot;
    const seed = i * 4.97 + 3;
    const start = Math.floor(seed / length) * period + (seed % length) - inset + step / 2;
    locals.push((time: number, reduced: boolean) => {
      const distance = time * speed + start;
      const leg = Math.floor(distance / period);
      const progress = distance % period;
      let yaw = heading + leg * Math.PI;
      let along: number;
      if (progress < step) {
        along = inset + height * person.rig.shortStep(progress / step, true);
      } else if (progress < step + run) {
        along = inset + progress - step / 2;
        person.rig.stroll((progress - step) / height);
      } else if (progress < run + 2 * step) {
        along = length - inset - height * person.rig.shortStep((run + 2 * step - progress) / step, false);
      } else {
        along = length - inset;
        yaw += person.rig.pivot((progress - run - 2 * step) / pivot);
      }
      if (reduced) person.rig.stand(i * 1.41);
      const fraction = leg % 2 ? 1 - along / length : along / length;
      person.mesh.position.set(x + dx * fraction, 0, z + dz * fraction);
      person.mesh.rotation.y = yaw;
      person.feet.position.copyFrom(person.mesh.position);
      person.feet.position.y = 0.038;
    });
  }
  // Only the people with business come and go during a visit. Their material and cloth belong to the town.
  function waiting({ giver, at }: Meeting) {
    const person = giver.from === 'work' && giver.id === 'board' ? undefined : resident(scene, wool, giverDress(giver));
    const mesh = person?.mesh ?? noticeBoard(scene);
    mesh.name = person ? 'Quay • ' + giver.id : mesh.name;
    mesh.material = wool;
    mesh.position.set(at.x, 0, at.z);
    mesh.rotation.y = Math.atan2(berth.x - at.x, berth.z - at.z);
    shadows.addShadowCaster(mesh, false);
    const feet = contact.clone('Waiting • contact');
    feet.position.set(at.x, 0.038, at.z);
    const local = { mesh, feet };
    residents.push(local);
    const attend = person && attendant(person, at.x > 0 ? 0 : 1);
    if (attend) crowd.push(attend);
    posed = false;
    return {
      mesh,
      dispose() {
        if (attend) crowd.splice(crowd.indexOf(attend), 1);
        residents.splice(residents.indexOf(local), 1);
        shadows.removeShadowCaster(mesh, false);
        feet.dispose();
        mesh.dispose();
        person?.rig.skeleton.dispose();
      },
    };
  }
  let time = 0;
  let posed = false;
  const lastEye = new Vector3(Infinity, 0, 0);
  const update = (position: Vec2, destination: Vec2 | undefined, dt: number, reducedMotion: boolean) => {
    contact.position.set(position.x, 0.038, position.z);
    if (!reducedMotion || !posed) {
      if (utcNow) {
        // Half pace overnight, with a continuous clock across both shift changes.
        const utc = utcNow() / 1000,
          day = Math.floor(utc / 86400),
          seconds = utc % 86400;
        time = day * 72000 + 0.5 * seconds + 0.5 * Math.min(57600, Math.max(0, seconds - 21600)) + townOffset;
      } else if (!reducedMotion) time += dt;
      for (const stroll of locals) stroll(time, reducedMotion);
      for (const attend of crowd) attend(position, time, reducedMotion ? 0 : dt);
      posed = true;
    }
    // Manual orbit can move the eye even when every pose is frozen. Hide the
    // whole figure and its contact together, with a little slack on re-entry.
    const eye = scene.activeCamera?.position;
    if (eye && (!reducedMotion || !lastEye.equals(eye))) {
      lastEye.copyFrom(eye);
      for (const { mesh, feet } of residents) {
        const dx = eye.x - mesh.position.x;
        const dz = eye.z - mesh.position.z;
        const dy = Math.max(0, eye.y - figureHeight * mesh.scaling.y);
        const clearance = mesh.isVisible ? 0.8 : 0.95;
        const visible = dx * dx + dy * dy + dz * dz >= clearance * clearance;
        if (visible !== mesh.isVisible) mesh.isVisible = feet.isVisible = visible;
      }
    }
    marker.setEnabled(!!destination);
    if (destination) marker.position.set(destination.x, 0.064, destination.z);
  };
  return Object.assign(update, { waiting });
}
