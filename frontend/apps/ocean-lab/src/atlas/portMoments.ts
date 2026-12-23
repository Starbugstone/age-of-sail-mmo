import type { Vec2 } from '@aos/contracts';
import { faithOf } from './regions';
import { bird, camel, craft, person, squareRigger, type Craft } from './townLife';
import { roll } from './settlement';
import type { QuayStage } from './quayLife';

/**
 * One thing that a captain remembers about each great port, drawn with the figures and glows
 * that every harbour has. All of it is local colour from the age of sail: nothing here can be
 * boarded, fought or traded with.
 */
type Moment =
  | 'gondolas'
  | 'state-barge'
  | 'fireworks'
  | 'galleys'
  | 'caiques'
  | 'feluccas'
  | 'xebecs'
  | 'flamingos'
  | 'caravan'
  | 'salute'
  | 'bonfires'
  | 'argosies'
  | 'tartanes'
  | 'volcano';

const { cos, PI, sin } = Math;

export const moments: Readonly<Record<string, readonly Moment[]>> = {
  'gn-3164603': ['state-barge', 'gondolas', 'fireworks'], // Venice, on the eve of a feast
  'gn-3176219': ['galleys', 'argosies'], // Genoa
  'gn-3172394': ['volcano', 'bonfires'], // Naples
  'gn-2995469': ['tartanes', 'galleys'], // Marseille
  'gn-3128760': ['bonfires', 'tartanes'], // Barcelona
  'gn-745044': ['caiques', 'argosies'], // Istanbul
  'gn-2562305': ['salute', 'galleys', 'fireworks'], // Valletta
  'gn-2507480': ['xebecs', 'salute'], // Algiers
  'gn-361058': ['feluccas', 'caravan'], // Alexandria
  'gn-2470656': ['flamingos', 'xebecs'], // Tunis
  'gn-311046': ['caravan', 'argosies'], // İzmir
  'gn-2523920': ['tartanes', 'bonfires'], // Palermo
  'gn-255274': ['caiques'], // Piraeus
  'gn-734077': ['caiques', 'argosies'], // Thessaloniki
  'gn-3201047': ['argosies', 'galleys'], // Dubrovnik
  'gn-3190261': ['tartanes', 'bonfires'], // Split
  'gn-2411585': ['salute', 'argosies'], // Gibraltar
  'gn-2514256': ['bonfires', 'tartanes'], // Málaga
  'gn-2509954': ['fireworks', 'tartanes'], // Valencia
  'gn-2512989': ['xebecs', 'bonfires'], // Palma
  'gn-2525473': ['flamingos', 'tartanes'], // Cagliari
  'gn-2485926': ['xebecs', 'caravan'], // Oran
  'gn-2530335': ['feluccas', 'caravan'], // Tangier
  'gn-2467454': ['feluccas', 'flamingos'], // Sfax
  'gn-2210247': ['xebecs', 'caravan'], // Tripoli
  'gn-88319': ['caravan', 'flamingos'], // Benghazi
  'gn-323777': ['caiques', 'feluccas'], // Antalya
  'gn-400666': ['galleys', 'bonfires'], // Rhodes
  'gn-261745': ['galleys', 'feluccas'], // Heraklion
  'gn-146384': ['feluccas', 'flamingos'], // Limassol
  'gn-294801': ['feluccas', 'caravan'], // Haifa
  'gn-276781': ['feluccas', 'argosies'], // Beirut
};

/** Vesuvius, seen from its own bay, in metres on the chart. */
const vesuvius = { x: -50360, z: 314050, high: 1180 };

export function portMoment(
  s: QuayStage,
  id: string,
  port: Vec2 & { headingRad: number; halfWidth: number; seed: number; country: string },
) {
  const c = cos(port.headingRad),
    n = sin(port.headingRad),
    { palette: p, cast, glows } = s;
  const world = (x: number, z: number): Vec2 => ({ x: port.x + c * x + n * z, z: port.z - n * x + c * z });
  const r = (k: number, salt: number) => roll(port.seed ^ 0x5eed, k, salt);
  const deep = (x: number, z: number, m: number) => {
    const q = world(x, z);
    return s.seabed(q.x, q.z) < -m;
  };
  const half = port.halfWidth;

  /** Craft that circle off one side of the quay. Those without water under them stay away. */
  function afloat(
    count: number,
    salt: number,
    near: number,
    far: number,
    knots: number,
    look: (k: number) => Craft,
    lit = false,
  ) {
    for (let k = 0; k < count; k++) {
      const x = (k % 2 ? 1 : -1) * (58 + 190 * r(k, salt)),
        z = -near - (far - near) * r(k, salt + 1);
      const long = 22 + 40 * r(k, salt + 2),
        short = 7 + 10 * r(k, salt + 3);
      if (![0, 1, 2, 3, 4, 5].every((i) => deep(x + long * cos((i * PI) / 3), z + short * sin((i * PI) / 3), 1)))
        continue;
      const q = world(x, z),
        phase = r(k, salt + 4),
        path = [long * c, -long * n, short, knots / long] as const;
      const boat = look(k);
      cast.add(k < count / 2 ? 0 : 1, 'sail', [q.x, 0.05, q.z], phase, path, (m) => craft(m, boat));
      if (lit) glows.add('lamp', [q.x, boat.rail + 1.9, q.z], 0.22, 0.9, phase, path);
    }
  }
  /** Ships and galleys side by side at anchor off the ends of the quay. */
  function anchored(
    count: number,
    salt: number,
    gap: number,
    out: number,
    water: number,
    put: (k: number, at: Vec2) => void,
  ) {
    for (let k = 0, found = 0; k < 14 && found < count; k++) {
      const x = (k % 2 ? 1 : -1) * (half + 16 + gap * Math.floor(k / 2)),
        z = -out - 9 * r(k, salt);
      if (![-1, 0, 1].every((t) => deep(x, z + t * 16, water))) continue;
      put(found++, world(x, z));
    }
  }

  for (const moment of moments[id] ?? [])
    switch (moment) {
      case 'gondolas':
        afloat(
          16,
          0x10,
          22,
          90,
          1.5,
          () => ({ length: 10.6, beam: 1.5, rail: 0.5, hull: 0x24211f, strake: 0x3a3230, rig: 'gondola' }),
          true,
        );
        break;
      case 'state-barge': {
        // The Bucintoro at rest off the Riva, two decks of gilding under a crimson awning.
        for (const side of [1, -1]) {
          const x = side * (half + 8),
            z = -46;
          if (![-1, 0, 1].every((t) => deep(x + t * 18, z, 1.2))) continue;
          const q = world(x, z);
          cast.add(0, 'moored', [q.x, 0, q.z], 0.3, [port.headingRad - PI / 2, 0.012, 0, 0], (m) => {
            craft(m, { length: 35, beam: 7.4, rail: 3.1, hull: 0xa5382c, strake: 0xe8b74c, rig: 'galley', masts: 0 });
            m.box(0xe0a93f, 0, 4.2, -1, 5.6, 2.3, 25);
            for (let i = 0; i < 11; i++)
              for (const d of [-1, 1]) m.box(0x5b2620, d * 2.84, 4.2, -11.5 + i * 2.2, 0.1, 1.5, 1.2);
            m.box(0xb5302a, 0, 5.6, -1, 6.4, 0.5, 26);
            m.box(0xf0c863, 0, 5.95, -1, 5, 0.3, 24);
            m.box(0x8d6238, 0, 9.6, 6, 0.3, 8, 0.3);
            m.face(0xb5302a, [0.1, 9.4, 6], [0.1, 9.4, -1.5], [0.1, 13.2, -1.5], [0.1, 13.2, 6]);
            m.face(0xf0c863, [0.14, 10.6, 3.6], [0.14, 10.6, 0.9], [0.14, 12.2, 0.9], [0.14, 12.2, 3.6]);
          });
          for (let i = 0; i < 7; i++) {
            const l = world(x + (i - 3) * 4.2, z);
            glows.add('lamp', [l.x, 6.7, l.z], 0.24, 0.9, i / 7);
          }
          break;
        }
        break;
      }
      case 'fireworks':
        for (let shell = 0; shell < 5; shell++) {
          const q = world((shell - 2) * 46 + 20 * sin(shell * 5), -74 - 20 * r(shell, 0x21));
          for (let i = 0; i < 72; i++)
            glows.add('spark', [q.x, 92 + 34 * r(shell, 0x22), q.z], 1.5, 0.9, shell / 5 + i / 100000, [
              i / 72,
              shell,
              34 + 10 * r(shell, 0x23),
              0,
            ]);
        }
        break;
      case 'galleys':
        anchored(4, 0x31, 17, 34, 1.6, (k, q) =>
          cast.add(k < 2 ? 0 : 1, 'moored', [q.x, 0, q.z], r(k, 0x32), [port.headingRad + PI, 0.016, 0, 0], (m) =>
            craft(m, {
              length: 38,
              beam: 5.6,
              rail: 1.7,
              hull: 0x7c3b2a,
              strake: 0xe0ad4a,
              rig: 'galley',
              masts: 2,
              cloth: p.banner,
            }),
          ),
        );
        break;
      case 'xebecs':
        anchored(5, 0x41, 15, 28, 1.6, (k, q) =>
          cast.add(
            k < 2 ? 0 : 1,
            'moored',
            [q.x, 0, q.z],
            r(k, 0x42),
            [port.headingRad + PI + 0.2 * (r(k, 0x43) - 0.5), 0.02, 0, 0],
            (m) =>
              craft(m, {
                length: 25,
                beam: 6,
                rail: 2,
                hull: 0x4a3226,
                strake: k % 2 ? 0xb5372b : 0xd9ab46,
                rig: 'lateen',
                masts: 3,
              }),
          ),
        );
        break;
      case 'argosies':
        anchored(4, 0x51, 30, 62, 2.6, (k, q) =>
          cast.add(
            k < 2 ? 0 : 1,
            'moored',
            [q.x, 0, q.z],
            r(k, 0x52),
            [port.headingRad + PI + 0.5 * (r(k, 0x53) - 0.5), 0.012, 0, 0],
            (m) => squareRigger(m, 34 + 5 * r(k, 0x54), k % 2 ? 0xd0983f : 0x2f5d7a, p.banner, k === 1),
          ),
        );
        break;
      case 'tartanes':
        afloat(9, 0x61, 60, 170, 2.2, (k) => ({
          length: 11,
          beam: 3.2,
          rail: 1.2,
          hull: 0x7d5033,
          strake: [0xb23b2e, 0x2f6d86, 0xd2a13f][k % 3]!,
          rig: 'sailing',
          cloth: k % 3 ? 0xeee0bf : 0xb5573a,
        }));
        break;
      case 'feluccas':
        afloat(12, 0x71, 50, 190, 2.4, (k) => ({
          length: 10.5,
          beam: 2.9,
          rail: 1,
          hull: 0xe6dcc6,
          strake: k % 2 ? 0x2f7f8c : 0xb23b2e,
          rig: 'sailing',
          cloth: 0xf8f1df,
        }));
        break;
      case 'caiques':
        afloat(
          14,
          0x81,
          26,
          120,
          1.9,
          (k) => ({
            length: 8.4,
            beam: 1.6,
            rail: 0.6,
            hull: 0xb98a55,
            strake: [0xb5372b, 0xe0ad4a, 0x2f6d86][k % 3]!,
            rig: 'oars',
          }),
          true,
        );
        break;
      case 'flamingos':
        for (let k = 0; k < 64; k++) {
          const lane = k % 2 ? 1 : -1,
            q = world(-150 + 5 * k, -120 + 0.05 * lane * k);
          // One long skein that wheels over the shallows.
          cast.add(
            k < 30 ? 0 : 1,
            'fly',
            [q.x * 0.04 + world(0, -110).x * 0.96, 26 + 3 * sin(k * 1.7), q.z * 0.04 + world(0, -110).z * 0.96],
            (0.3 + k * 0.0035 + 0.0012 * lane) % 1,
            [230 + 4 * lane, 2, 96 + 3 * lane, 0.034],
            (m) => bird(m, 3, 0xf3a7a0, k % 3 ? 0xd9546a : 0x33262a, 0.5),
          );
        }
        break;
      case 'caravan':
        for (let k = 0; k < 11; k++) {
          const q = world(0, 2.4);
          const long = half - 6;
          cast.add(
            k < 6 ? 0 : 1,
            'roll',
            [q.x, 1.65, q.z],
            (0.05 + (k * 3.1) / (4.8 * long)) % 1,
            [c * long, 0, -n * long, 0.17 / long],
            (m) => (k % 5 ? camel(m, r(k, 0x91), p.banner) : person(m, r(k, 0x92), p.banner, false)),
          );
        }
        break;
      case 'salute':
        for (let k = 0; k < 9; k++) {
          const q = world((k % 2 ? 1 : -1) * (half * 0.55 + 6 * (k >> 1)), 0);
          glows.add('salute', [q.x, 9, q.z], 8, 0.9, k * 0.014, [-n, -c, 0, 0]);
        }
        break;
      case 'bonfires':
        for (const side of [-1, 1])
          for (let k = 0; k < 24; k++) {
            const x = side * (half + 22 + 9 * k);
            let z = -30;
            while (z < 40 && deep(x, z, -0.7)) z += 3;
            const q = world(x, z),
              y = s.surface(q.x, q.z);
            if (r(k, 0xa1 + side) > 0.34 || y > 2.6 || y < 0.4) continue;
            for (let i = 0; i < 3; i++) s.m.box(0x4a3322, q.x + 0.3 * (i - 1), y + 0.3, q.z, 0.2, 0.9, 1.3 - 0.3 * i);
            glows.add('lamp', [q.x, y + 0.9, q.z], 0.4, 1, r(k, 0xa3));
            glows.add('pool', [q.x, y + 0.2, q.z], 8, 0.6, r(k, 0xa3));
            for (let i = 0; i < 4; i++) glows.add('smoke', [q.x, y + 1, q.z], 1.8, 0.3, i / 4 + 0.1 * r(k, 0xa4));
            for (let i = 0; i < 4; i++) {
              const a = i * 1.7 + 6 * r(k, 0xa5);
              cast.add(
                1,
                'stand',
                [q.x + 2.1 * sin(a), y, q.z + 2.1 * cos(a)],
                (a / (2 * PI) + 0.5) % 1,
                [0, 0, 0, 0],
                (m) => person(m, r(4 * k + i, 0xa6), p.banner, false),
              );
            }
          }
        break;
      case 'volcano':
        for (let i = 0; i < 14; i++)
          glows.add('smoke', [vesuvius.x - s.center.x, vesuvius.high, vesuvius.z - s.center.z], 260, 0.62, i / 14);
        glows.add('lamp', [vesuvius.x - s.center.x, vesuvius.high + 60, vesuvius.z - s.center.z], 9, 0.5, 0.2);
        break;
    }
  // Lanterns among the masts of an eastern harbour, as on a feast night.
  if (faithOf(port.country) === 'sunni')
    for (let k = 0; k < 12; k++) {
      const q = world((k - 5.5) * 5, -5.2 + 0.3 * sin(k));
      glows.add('lamp', [q.x, 5.2 - 1.6 * sin((PI * (k % 6)) / 5), q.z], 0.13, 0.9, k / 12);
    }
}
