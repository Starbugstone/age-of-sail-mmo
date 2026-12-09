import { expect, lab, openLab, test, type LabHook } from './support/lab';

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
          x: (velastra ? 125 : 2123) + (velastra ? side : inland),
          z: (velastra ? 43 : -1395) + (velastra ? inland : -side),
        });
        const headingDeg = velastra ? 90 : 180;
        let minClearance = Infinity;
        for (let side = -75; side <= 0; side++) {
          c.setPose({ ...position(side, 0), headingDeg, speedKn: 3 });
          c.step(1 / 30);
          minClearance = Math.min(minClearance, s.ship.clearanceM ?? -Infinity);
          if (s.ship.scraping || s.ship.grounded) throw Error(port.name + ' approach grounded');
        }
        let jettyBlocked = false;
        try {
          c.setPose({ ...position(0, 8), headingDeg });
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

test('harbours: anchor clear of both quays through a wind shift, take the berth and cast off under oars', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLab(page, { paused: 1, quality: 'medium', zoom: 0, sails: 'furled', windFrom: 260, windKn: 14 });
  const point = page.getByTestId('hud-point-of-sail');
  const row = page.getByRole('button', { name: 'Row', exact: true });
  for (const [id, berth] of [
    ['velastra', { x: 125, z: 43, headingDeg: 90 }],
    ['torre-grigia', { x: 2123, z: -1395, headingDeg: 180 }],
  ] as const) {
    await lab(page, 'setEnvironment', { windFromDeg: 260 });
    await lab(page, 'setPose', berth);
    await lab(page, 'setAnchor', true);
    await expect(
      page
        .getByRole('region', { name: 'Exploration and waypoint' })
        .getByText('Too close to the pier to swing at anchor. Use the charted anchorage.'),
    ).toBeVisible();
    expect((await lab(page, 'inspect')).ship.anchor).toBeNull();

    const mark = (await lab(page, 'region')).places.find((p) => p.id === id)!;
    await lab(page, 'setPose', { ...mark.pos, headingDeg: 260 });
    await lab(page, 'row', true);
    await lab(page, 'step', 1);
    await lab(page, 'setAnchor', true);
    expect((await lab(page, 'inspect')).ship.rowing.phase).toBe('shipping');
    const ride = await page.evaluate(() => {
      const s = (window as unknown as { __aosLab: LabHook }).__aosLab,
        c = s.control;
      let min = Infinity;
      for (let i = 0; i < 120; i++) {
        if (i === 60) c.setEnvironment({ windFromDeg: 90 });
        c.step(1);
        if (s.ship.grounded || s.ship.scraping || !s.ship.anchor || s.ship.rowing) throw Error('Lost free swing');
        min = Math.min(min, s.ship.clearanceM ?? -Infinity);
      }
      return min;
    });
    expect(ride).toBeGreaterThan(1);
    if (id === 'torre-grigia') {
      await lab(page, 'setAnchor', false);
      await lab(page, 'step', 4);
      await lab(page, 'setHelm', { sails: 'full', rudder: 0 });
      await expect(point).toHaveText('In irons');
      await lab(page, 'row', true);
      expect((await lab(page, 'step', 11)).speedKn).toBeGreaterThan(1.5);
      await lab(page, 'row', false);
      await lab(page, 'setHelm', { sails: 'furled' });
      await lab(page, 'step', 12);
      await lab(page, 'row', true);
      await lab(page, 'step', 1.5);
    }
    expect((await lab(page, 'dock', id)).ok).toBe(true);
    if (id === 'torre-grigia') expect((await lab(page, 'inspect')).ship.rowing.phase).toBe('shipping');
    await lab(page, 'setEnvironment', { windFromDeg: 260 });
    await lab(page, 'row', true);
    await lab(page, 'setHelm', { rudder: 1, sails: 'full' });
    expect(await lab(page, 'step', 120)).toMatchObject({ ...berth, grounded: false, speedKn: 0, sails: 'furled' });
    expect((await lab(page, 'inspect')).ship).toMatchObject({
      rowing: { phase: 'stowed', deployment: 0 },
      anchor: null,
    });
    await expect(row).toBeDisabled();
    await page.getByRole('button', { name: 'Undock', exact: true }).click();
    await lab(page, 'setHelm', { rudder: 0 });
    await row.click();
    await expect(point).toHaveText('Running out sweeps…');
    await lab(page, 'step', 2);
    expect((await lab(page, 'inspect')).ship.rowing).toMatchObject({ phase: 'running-out' });
    await row.click();
    await expect(point).toHaveText('Shipping sweeps…');
    await lab(page, 'step', 1);
    await row.click();
    await lab(page, 'step', 5);
    await expect(point).toHaveText('Under oars');
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    const ahead = await lab(page, 'step', 9);
    expect(ahead.speedKn).toBeGreaterThan(1.5);
    await lab(page, 'nextFrames', 1);
    expect((await lab(page, 'inspect')).ship.crew.activities).toContain('rowing');
    await lab(page, 'setHelm', { rudder: 1 });
    const turn = await lab(page, 'step', 10);
    expect(turn.headingDeg - berth.headingDeg).toBeGreaterThan(50);
    expect(turn.grounded).toBe(false);
    await lab(page, 'setHelm', { rudder: 0 });
    await page.keyboard.press('o');
    await expect(point).toHaveText('Shipping sweeps…');
    await expect(row).toHaveAttribute('aria-pressed', 'false');
    await lab(page, 'step', 4.5);
    expect((await lab(page, 'inspect')).ship.rowing.phase).toBe('stowed');
    await lab(page, 'setHelm', { sails: 'full', rudder: 0 });
    // Torre's starboard turn heads into the wind. Bear away before making sail.
    if (id === 'torre-grigia') {
      await lab(page, 'row', true);
      await lab(page, 'setHelm', { rudder: 1 });
      const bearing = await page.evaluate(() => {
        const c = (window as unknown as { __aosLab: LabHook }).__aosLab.control;
        let heading = c.pose().headingDeg;
        for (let second = 0; second < 25 && heading < 325; second++) heading = c.step(1).headingDeg;
        return heading;
      });
      expect(bearing).toBeGreaterThanOrEqual(325);
      await lab(page, 'row', false);
      await lab(page, 'setHelm', { rudder: 0 });
    }
    const sailing = await lab(page, 'step', 12);
    expect(sailing.speedKn).toBeGreaterThan(3);
    expect(sailing.grounded).toBe(false);
  }
});
