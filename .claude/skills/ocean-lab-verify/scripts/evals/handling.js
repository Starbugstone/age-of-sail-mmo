// Fixed-wind, deep-water trials using the running lab's production sailing step.
const { stepShip, FIXED_STEP_SEC: dt, HULLS } = await import('/@fs/app/frontend/packages/sailing-model/src/index.ts');
const knot = 1852 / 3600;
const hull = HULLS['hero-merchant'];
const windKn = Number(new URLSearchParams(location.search).get('windKn') ?? 18);
const cond = { hull, wind: { fromRad: 0, speedMs: windKn * knot }, loadFraction: 0.5, seaState: 'breeze' };
const rows = [];
for (const angle of [0, 50, 70, 90, 120, 180]) {
  const rad = angle * Math.PI / 180;
  const start = { pos: { x: 0, z: 0 }, headingRad: rad, speedMs: 0, yawRateRadS: 0, sailFill: 0, sails: 'full', grounded: false };
  let ship = start;
  const straight = { sails: 'full', rudder: 0 };
  const speeds = [];
  for (let tick = 1; tick <= 9000; tick++) {
    ship = stepShip(ship, straight, cond, dt);
    if (tick === 300 || tick === 900) speeds.push(ship.speedMs / knot);
  }
  const cruise = ship;
  const next = stepShip(cruise, straight, cond, dt);
  const groundMs = Math.hypot(next.pos.x - cruise.pos.x, next.pos.z - cruise.pos.z) / dt;
  let t80 = null;
  ship = start;
  for (let tick = 1; cruise.speedMs > 0 && tick <= 9000; tick++) {
    ship = stepShip(ship, straight, cond, dt);
    if (ship.speedMs >= 0.8 * cruise.speedMs) { t80 = tick * dt; break; }
  }
  // Turn clockwise from the settled heading. A stopped ship in irons has no cruising turn.
  let t90 = null, t180 = null, swept = 0;
  ship = cruise;
  for (let tick = 1; cruise.speedMs > 0 && tick <= 9000; tick++) {
    ship = stepShip(ship, { sails: 'full', rudder: 1 }, cond, dt);
    swept += ship.yawRateRadS * dt;
    if (t90 === null && swept >= Math.PI / 2) t90 = tick * dt;
    if (swept >= Math.PI) { t180 = tick * dt; break; }
  }
  const diameterM = t180 === null ? null :
    (ship.pos.x - cruise.pos.x) * Math.cos(rad) - (ship.pos.z - cruise.pos.z) * Math.sin(rad);
  ship = cruise;
  while (ship.speedMs / knot > 0.2) ship = stepShip(ship, { sails: 'furled', rudder: 0 }, cond, dt);
  const stop = Math.hypot(ship.pos.x - cruise.pos.x, ship.pos.z - cruise.pos.z);
  rows.push({ angle, windKn, groundMs, diameterM, kn10: speeds[0], kn30: speeds[1], cruiseKn: cruise.speedMs / knot, t80, t90, t180, stop });
}
return rows;
