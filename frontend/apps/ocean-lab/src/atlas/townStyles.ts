import type { Style } from '../port/district';

export interface Palette {
  plaster: number[];
  stone: number;
  tiles: number;
  paving: number;
  slate: number;
  shutter: number;
  banner: number;
  copper: number;
  flatRoof: number;
}

// Metres in local quay axes. The terrain worker keeps the same space clear
// for the walkable district and its terraced backdrop.
export function districtExtent(rank: number) {
  const terraces = [0, 5, 4, 3, 2][rank]!;
  const halfWidth = [0, 106, 83, 66, 50][rank]!;
  return { terraces, halfWidth, back: 34 + terraces * 14 };
}

export const styles: Record<Style, Palette> = {
  lagoon: {
    plaster: [0xd5856a, 0xede0c5, 0xe7a977, 0xcc714a, 0xe4c38e, 0xf3cdc0],
    stone: 0xf5dfc2,
    tiles: 0xae4a31,
    paving: 0xb19d87,
    slate: 0x5c655f,
    shutter: 0x204d4a,
    banner: 0xb02e2b,
    copper: 0x5e9480,
    flatRoof: 0.06,
  },
  riviera: {
    plaster: [0xe3aa64, 0xd68364, 0xf3d4a7, 0xeac187, 0xe2cbb9, 0xceb294],
    stone: 0xefdbbd,
    tiles: 0xc16640,
    paving: 0xdbc29e,
    slate: 0x847465,
    shutter: 0x476c78,
    banner: 0xb83629,
    copper: 0x638d76,
    flatRoof: 0.07,
  },
  ochre: {
    plaster: [0xc67851, 0xf5d697, 0xc98e69, 0xe8c5a2, 0xe9a455, 0xeed4b7],
    stone: 0xf3d3a7,
    tiles: 0xb5512e,
    paving: 0xd1ae85,
    slate: 0x8c644f,
    shutter: 0x415c48,
    banner: 0x9d3f29,
    copper: 0xa4553c,
    flatRoof: 0.15,
  },
  island: {
    plaster: [0xf8e9d4, 0xe4c9a1, 0xf2eee6, 0xf2d594, 0xf3e7d0, 0xd5cfb6],
    stone: 0xf1dfbf,
    tiles: 0xb45839,
    paving: 0xc8bbab,
    slate: 0x797e82,
    shutter: 0x235786,
    banner: 0x288695,
    copper: 0x3676a0,
    flatRoof: 0.51,
  },
  adriatic: {
    plaster: [0xf1d1a3, 0xd8b493, 0xe7cead, 0xd8baa1, 0xc9bea8, 0xdbc29b],
    stone: 0xe4d5ba,
    tiles: 0x9f4b35,
    paving: 0xcdbca2,
    slate: 0x80766b,
    shutter: 0x305b50,
    banner: 0x944038,
    copper: 0x54826f,
    flatRoof: 0.06,
  },
  straits: {
    plaster: [0xefd5b0, 0xd2a77a, 0xb97650, 0xe4cb90, 0xc4c5ab, 0xe4bc96],
    stone: 0xe3d2b9,
    tiles: 0x974933,
    paving: 0xbbaa8f,
    slate: 0x696052,
    shutter: 0x644337,
    banner: 0x942839,
    copper: 0x69948a,
    flatRoof: 0.26,
  },
  courtyard: {
    plaster: [0xffe6bc, 0xe4bc84, 0xf6e2cb, 0xe2b883, 0xe0cfa6, 0xe6a16e],
    stone: 0xfbe0b1,
    tiles: 0x99573e,
    paving: 0xd6ac7d,
    slate: 0x896750,
    shutter: 0x166c74,
    banner: 0xb04b24,
    copper: 0x3e8270,
    flatRoof: 0.91,
  },
};

export function localStyle(country: string): Style {
  if (['MA', 'TN', 'LY', 'EG', 'IL', 'PS', 'DZ', 'LB', 'SY'].includes(country)) return 'courtyard';
  if (['HR', 'AL', 'ME', 'SI', 'BA'].includes(country)) return 'adriatic';
  if (['GR', 'CY', 'MT'].includes(country)) return 'island';
  if (country === 'TR') return 'straits';
  if (['FR', 'MC'].includes(country)) return 'riviera';
  return 'ochre';
}
