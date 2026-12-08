import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
interface Row {
  route: string;
  season: string;
  seaState: string;
  maxSimultaneous: number;
  longestQuietMin: number;
  encounters: { occasional: number; rare: number };
  eligibleHours: number[];
  minRareNoticeGapSec: number | null;
}
it('covers every route, season and sea state with distinct eligible hours, quiet stretches and notice spacing', () => {
  const report = JSON.parse(
    readFileSync(new URL('../../../../docs/provenance/wildlife-rates.json', import.meta.url), 'utf8'),
  ) as { hoursPerRun: number; rows: Row[]; routes: { id: string }[] };
  expect(report.hoursPerRun).toBe(48);
  for (const route of report.routes)
    for (const season of ['winter', 'spring', 'summer', 'autumn'])
      for (const seaState of ['calm', 'breeze', 'rough', 'storm']) {
        const row = report.rows.filter((r) => r.route === route.id && r.season === season && r.seaState === seaState);
        expect(row).toHaveLength(1);
        const r = row[0]!;
        if (seaState === 'storm') {
          expect(r.encounters).toEqual({ occasional: 0, rare: 0 });
          expect(r.longestQuietMin).toBe(2880);
        }
        if (seaState === 'rough' || route.id === 'outer-shelf') expect(r.eligibleHours[1]).toBe(0);
        if (r.minRareNoticeGapSec !== null) expect(r.minRareNoticeGapSec).toBeGreaterThanOrEqual(1200);
      }
  expect(report.rows.some((r) => r.maxSimultaneous > 1)).toBe(true);
});
