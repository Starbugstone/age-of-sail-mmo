import type { SkipperLook } from '@aos/contracts';
import wardrobeData from '@shared/data/captain/wardrobe.json';

export const wardrobe = wardrobeData.palette;
export type CaptainLook = {
  [K in keyof typeof wardrobe]: keyof (typeof wardrobe)[K];
} & { hat: boolean; beard: boolean; queue: boolean; female: boolean };

export const starterLook: CaptainLook = {
  skin: 'Honey',
  hair: 'Chestnut',
  coat: 'Admiralty',
  sash: 'Scarlet',
  hat: true,
  beard: true,
  queue: true,
  female: false,
};

export function readLook(value: unknown): CaptainLook {
  const look = { ...starterLook };
  if (!value || typeof value !== 'object') return look;
  for (const key of Object.keys(look) as (keyof CaptainLook)[]) {
    const entry: unknown = (value as Record<string, unknown>)[key];
    if (key === 'hat' || key === 'beard' || key === 'queue' || key === 'female') {
      if (typeof entry === 'boolean') look[key] = entry;
    } else if (typeof entry === 'string' && Object.hasOwn(wardrobe[key], entry)) {
      Object.assign(look, { [key]: entry });
    }
  }
  if (look.female && (!('beard' in value) || typeof value.beard !== 'boolean')) look.beard = false;
  return look;
}

/** Both rigs wear the same dyes. Only palette keys are kept in the voyage. */
export function resolveLook(look: CaptainLook): SkipperLook {
  return {
    skin: wardrobe.skin[look.skin],
    hair: wardrobe.hair[look.hair],
    coat: wardrobe.coat[look.coat],
    sash: wardrobe.sash[look.sash],
    hat: look.hat,
    beard: look.beard,
    queue: look.queue,
    female: look.female,
  };
}
