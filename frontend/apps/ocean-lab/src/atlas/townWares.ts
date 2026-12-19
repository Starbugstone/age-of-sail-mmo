import type { Masonry } from '../port/artMesh';
import type { MarketGood } from '../port/district';
import { iron, panel, timber } from './townArchitecture';

/** The stall displays examples of a local product. Stock and prices only come from the market. */
export function wares(m: Masonry, good: MarketGood, x: number) {
  if (good === 'glass') {
    for (let i = -2; i <= 2; i++) {
      const u = x + i * 0.278;
      const z = i % 2 ? -0.62 : -0.34;
      const glass = i % 2 ? 0x318e9a : i ? 0x39739b : 0xbc512e;
      m.turn(
        glass,
        u,
        z,
        [
          [0.88, 0.104],
          [0.915, 0.04],
          [1.01, 0.025],
          [1.065, 0.105],
          [1.14, 0.122],
          [1.24, 0.095],
        ],
        9,
      );
      m.turn(
        0xf6d492,
        u,
        z,
        [
          [1.23, 0.102],
          [1.25, 0.106],
          [1.256, 0.09],
        ],
        9,
      );
      panel(m, 0xace2da, u - 0.058, 1.08, z - 0.102, 0.016, 0.082);
    }
  } else if (good === 'wine') {
    for (let i = -1; i <= 1; i++) {
      const u = x + i * 0.46;
      m.turn(
        0x714225,
        u,
        -0.48,
        [
          [0.88, 0.18],
          [1.16, 0.227],
          [1.44, 0.18],
          [1.44, 0],
        ],
        10,
      );
      for (const [y, r] of [
        [0.94, 0.201],
        [1.16, 0.233],
        [1.37, 0.201],
      ] as const)
        m.turn(
          iron,
          u,
          -0.48,
          [
            [y - 0.018, r],
            [y + 0.018, r],
          ],
          10,
        );
      m.turn(
        0xb78a58,
        u,
        -0.48,
        [
          [1.44, 0.04],
          [1.51, 0.04],
          [1.51, 0],
        ],
        7,
      );
    }
  } else if (good === 'olive-oil') {
    for (let i = -1; i <= 1; i++) {
      const u = x + i * 0.46,
        z = -0.49 + i * 0.05,
        clay = i ? 0xb76938 : 0xcd8a48;
      m.turn(
        clay,
        u,
        z,
        [
          [0.88, 0.113],
          [0.96, 0.14],
          [1.24, 0.215],
          [1.38, 0.198],
          [1.48, 0.073],
          [1.56, 0.075],
          [1.57, 0.097],
          [1.61, 0.086],
          [1.61, 0],
        ],
        10,
      );
      m.turn(
        0xb9a777,
        u,
        z,
        [
          [1.605, 0.039],
          [1.64, 0.046],
          [1.64, 0],
        ],
        8,
      );
      for (const s of [-1, 1]) {
        m.face(
          clay,
          [u + s * 0.177, 1.35, z],
          [u + s * 0.218, 1.41, z],
          [u + s * 0.142, 1.54, z],
          [u + s * 0.111, 1.51, z],
        );
        m.face(
          clay,
          [u + s * 0.111, 1.51, z],
          [u + s * 0.142, 1.54, z],
          [u + s * 0.067, 1.53, z],
          [u + s * 0.068, 1.49, z],
        );
      }
      m.turn(
        0x5b4127,
        u,
        z,
        [
          [1.23, 0.216],
          [1.25, 0.214],
        ],
        10,
      );
    }
  } else if (good === 'silk' || good === 'leather' || good === 'cotton') {
    const cloth =
      good === 'silk'
        ? [0x346789, 0x468069, 0xac3d44, 0xd4aa49]
        : good === 'cotton'
          ? [0xf8e8ce, 0xe2c799]
          : [0x925332, 0x5d3925, 0xb86c43];
    for (const s of [-1, 1]) {
      const u = x + 0.34 * s;
      for (let j = 0; j < (good === 'leather' ? 3 : 4); j++) {
        const color = cloth[(j + (s === 1 ? 1 : 0)) % cloth.length]!,
          y = 0.954 + 0.144 * j;
        m.box(color, u, y, -0.492, 0.637, 0.13, 0.588, 0.96 + j * 0.03);
        for (const dx of [-0.23, 0.23]) {
          m.box(good === 'silk' ? 0xf2c276 : 0xac8966, u + dx, y, -0.492, 0.046, 0.145, 0.602);
        }
      }
    }
  } else if (good === 'fresh-fish' || good === 'salted-fish') {
    m.box(timber, x, 0.946, -0.51, 1.42, 0.12, 0.74);
    const skin = good === 'fresh-fish' ? 0x5c8791 : 0xbd8e5c;
    for (let i = -2; i <= 2; i++) {
      const u = x + i * 0.256;
      m.face(skin, [u, 1.018, -0.81], [u - 0.113, 1.084, -0.56], [u, 1.046, -0.31], [u + 0.111, 1.084, -0.56]);
      m.face(0xcfd2bc, [u, 1.018, -0.81], [u - 0.113, 1.084, -0.56], [u, 1.13, -0.56], [u + 0.111, 1.084, -0.56]);
      m.face(skin, [u - 0.113, 1.084, -0.56], [u, 1.046, -0.31], [u + 0.111, 1.084, -0.56], [u, 1.13, -0.56]);
      m.face(skin, [u, 1.046, -0.31], [u - 0.093, 1.053, -0.165], [u, 1.03, -0.208], [u + 0.093, 1.053, -0.165]);
      m.box(iron, u - 0.025, 1.064, -0.716, 0.029, 0.026, 0.032);
    }
  } else if (good === 'timber' || good === 'cork') {
    for (let i = 0; i < 5; i++) {
      m.box(
        good === 'timber' ? 0x9a5d34 : 0xb8895b,
        x + Math.sin(i) * 0.047,
        0.929 + i * 0.084,
        -0.46,
        1.39 - i * 0.045,
        0.078,
        0.49,
        0.8 + (i % 3) * 0.131,
      );
    }
    for (const dx of [-0.4, 0.4]) m.box(0xd0a76e, x + dx, 1.094, -0.46, 0.049, 0.427, 0.506);
  } else if (good === 'soap') {
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4 - i; j++) {
        const u = x + (j - (3 - i) * 0.5) * 0.331,
          y = 0.958 + 0.161 * i;
        m.box(i % 2 ? 0xdacf99 : 0x9ea86a, u, y, -0.48, 0.319, 0.157, 0.29);
        panel(m, timber, u, y - 0.029, -0.63, 0.085, 0.054, 0.82);
      }
  } else if (good === 'coral') {
    for (let j = -1; j <= 1; j++) {
      const u = x + j * 0.451;
      m.box(0x79502c, u, 0.93, -0.42, 0.34, 0.09, 0.28);
      for (const s of [-1, 1]) {
        m.face(
          0xc74327,
          [u - 0.04, 0.97, -0.41],
          [u + 0.04, 0.97, -0.41],
          [u + s * 0.17, 1.4, -0.44],
          [u + s * 0.115, 1.4, -0.44],
        );
        m.face(
          0xe65d3d,
          [u + s * 0.068, 1.17, -0.41],
          [u + s * 0.086, 1.26, -0.41],
          [u + s * 0.232, 1.31, -0.42],
          [u + s * 0.224, 1.27, -0.42],
        );
      }
      m.box(0xd54d28, u, 1.24, -0.41, 0.054, 0.553, 0.052);
    }
  } else {
    for (const dx of [-0.36, 0.36]) {
      m.turn(
        0xcb9e66,
        x + dx,
        -0.47,
        [
          [0.88, 0.234],
          [1.01, 0.325],
          [1.24, 0.26],
          [1.31, 0.308],
          [1.32, 0.26],
        ],
        13,
      );
      m.turn(
        good === 'salt'
          ? 0xffefd7
          : good === 'grain'
            ? 0xe5b152
            : good === 'sugar'
              ? 0xffe6c6
              : good === 'dates'
                ? 0x9c552d
                : good === 'figs'
                  ? 0x805071
                  : 0xc52e19,
        x + dx,
        -0.47,
        [
          [1.25, 0.27],
          [1.35, 0.256],
          [good === 'sugar' ? 1.81 : 1.48, 0.08],
          [good === 'sugar' ? 1.82 : 1.49, 0],
        ],
        11,
      );
      m.turn(
        0xab7038,
        x + dx,
        -0.47,
        [
          [1.19, 0.285],
          [1.23, 0.284],
        ],
        13,
      );
    }
  }
}
