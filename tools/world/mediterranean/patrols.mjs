// Circle clear of every merchant leg, including approaches shared by several routes.
function clearOfLane({ x, z }, line, buffer) {
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1],
      [bx, bz] = line[i];
    const dx = bx - ax,
      dz = bz - az;
    if (!dx && !dz) continue;
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)),
    );
    if (Math.hypot(x - ax - t * dx, z - az - t * dz) <= buffer) return false;
  }
  return true;
}

export function assignPatrols(routes, tiles, coast, inChart, patrolRoutes) {
  function station(line, time, seed) {
    const i = line.findIndex((p) => p[2] >= time);
    const [ax, az, start] = line[i - 1],
      [bx, bz, end] = line[i];
    const f = (time - start) / (end - start);
    const x = ax + (bx - ax) * f,
      z = az + (bz - az) * f;
    const cross =
      Math.atan2(bz - az, bx - ax) + Math.PI / 2 + (seed % 2) * Math.PI;
    const near = new Set();
    for (let u = -1; u <= 1; u++)
      for (let v = -1; v <= 1; v++)
        for (const id of tiles[
          Math.floor(x / 5000) + u + "," + (Math.floor(z / 5000) + v)
        ] ?? [])
          near.add(routes[id].line);
    for (const radius of [160, 90, 50]) {
      for (let d = radius + 150; d <= 2400; d += 120) {
        for (let k = 0; k < 24; k++) {
          const angle =
            cross + (k % 2) * Math.PI + (Math.floor(k / 2) * Math.PI) / 12;
          const p = {
            x: Math.round(x + d * Math.cos(angle)),
            z: Math.round(z + d * Math.sin(angle)),
          };
          if (
            !inChart(p.x - radius, p.z - radius) ||
            !inChart(p.x + radius, p.z + radius)
          )
            continue;
          if (!coast.clearLeg(p, p, radius + 32)) continue;
          if (
            Array.from(near).every((lane) => clearOfLane(p, lane, radius + 100))
          )
            return [p.x, p.z, radius];
        }
      }
    }
    throw Error("No safe patrol near " + x + "," + z);
  }

  for (const [index, route] of routes.entries()) {
    // One pirate per four registry slots. Even a short lane can receive a reassigned pirate.
    const count = patrolRoutes.includes(index)
      ? Math.floor((route.count + 1) / 4)
      : 1;
    // Keep the middle watch offshore and the outer watches near the
    // landfalls, including the Barbary ports and the Malta channel.
    const watches =
      route.tier === "trunk"
        ? [0.06, 0.5, 0.94]
        : route.tier === "regional"
          ? [0.06, 0.35, 0.65, 0.94]
          : null;
    route.patrols = Array.from({ length: count }, (_, n) =>
      station(
        route.line,
        route.line.at(-1)[2] * (watches?.[n] ?? (n + 0.5) / count),
        index + n,
      ),
    );
    // Stagger the crew rotation on neighbouring fairways.
    route.patrols.push(...route.patrols.splice(0, (index % 8) % count));
    for (const [x, z] of route.patrols) {
      const bucket = (tiles[
        Math.floor(x / 5000) + "," + Math.floor(z / 5000)
      ] ??= []);
      if (!bucket.includes(index)) bucket.push(index);
    }
  }
}
