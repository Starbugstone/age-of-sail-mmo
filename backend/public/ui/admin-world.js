// Admin world view: draws the shared chart, polls the live player reports and the ships on
// server-approved movement plans, and replays each plan at the estimated server time.
// One poll in flight, paused while the tab is hidden, backing off after errors.
// World metres: +x east, +z north. SVG user space uses (x, -z) so north is up.

const SVG = 'http://www.w3.org/2000/svg';
const root = document.getElementById('world-root');
const svg = document.getElementById('world-map');
const roster = document.getElementById('world-roster');
const shipRoster = document.getElementById('world-ships-roster');
const stateEl = document.getElementById('world-state');
const pollMs = Number(root.dataset.pollMs) || 3000;
const userUrl = (id) => root.dataset.userUrl.replace(/0$/, String(id));
const removeUrl = (actorId) => root.dataset.removeUrl.replace(/0\/remove$/, `${actorId}/remove`);
// Ships are keyed like player markers: a captain by account id, a guest by its negated actor id
// (guests have no account, and the two ranges never meet).
// Ships are keyed by movement row; selection is by account (a guest by its negative actor id), so
// selecting a player highlights every captain the account is sailing (docs/captains.md#tabs).
const shipKey = (entry) => entry.actorId;
const selectKey = (entry) => (entry.kind === 'guest' ? -entry.actorId : entry.userId);
const shipFor = (key) => [...ships.values()].find((s) => selectKey(s.entry) === key);
const shipName = (entry) => (entry.kind === 'guest' ? `${entry.name} (guest)` : entry.name);

let region = null;
let fullView = null;
let view = null;
let selected = Number(root.dataset.focus) || null;
let lastOk = 0;
let failures = 0;
let timer = null;
let inFlight = false;
let stopped = false;
const markers = new Map();
const ships = new Map();
const layers = {};
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const KNOTS_PER_MS = 1.943844;
const TRAIL_MS = 30000;
const TRAIL_STEP_MS = 500;
const END_REASONS = { open: 'segment end', lease: 'lease end', weather: 'weather change', coast: 'coast', edge: 'chart edge' };

// --- Plan evaluation: a faithful copy of tools/sailing/trajectory-parity.mjs
// (docs/movement-sync.md#trajectory). Keep the two in step.
const TAU = 2 * Math.PI;
const wrap = (h) => ((h % TAU) + TAU) % TAU;

/** ∫0^T e^{(−a + iω)s} ds as [re, im]. */
function integral(a, w, T) {
  const cr = -a;
  const ci = w;
  if (Math.hypot(cr, ci) * T < 1e-6) return [T + (cr * T * T) / 2, (ci * T * T) / 2];
  const e = Math.exp(cr * T);
  const nr = e * Math.cos(ci * T) - 1;
  const ni = e * Math.sin(ci * T);
  const d = cr * cr + ci * ci;
  return [(nr * cr + ni * ci) / d, (ni * cr - nr * ci) / d];
}

function advance(p, leg, T) {
  const [r0, i0] = integral(0, leg.w, T);
  const [r1, i1] = integral(1 / leg.tau, leg.w, T);
  const dv = p.v - leg.vt;
  const sr = leg.vt * r0 + dv * r1;
  const si = leg.vt * i0 + dv * i1;
  const c = Math.cos(p.h);
  const s = Math.sin(p.h);
  return {
    x: p.x + leg.s * (s * sr + c * si),
    z: p.z + leg.s * (c * sr - s * si),
    h: wrap(p.h + leg.w * T),
    v: leg.vt + dv * Math.exp(-T / leg.tau),
  };
}

function evaluatePlan(plan, tMs) {
  const endMs = plan.t0 + plan.legs.reduce((sum, leg) => sum + leg.ms, 0);
  let remaining = Math.min(Math.max(tMs - plan.t0, 0), endMs - plan.t0);
  let p = { ...plan.start };
  for (const leg of plan.legs) {
    if (remaining <= 0) break;
    const ms = Math.min(remaining, leg.ms);
    p = advance(p, leg, ms / 1000);
    remaining -= ms;
  }
  return tMs >= endMs ? { ...p, v: 0, moving: false } : { ...p, moving: true };
}

// --- Server clock: offset = server time − midpoint of send and receive, taken from the
// sample with the lowest round trip among the last few. Monotonic local clock, and the
// estimate never goes backwards.
const clockSamples = [];
let clockOffset = null;
let lastServerNow = -Infinity;

function observeClock(serverTimeMs, sent, received) {
  if (!Number.isFinite(serverTimeMs)) return;
  clockSamples.push({ rtt: received - sent, offset: serverTimeMs - (sent + received) / 2 });
  if (clockSamples.length > 8) clockSamples.shift();
  clockOffset = clockSamples.reduce((best, s) => (s.rtt < best.rtt ? s : best)).offset;
}

function serverNow() {
  if (clockOffset === null) return null;
  lastServerNow = Math.max(lastServerNow, performance.now() + clockOffset);
  return lastServerNow;
}

function el(name, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (parent) parent.appendChild(node);
  return node;
}

function setState(state, text) {
  stateEl.dataset.state = state;
  stateEl.textContent = text;
}

function applyView() {
  svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  // Keep markers and labels the same size on screen at every zoom level.
  const unit = view.w / Math.max(1, svg.clientWidth);
  for (const label of svg.querySelectorAll('[data-fixed-size]')) {
    label.setAttribute('font-size', String(Number(label.dataset.fixedSize) * unit));
  }
  // Reserve label space in screen pixels. Major ports get the first choice.
  const occupied = [];
  for (const group of layers.places.querySelectorAll('.settlement')) {
    const label = group.querySelector('text');
    const x = (Number(label.getAttribute('x')) - view.x) / unit;
    const y = (Number(label.getAttribute('y')) - view.y) / unit;
    const half = label.textContent.length * 4 + 6;
    const show = x >= 0 && x <= svg.clientWidth && y >= 0 && y <= view.h / unit
      && !occupied.some(b => Math.abs(x - b.x) < half + b.half && Math.abs(y - b.y) < 20);
    label.setAttribute('visibility', show ? 'visible' : 'hidden');
    if (show) occupied.push({x, y, half});
    group.querySelector('circle').setAttribute('r', String(2 * unit));
  }
  for (const marker of markers.values()) placeMarker(marker);
  for (const ship of ships.values()) placeShip(ship);
  placeFleet();
}

function zoom(factor, cx = view.x + view.w / 2, cy = view.y + view.h / 2) {
  const w = Math.min(fullView.w * 1.5, Math.max(800, view.w * factor));
  const h = w * (view.h / view.w);
  view = { x: cx - (cx - view.x) * (w / view.w), y: cy - (cy - view.y) * (h / view.h), w, h };
  applyView();
}

function fit() {
  const rect = svg.getBoundingClientRect();
  const aspect = rect.height / Math.max(1, rect.width);
  const b = region.bounds;
  const w = b.maxX - b.minX;
  const h = b.maxZ - b.minZ;
  const vw = Math.max(w, h / aspect);
  const vh = vw * aspect;
  fullView = { x: b.minX - (vw - w) / 2, y: -b.maxZ - (vh - h) / 2, w: vw, h: vh };
  view = { ...fullView };
  applyView();
}

function centerOn(x, y) {
  view = { ...view, x: x - view.w / 2, y: y - view.h / 2 };
  applyView();
}

function label(text, x, y, size, cls, parent) {
  const t = el('text', { x, y, class: `map-label ${cls}`, 'data-fixed-size': size, 'text-anchor': 'middle' }, parent);
  t.textContent = text;
  return t;
}

function drawChart(data) {
  region = data.region;
  svg.replaceChildren();
  layers.grid = el('g', {}, svg);
  layers.land = el('g', {}, svg);
  layers.places = el('g', {}, svg);
  layers.tracks = el('g', {}, svg);
  layers.fleet = el('g', {}, svg);
  layers.players = el('g', {}, svg);
  layers.ships = el('g', {}, svg);
  const b = region.bounds;
  const grid = 100000;
  for (let gx = Math.ceil(b.minX / grid) * grid; gx <= b.maxX; gx += grid) {
    el('line', { x1: gx, x2: gx, y1: -b.maxZ, y2: -b.minZ, class: 'grid-line' }, layers.grid);
  }
  for (let gz = Math.ceil(b.minZ / grid) * grid; gz <= b.maxZ; gz += grid) {
    el('line', { x1: b.minX, x2: b.maxX, y1: -gz, y2: -gz, class: 'grid-line' }, layers.grid);
  }
  const ring = (points) => 'M' + points.map(([x, z]) => `${x},${-z}`).join('L') + 'Z';
  for (const points of data.shallows) el('path', { d: ring(points), class: 'shallow' }, layers.land);
  for (const points of data.coastlines) el('path', { d: ring(points), class: 'coast' }, layers.land);
  for (const p of region.places) label(p.name, p.pos.x, -p.pos.z, 12, 'place', layers.places);
  for (const s of region.settlements.slice().sort((a,b) => a.rank - b.rank)) {
    const g = el('g', { class: 'settlement' }, layers.places);
    el('circle', { cx: s.pos.x, cy: -s.pos.z, r: 18 }, g);
    el('circle', { cx: s.harbour.x, cy: -s.harbour.z, r: 120, class: 'harbour' }, g);
    label(s.name, s.pos.x, -s.pos.z - 40, 14, '', g);
  }
  fit();
}

function sceneLabel(sceneId) {
  const [kind, id] = sceneId.split(':');
  if (kind === 'sea') return 'At sea';
  const s = region.settlements.find((v) => v.id === id);
  return `In ${s ? s.name : id}`;
}

// Players in a port scene use town coordinates; draw them around that harbour instead.
function mapPosition(p, portIndex) {
  const [kind, id] = p.sceneId.split(':');
  if (kind === 'sea') return { x: p.x, y: -p.z, inPort: false };
  const s = region.settlements.find((v) => v.id === id);
  const angle = portIndex * 2.4;
  const r = 30 + 12 * Math.sqrt(portIndex);
  return { x: (s?.harbour.x ?? 0) + Math.cos(angle) * r, y: -(s?.harbour.z ?? 0) + Math.sin(angle) * r, inPort: true };
}

// The outer group moves (and eases between polls in CSS); the inner group only rescales on zoom.
function placeMarker(m) {
  const unit = view.w / Math.max(1, svg.clientWidth);
  m.g.style.transform = `translate(${m.x}px, ${m.y}px)`;
  m.inner.setAttribute('transform', `scale(${unit})`);
  m.hull.setAttribute('transform', `rotate(${m.heading})`);
}

function upsertMarker(p, pos) {
  let m = markers.get(p.userId);
  if (!m) {
    const g = el('g', { class: 'player' }, layers.players);
    const inner = el('g', {}, g);
    const ring = el('circle', { r: 14, class: 'ring' }, inner);
    const hull = el('path', { d: 'M0,-11 L6,7 L0,4 L-6,7 Z', class: 'hull' }, inner);
    const text = el('text', { x: 13, y: 4, class: 'map-label', 'font-size': 12 }, inner);
    const title = el('title', {}, g);
    g.addEventListener('click', () => select(p.userId, false));
    m = { g, inner, ring, hull, text, title };
    markers.set(p.userId, m);
    // Appear in place instead of sliding in from the origin.
    g.style.transition = 'none';
    requestAnimationFrame(() => requestAnimationFrame(() => (g.style.transition = '')));
  }
  Object.assign(m, { x: pos.x, y: pos.y, heading: p.headingDeg });
  m.text.textContent = p.name;
  m.title.textContent = `${p.name}: ${sceneLabel(p.sceneId)}`;
  m.g.classList.toggle('in-port', pos.inPort);
  m.g.classList.toggle('flagged', p.rejectedReports > 0);
  m.g.classList.toggle('selected', p.userId === selected);
  placeMarker(m);
}

function select(userId, center) {
  selected = userId;
  for (const [id, m] of markers) m.g.classList.toggle('selected', id === userId);
  for (const s of ships.values()) s.g.classList.toggle('selected', selectKey(s.entry) === userId);
  for (const row of document.querySelectorAll('.roster tr[data-user]')) {
    row.setAttribute('aria-selected', String(Number(row.dataset.user) === userId));
  }
  const m = shipFor(userId) ?? markers.get(userId);
  if (center && m) { followingNpc = false; centerOn(m.x, m.y); }
}

function renderRoster(players, serverTimeMs) {
  roster.replaceChildren();
  if (players.length === 0) {
    const row = roster.insertRow();
    const cell = row.insertCell();
    cell.colSpan = 3;
    cell.className = 'muted';
    cell.textContent = 'Nobody online.';
    return;
  }
  for (const p of players) {
    const row = roster.insertRow();
    row.dataset.user = String(p.userId);
    row.setAttribute('aria-selected', String(p.userId === selected));
    const name = row.insertCell();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'link';
    button.textContent = p.name;
    button.title = 'Show on the chart';
    button.addEventListener('click', () => select(p.userId, true));
    const link = document.createElement('a');
    link.href = userUrl(p.userId);
    link.textContent = 'profile';
    name.append(button, ' · ', link);
    if (p.rejectedReports > 0) {
      const badge = document.createElement('span');
      badge.className = 'badge bad';
      badge.textContent = `${p.rejectedReports} rejected`;
      name.append(' ', badge);
    }
    const where = row.insertCell();
    const speed = p.speedKn === null ? '' : `, ${p.speedKn.toFixed(1)} kn`;
    where.textContent = p.sceneId.startsWith('sea:')
      ? `At sea, ${Math.round(p.headingDeg)}°${speed}`
      : sceneLabel(p.sceneId);
    const age = row.insertCell();
    age.className = 'num';
    age.textContent = `${Math.max(0, Math.round((serverTimeMs - p.reportedAtMs) / 1000))} s ago`;
  }
}

// --- Ships on server plans ------------------------------------------------------------

function validPlan(plan) {
  return plan && Number.isFinite(plan.t0) && Array.isArray(plan.legs) && plan.start
    && plan.legs.every((l) => Number.isFinite(l.ms) && l.ms >= 0 && l.tau > 0);
}

const planKey = (plan) => `${plan.epoch}:${plan.rev}:${plan.t0}`;
const planEndMs = (plan) => plan.t0 + plan.legs.reduce((sum, leg) => sum + leg.ms, 0);
const endReason = (plan) => END_REASONS[plan.end] ?? String(plan.end ?? 'unknown');
const points = (list) => list.map((p) => `${p.x.toFixed(1)},${(-p.z).toFixed(1)}`).join(' ');

// The whole planned path, sampled at most 120 times; drawn dashed under the ship.
function coursePoints(plan) {
  const end = planEndMs(plan);
  const step = Math.max(250, (end - plan.t0) / 120);
  const list = [];
  for (let t = plan.t0; t < end; t += step) list.push(evaluatePlan(plan, t));
  list.push(evaluatePlan(plan, end));
  return points(list);
}

function placeShip(s) {
  const unit = view.w / Math.max(1, svg.clientWidth);
  s.g.setAttribute('transform', `translate(${s.x} ${s.y})`);
  s.inner.setAttribute('transform', `scale(${unit})`);
  s.hull.setAttribute('transform', `rotate(${s.heading})`);
}

function upsertShip(entry) {
  const key = shipKey(entry);
  let s = ships.get(key);
  if (!s) {
    const trail = el('polyline', { class: 'ship-trail' }, layers.tracks);
    const course = el('polyline', { class: 'ship-course' }, layers.tracks);
    const g = el('g', { class: 'ship' }, layers.ships);
    const inner = el('g', {}, g);
    el('circle', { r: 15, class: 'ring' }, inner);
    const hull = el('g', {}, inner);
    el('line', { x1: 0, y1: -12, x2: 0, y2: -24, class: 'bow' }, hull);
    el('path', { d: 'M0,-12 L5,-4 L5,9 L-5,9 L-5,-4 Z', class: 'hull' }, hull);
    const text = el('text', { x: 14, y: 4, class: 'map-label', 'font-size': 12 }, inner);
    const title = el('title', {}, g);
    g.addEventListener('click', () => select(selectKey(s.entry), false));
    s = { g, inner, hull, text, title, trail, course, track: [], key: null, x: 0, y: 0, heading: 0, pose: null, row: null, label: null };
    ships.set(key, s);
  }
  s.g.classList.toggle('guest', entry.kind === 'guest');
  s.entry = entry;
  if (s.key !== planKey(entry.plan)) {
    s.key = planKey(entry.plan);
    s.plan = entry.plan;
    s.endMs = planEndMs(entry.plan);
    s.course.setAttribute('points', coursePoints(entry.plan));
  }
  s.title.textContent = `${shipName(entry)}: ${entry.hullId}, plan ${entry.plan.epoch}.${entry.plan.rev}, ends at ${endReason(entry.plan)}`;
  s.g.classList.toggle('selected', selectKey(entry) === selected);
}

function removeShip(id, s) {
  s.g.remove();
  s.trail.remove();
  s.course.remove();
  ships.delete(id);
}

function shipCourseText(s) {
  if (!s.pose) return '';
  if (!s.pose.moving) return 'Stopped';
  return `${Math.round((s.pose.h * 180) / Math.PI)}°, ${(s.pose.v * KNOTS_PER_MS).toFixed(1)} kn`;
}

function shipPlanText(s, now) {
  const reason = endReason(s.plan);
  if (now >= s.endMs) return `Ended: ${reason}`;
  return `Ends in ${Math.ceil((s.endMs - now) / 1000)} s: ${reason}`;
}

// Evaluate every plan at server time `now`, move the markers and extend the wakes.
function drawShips(now) {
  for (const s of ships.values()) {
    const pose = evaluatePlan(s.plan, now);
    const wasMoving = s.pose ? s.pose.moving : null;
    s.pose = pose;
    s.x = pose.x;
    s.y = -pose.z;
    s.heading = (pose.h * 180) / Math.PI;
    placeShip(s);
    const last = s.track[s.track.length - 1];
    if (!last || now - last.t >= TRAIL_STEP_MS || now < last.t) {
      s.track.push({ t: now, x: pose.x, z: pose.z });
      while (s.track.length > 1 && now - s.track[0].t > TRAIL_MS) s.track.shift();
    }
    s.trail.setAttribute('points', points([...s.track, pose]));
    if (wasMoving !== pose.moving) {
      s.g.classList.toggle('stopped', !pose.moving);
      s.text.textContent = pose.moving ? shipName(s.entry) : `${shipName(s.entry)} · stopped (${endReason(s.plan)})`;
    }
  }
}

let lastRosterRefresh = -Infinity;
function refreshShipRows(now) {
  lastRosterRefresh = now;
  for (const s of ships.values()) {
    if (!s.row) continue;
    s.row.course.textContent = shipCourseText(s);
    s.row.plan.textContent = shipPlanText(s, now);
  }
}

function renderShipRoster(now) {
  shipRoster.replaceChildren();
  if (ships.size === 0) {
    const cell = shipRoster.insertRow().insertCell();
    cell.colSpan = 3;
    cell.className = 'muted';
    cell.textContent = 'No player ships at sea.';
    return;
  }
  for (const s of ships.values()) {
    const key = selectKey(s.entry);
    const row = shipRoster.insertRow();
    row.dataset.user = String(key);
    row.setAttribute('aria-selected', String(key === selected));
    const name = row.insertCell();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'link';
    button.textContent = s.entry.name;
    button.title = 'Show on the chart';
    button.addEventListener('click', () => select(key, true));
    if (s.entry.kind === 'guest') {
      const badge = document.createElement('span');
      badge.className = 'badge info';
      badge.textContent = 'Guest';
      name.append(button, ' ', badge, removeGuestForm(s.entry));
    } else {
      const link = document.createElement('a');
      link.href = userUrl(s.entry.userId);
      link.textContent = 'profile';
      name.append(button, ' · ', link);
    }
    const course = row.insertCell();
    const plan = row.insertCell();
    plan.title = `Lease until ${new Date(s.entry.leaseUntilMs).toISOString().slice(11, 19)} UTC`;
    s.row = { course, plan };
  }
  refreshShipRows(now);
}

// A plain form: the server checks the CSRF token, audits the removal and redirects back here.
function removeGuestForm(entry) {
  const form = document.createElement('form');
  form.method = 'post';
  form.action = removeUrl(entry.actorId);
  form.className = 'remove-guest';
  const token = document.createElement('input');
  token.type = 'hidden';
  token.name = '_token';
  token.value = root.dataset.removeToken;
  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'link';
  submit.textContent = 'Remove ship';
  submit.setAttribute('aria-label', `Remove ${entry.name} (guest) from the shared sea`);
  form.append(token, submit);
  form.addEventListener('submit', (event) => {
    if (!window.confirm(`Remove ${entry.name} from the shared sea? Their guest voyage ends.`)) event.preventDefault();
  });
  return form;
}

function renderShips(data) {
  const seen = new Set();
  for (const entry of data.ships) {
    if (!validPlan(entry.plan)) continue;
    upsertShip(entry);
    seen.add(shipKey(entry));
  }
  for (const [id, s] of ships) if (!seen.has(id)) removeShip(id, s);
  document.getElementById('world-ships').textContent = String(ships.size);
  const now = serverNow() ?? data.serverTimeMs;
  drawShips(now);
  renderShipRoster(now);
  requestFrame();
}

// One animation frame per display refresh while ships are listed, unless the reader asked
// for reduced motion: then positions update once per poll.
let frameRequested = false;
function requestFrame() {
  if (frameRequested || reducedMotion.matches || ships.size === 0) return;
  frameRequested = true;
  requestAnimationFrame(frame);
}

function frame() {
  frameRequested = false;
  const now = serverNow();
  if (now === null) return;
  drawShips(now);
  if (now - lastRosterRefresh >= 1000 || now < lastRosterRefresh) refreshShipRows(now);
  requestFrame();
}

// --- Player reports (client-reported presence) ------------------------------------------

function render(data) {
  const seen = new Set();
  const portCounts = {};
  let atSea = 0;
  for (const p of data.players) {
    const index = (portCounts[p.sceneId] = (portCounts[p.sceneId] ?? -1) + 1);
    const pos = mapPosition(p, index);
    if (!pos.inPort) atSea++;
    upsertMarker(p, pos);
    seen.add(p.userId);
  }
  for (const [id, m] of markers) {
    if (!seen.has(id)) {
      m.g.remove();
      markers.delete(id);
    }
  }
  document.getElementById('world-count').textContent = String(data.players.length);
  document.getElementById('world-sea').textContent = String(atSea);
  document.getElementById('world-port').textContent = String(data.players.length - atSea);
  renderRoster(data.players, data.serverTimeMs);
}

// The server samples one selected merchant route per poll. A tracked number follows reassignments.
const npcChoice = document.getElementById('npc-choice');
const npcInfo = document.getElementById('npc-info');
const npcCenter = document.getElementById('npc-center');
const npcEdit = document.getElementById('npc-edit');
let npcId = Number(root.dataset.npc);
let laneId = Number(root.dataset.lane);
let fleet = null;
let fleetView = null;
let rosterKey = '';
let followingNpc = !!npcId;

function fleetUrl() {
  const url = new URL(root.dataset.fleetUrl, location.href);
  if (npcId) url.searchParams.set('npc', npcId);
  else url.searchParams.set('lane', laneId);
  return url;
}

function trackNpc(id) {
  npcId = id;
  followingNpc = !!id;
  fleetView = null;
  const url = new URL(location.href);
  url.searchParams.set('lane', laneId);
  if (id) url.searchParams.set('npc', id);
  else url.searchParams.delete('npc');
  history.replaceState(null, '', url);
  if (fleet) renderFleet(fleet);
}

npcCenter.addEventListener('click', () => trackNpc(npcId));
npcChoice.addEventListener('change', () => trackNpc(Number(npcChoice.value)));

function placeFleet() {
  if (!fleet) return;
  const unit = view.w / Math.max(1, svg.clientWidth);
  for (const ship of fleet.ships) {
    if (ship.caption) ship.caption.setAttribute('transform', 'translate(' + ship.x + ',' + -ship.z + ') scale(' + unit + ')');
    ship.marker.setAttribute('transform', 'translate(' + ship.x + ',' + -ship.z + ') scale(' + unit + ') rotate(' + ship.heading + ')');
  }
}

function renderFleet(data) {
  document.getElementById('npc-panel').hidden = false;
  layers.fleet.replaceChildren();
  fleet = null;
  npcCenter.hidden = true;
  npcEdit.hidden = true;
  if (data.removed) {
    npcInfo.textContent = 'This ship has been removed.';
    npcChoice.replaceChildren();
    document.getElementById('npc-route').textContent = '';
    return;
  }
  fleet = data;
  laneId = data.route;
  const roster = document.getElementById('npc-roster');
  roster.href = root.dataset.roster + '?lane=' + laneId;
  roster.textContent = 'Manage route and ships';
  document.getElementById('npc-route').textContent = data.from + ' ↔ ' + data.to + ' · ' + data.ships.length + ' ships';
  const key = JSON.stringify(data.ships.map(s => [s.id,s.name]));
  if (key !== rosterKey) {
    npcChoice.replaceChildren(new Option('Whole route', '0'), ...data.ships.map(s => new Option(s.name + ' · #' + s.id, s.id)));
    rosterKey = key;
  }
  npcChoice.value = String(npcId);
  el('polyline', {class:'npc-route',points:data.line.map(([x,z]) => x + ',' + -z).join(' ')},layers.fleet);
  const target = data.ships.find(s => s.id === npcId);
  for (const ship of data.ships) {
    const marker = el('path', { class:'npc-marker', d:'M0,-7 L5,6 L0,4 L-5,6 Z' }, layers.fleet);
    ship.marker = marker;
    ship.caption = null;
    el('title', {}, marker).textContent = ship.name + ' → ' + ship.destination;
    marker.addEventListener('click', () => trackNpc(ship.id));
  }
  const framing = laneId + '/' + npcId;
  const aspect = view.h / view.w;
  if (target) {
    npcInfo.textContent = target.name + ' → ' + target.destination + ' · ' + (target.knots ? target.knots.toFixed(1) + ' kn · ' + Math.round(target.heading) % 360 + '°' : 'At quay');
    npcEdit.href = root.dataset.edit + '?id=' + target.id;
    npcCenter.hidden = false;
    npcEdit.hidden = false;
    target.marker.classList.add('selected');
    layers.fleet.append(target.marker);
    target.caption = el('g', { 'pointer-events': 'none' }, layers.fleet);
    el('circle', { r: 13, fill: 'none', stroke: 'var(--focus)', 'stroke-width': 2 }, target.caption);
    el('text', { x: 17, y: 4, class: 'map-label', 'font-size': 14 }, target.caption).textContent = target.name;

    if (framing !== fleetView) view = {...view, w: 8000, h: 8000 * aspect};
    if (followingNpc) centerOn(target.x,-target.z);
  } else {
    npcInfo.textContent = 'Choose a ship to follow its position.';
    if (framing !== fleetView) {
      const xs = data.line.map(p => p[0]), zs = data.line.map(p => p[1]);
      const w = Math.max(1000, Math.max(...xs) - Math.min(...xs), (Math.max(...zs) - Math.min(...zs)) / aspect) * 1.25;
      view = {...view,w,h:w * aspect};
      centerOn((Math.min(...xs)+Math.max(...xs))/2, -(Math.min(...zs)+Math.max(...zs))/2);
    }
  }
  fleetView = framing;
  placeFleet();
}

function schedule(delay) {
  clearTimeout(timer);
  if (!stopped && !document.hidden) timer = setTimeout(poll, delay);
}

class SignedOut extends Error {}

async function fetchJson(url) {
  const sent = performance.now();
  const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
  const received = performance.now();
  if (response.status === 401 || response.status === 403 || response.redirected) throw new SignedOut();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  observeClock(data.serverTimeMs, sent, received);
  return data;
}

async function poll() {
  if (inFlight || stopped) return;
  inFlight = true;
  try {
    const requested = npcId || laneId >= 0 ? fleetUrl().href : null;
    const [players, shipList, merchants] = await Promise.allSettled([
      fetchJson(root.dataset.playersUrl), fetchJson(root.dataset.shipsUrl), requested ? fetchJson(requested) : null,
    ]);
    if ([players, shipList, merchants].some((r) => r.status === 'rejected' && r.reason instanceof SignedOut)) {
      stopped = true;
      setState('stale', 'Signed out. Reload the page to sign in again.');
      return;
    }
    if (players.status === 'fulfilled') render(players.value);
    if (shipList.status === 'fulfilled') renderShips(shipList.value);
    if (players.status === 'rejected' || shipList.status === 'rejected') {
      failures++;
      if (players.status === 'fulfilled') setState('stale', 'Ship plans unavailable, retrying…');
      else if (shipList.status === 'fulfilled') setState('stale', 'Player reports unavailable, retrying…');
      else if (Date.now() - lastOk > pollMs * 2) setState('stale', 'Connection lost, retrying…');
      return;
    }
    if (merchants.status === 'rejected') {
      failures++;
      setState('stale', 'Merchant positions unavailable, retrying…');
      return;
    }
    if (requested && requested === fleetUrl().href) renderFleet(merchants.value);
    failures = 0;
    lastOk = Date.now();
    const truncated = [];
    if (players.value.truncated) truncated.push(`the first ${players.value.players.length} players`);
    if (shipList.value.truncated) truncated.push(`the first ${shipList.value.ships.length} ships`);
    if (truncated.length > 0) setState('stale', `Showing ${truncated.join(' and ')} only.`);
    else setState('live', `Live · updated ${new Date(players.value.serverTimeMs).toISOString().slice(11, 19)} UTC`);
    if (selected && (markers.has(selected) || shipFor(selected)) && root.dataset.focus) {
      select(selected, true);
      delete root.dataset.focus;
    }
  } catch {
    failures++;
    setState('stale', 'The world view could not be updated, retrying…');
  } finally {
    inFlight = false;
    const backoff = failures === 0 ? pollMs : Math.min(30000, pollMs * 2 ** failures);
    schedule(backoff + Math.random() * 400);
  }
}

function setupInteraction() {
  document.getElementById('zoom-in').addEventListener('click', () => zoom(0.6));
  document.getElementById('zoom-out').addEventListener('click', () => zoom(1 / 0.6));
  document.getElementById('zoom-reset').addEventListener('click', () => { followingNpc = false; fit(); });
  svg.addEventListener('wheel', (event) => {
    event.preventDefault();
    const rect = svg.getBoundingClientRect();
    const cx = view.x + ((event.clientX - rect.left) / rect.width) * view.w;
    const cy = view.y + ((event.clientY - rect.top) / rect.height) * view.h;
    zoom(event.deltaY < 0 ? 0.8 : 1.25, cx, cy);
  }, { passive: false });
  let drag = null;
  svg.addEventListener('pointerdown', (event) => {
    if (event.target.closest('.npc-marker')) return;
    drag = { x: event.clientX, y: event.clientY, view: { ...view } };
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('dragging');
  });
  svg.addEventListener('pointermove', (event) => {
    if (!drag) return;
    followingNpc = false;
    const scale = view.w / svg.getBoundingClientRect().width;
    view = { ...drag.view, x: drag.view.x - (event.clientX - drag.x) * scale, y: drag.view.y - (event.clientY - drag.y) * scale };
    applyView();
  });
  const end = () => {
    drag = null;
    svg.classList.remove('dragging');
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  window.addEventListener('resize', () => region && applyView());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(timer);
    else schedule(0);
  });
  reducedMotion.addEventListener('change', requestFrame);
}

async function start() {
  try {
    const response = await fetch(root.dataset.mapUrl, { credentials: 'same-origin' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    drawChart(await response.json());
  } catch {
    setState('stale', 'The chart could not be loaded. Reload the page.');
    return;
  }
  setupInteraction();
  setState('loading', 'Waiting for the first update…');
  poll();
}

start();
