import { expect, openLab, test, type LabHook } from './support/lab';

test('harbours: the loaded brig can turn at each mark and sail alongside the cross-berth', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', sea: 'calm', load: 1, sails: 'furled' });
  const trials = await page.evaluate(() => {
    const s = (window as unknown as { __aosLab: LabHook }).__aosLab,
      c = s.control;
    return c
      .region()
      .places.filter((p) => p.kind === 'port')
      .map((port) => {
        for (let deg = 0; deg < 360; deg += 5) c.setPose({ ...port.pos, headingDeg: deg });
        const velastra = port.id === 'velastra';
        const position = (side: number, inland: number) => ({
          x: port.pos.x + (velastra ? side : inland),
          z: port.pos.z + (velastra ? inland : -side),
        });
        const headingDeg = velastra ? 90 : 180;
        let minClearance = Infinity;
        for (let side = -75; side <= 0; side++) {
          c.setPose({ ...position(side, 13), headingDeg, speedKn: 3 });
          c.step(1 / 30);
          minClearance = Math.min(minClearance, s.ship.clearanceM ?? -Infinity);
          if (s.ship.scraping || s.ship.grounded) throw Error(port.name + ' approach grounded');
        }
        let jettyBlocked = false;
        try {
          c.setPose({ ...position(0, 21), headingDeg });
        } catch (e) {
          if (e instanceof RangeError) jettyBlocked = true;
          else throw e;
        }
        return { id: port.id, minClearance, jettyBlocked };
      });
  });
  expect(trials.map((t) => t.id)).toEqual(['velastra', 'torre-grigia']);
  for (const trial of trials) {
    expect(trial.minClearance).toBeGreaterThan(1);
    expect(trial.jettyBlocked).toBe(true);
  }
  console.info('Fully laden brig on the fender line', trials);
});
