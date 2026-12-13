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

test('harbours: a laden brig turns away from the Velastra jetty without riding up onto the deck', async ({ page }) => {
  // The aft keel probe passes under the jetty as the hull heels, while the
  // horizontal footprint still clears it. Reproduce the gust and wave phase.
  await openLab(page, {
    paused: 1,
    quality: 'medium',
    sea: 'breeze',
    windFrom: 0,
    windKn: (8 * 3600) / 1852,
    t: 37 - 1 / 30,
    load: 1,
    sails: 'furled',
    x: 125,
    z: -52,
    heading: 90,
  });
  const result = await page.evaluate(() => {
    const c = (window as unknown as { __aosLab: LabHook }).__aosLab.control;
    if (!c.dock('velastra').ok) throw Error('Could not take the berth');
    c.step(3);
    if (!c.undock().ok) throw Error('Could not cast off');
    c.setHelm({ rudder: 1, sails: 'reefed' });
    c.step(3);
    let previous = c.inspect().ship.heaveM;
    let largestRise = 0;
    for (let i = 90; i < 130; i++) {
      if (i === 100) c.setHelm({ rudder: 0 });
      if (c.step(1 / 30).grounded) throw Error('Grounded on departure');
      const height = c.inspect().ship.heaveM;
      largestRise = Math.max(largestRise, height - previous);
      previous = height;
    }
    return { largestRise, ...c.pose() };
  });
  expect(result.headingDeg).toBeGreaterThan(95);
  expect(result.speedKn).toBeGreaterThan(2);
  expect(result.largestRise).toBeLessThan(0.1);
});

test('harbours: the laden brig clears the end of the Torre Grigia jetty under autopilot', async ({ page }) => {
  // Four forecast cycles plus 150 s puts the paused pilot on the same decision
  // tick as a live 60 Hz departure that clipped the corner at 15.27 s.
  await openLab(page, {
    paused: 1,
    t: 4470,
    load: 1,
    hull: 'hero-merchant',
    quality: 'low',
    x: 2028,
    z: -1395,
    events: 'fixture',
  });
  const result = await page.evaluate(() => {
    const s = (window as unknown as { __aosLab: LabHook }).__aosLab;
    const c = s.control;
    if (!c.dock('torre-grigia').ok) throw Error('Could not take the berth');
    c.setRoute([
      { x: 2111, z: -1515 },
      { x: 900, z: -550 },
      { x: -175, z: -835 },
    ]);
    if (!c.undock().ok) throw Error('Could not cast off');
    const ship = c.step(25);
    // The single tick of contact can be over by the end of the step.
    return { ship, contact: s.lastContact };
  });
  expect(result.contact).toBeNull();
  expect(result.ship.grounded).toBe(false);
  expect(result.ship.z).toBeLessThan(-1415);
});

test('harbours: striking the Velastra jetty in deep water reports hull contact', async ({ page }) => {
  await openLab(page, { paused: 1, quality: 'low', sails: 'furled', sea: 'calm', load: 1, events: 'fixture' });
  const result = await page.evaluate(() => {
    const s = (window as unknown as { __aosLab: LabHook }).__aosLab;
    s.control.setPose({ x: 125, z: 33.2, headingDeg: 0, speedKn: 3 });
    const pose = s.control.step(1 / 30);
    return { grounded: pose.grounded, clearance: s.ship.clearanceM, kind: s.lastContact?.kind };
  });
  expect(result.kind).toBe('scrape');
  expect(result.grounded).toBe(false);
  expect(result.clearance).toBeGreaterThan(6);
  const hud = page.getByRole('region', { name: 'Exploration and waypoint' });
  await expect(hud.getByText('Hull against the jetty')).toBeVisible();
  await expect(hud.getByText('Keel scraping in shallow water')).toHaveCount(0);
  await lab(page, 'step', 4.1);
  await expect(hud.getByText('Hull against the jetty')).toHaveCount(0);
});

test('harbours: dropping anchor in a turn carries the swing without speeding up', async ({ page }) => {
  await openLab(page, {
    paused: 1,
    quality: 'medium',
    sea: 'breeze',
    windFrom: 0,
    windKn: (10 * 3600) / 1852,
    load: 1,
    events: 'fixture',
  });
  const { before, after, phase, settled } = await page.evaluate(() => {
    const c = (window as unknown as { __aosLab: LabHook }).__aosLab.control;
    c.setPose({ x: -30, z: -180, headingDeg: 90, speedKn: 11.2 });
    c.setHelm({ sails: 'full', rudder: 1 });
    c.step(18 / 30);
    c.setHelm({ sails: 'reefed' });
    c.step(26 / 30);
    // Chart travel includes the demo distance scale. Indicated speed alone
    // missed a threefold acceleration on the first tick of anchor setting.
    const tick = () => {
      const a = c.pose();
      const b = c.step(1 / 30);
      return { speed: 30 * Math.hypot(b.x - a.x, b.z - a.z), yaw: 30 * (b.headingDeg - a.headingDeg) };
    };
    const before = tick();
    c.setAnchor(true);
    const after = tick();
    const phase = c.inspect().ship.anchor;
    c.step(6);
    return { before, after, phase, settled: c.inspect().ship.anchor };
  });
  expect(phase).toBe('setting');
  expect(before.yaw).toBeGreaterThan(10);
  expect(Math.abs(after.yaw - before.yaw)).toBeLessThan(1);
  expect(after.speed).toBeLessThanOrEqual(before.speed);
  expect(after.speed).toBeGreaterThan(0.95 * before.speed);
  expect(settled).toBe('holding');
});

test('harbours: a fast coaster brakes before the cable goes taut', async ({ page }) => {
  await openLab(page, {
    paused: 1,
    hull: 'lateen-coaster',
    quality: 'medium',
    load: 0,
    sea: 'breeze',
    sails: 'full',
    windFrom: 0,
    windKn: (10 * 3600) / 1852,
    events: 'fixture',
  });
  const result = await page.evaluate(() => {
    const c = (window as unknown as { __aosLab: LabHook }).__aosLab.control;
    // At 7.9 m/s the empty coaster used to lose 5.645 m/s in a single
    // tick as it struck the limit of its 32 m swinging circle.
    c.setPose({ x: -30, z: -180, headingDeg: 90, speedKn: (7.9 * 3600) / 1852 });
    const launch = c.step(2 / 30);
    const bowX = launch.x + 8; // Half the coaster's length, heading due east.
    c.setAnchor(true);
    let previous = launch;
    let largestLoss = 0;
    let farthest = 0;
    for (let i = 0; i < 150; i++) {
      const current = c.step(1 / 30);
      largestLoss = Math.max(largestLoss, ((previous.speedKn - current.speedKn) * 1852) / 3600);
      farthest = Math.max(farthest, Math.hypot(current.x - bowX, current.z - launch.z));
      previous = current;
    }
    return { largestLoss, farthest, phase: c.inspect().ship.anchor, entry: launch.speedKn };
  });
  expect(result.entry).toBeGreaterThan(15);
  expect(result.largestLoss).toBeLessThan(0.3);
  expect(result.farthest).toBeGreaterThan(29);
  expect(result.farthest).toBeLessThanOrEqual(32.001);
  expect(result.phase).toBe('holding');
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
