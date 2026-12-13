import type { SkipperLook } from '@aos/contracts';

export const wardrobe = {
  skin: { Porcelain: '#ffcfad', Honey: '#dea071', Bronze: '#bc7850', Umber: '#8f513b', Ebony: '#57322c' },
  hair: { Ink: '#291c22', Chestnut: '#603827', Auburn: '#a54e2b', Wheat: '#e5b874', Silver: '#d3cec1' },
  coat: { Admiralty: '#21476b', Juniper: '#26655d', Bordeaux: '#882f41', Ochre: '#b57837', Charcoal: '#393945' },
  sash: { Scarlet: '#d84830', Gold: '#f2b34e', Azure: '#3493ac', Violet: '#845075', Linen: '#f6ebcb' },
};
export type CaptainLook = {
  [K in keyof typeof wardrobe]: keyof (typeof wardrobe)[K];
} & { hat: boolean; beard: boolean; queue: boolean };

export const starterLook: CaptainLook = {
  skin: 'Honey',
  hair: 'Chestnut',
  coat: 'Admiralty',
  sash: 'Scarlet',
  hat: true,
  beard: true,
  queue: true,
};

export function readLook(value: unknown): CaptainLook {
  const look = { ...starterLook };
  if (!value || typeof value !== 'object') return look;
  for (const key of Object.keys(look) as (keyof CaptainLook)[]) {
    const entry: unknown = (value as Record<string, unknown>)[key];
    if (key === 'hat' || key === 'beard' || key === 'queue') {
      if (typeof entry === 'boolean') look[key] = entry;
    } else if (typeof entry === 'string' && Object.hasOwn(wardrobe[key], entry)) {
      Object.assign(look, { [key]: entry });
    }
  }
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
  };
}
