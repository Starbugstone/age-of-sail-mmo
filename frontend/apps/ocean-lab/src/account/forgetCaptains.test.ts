import { describe, expect, it } from 'vitest';
import { forgetCaptains, type CacheStorage } from './forgetCaptains';

function memory(entries: Record<string, string>): CacheStorage & { readonly data: Map<string, string> } {
  const data = new Map(Object.entries(entries));
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    removeItem: (key: string) => void data.delete(key),
  };
}

describe('forgetCaptains', () => {
  it("removes the retired client's captain and voyage caches and nothing else", () => {
    const s = memory({
      'aos.online.captain.v1.7': '{}',
      'aos.online.voyage.v1.7': '{}',
      'aos.online.captain.v1.8': '{}',
      'aos.tradeLab.v1': '{"wallet":1}',
      'aos.online.demoNotice.v1': '1',
    });
    forgetCaptains(s);
    expect([...s.data.keys()]).toEqual(['aos.tradeLab.v1', 'aos.online.demoNotice.v1']);
  });

  it('tolerates missing or failing storage', () => {
    expect(() => forgetCaptains(null)).not.toThrow();
    const broken: CacheStorage = {
      get length(): number {
        throw new Error('blocked');
      },
      key: () => null,
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => forgetCaptains(broken)).not.toThrow();
  });
});
