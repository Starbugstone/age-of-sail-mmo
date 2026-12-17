// Admin fleet chart: draws every merchant route by how many ships it carries, and the live ships
// of one selected route. Only that route's positions feed is polled: one request in flight,
// paused while the tab is hidden, backing off after errors. Markers ease between polls in CSS.
// World metres: +x east, +z north. SVG user space uses (x, -z) so north is up.

const SVG = 'http://www.w3.org/2000/svg';
const root = document.getElementById('fleet-root');
const svg = document.getElementById('fleet-map');
const stateEl = document.getElementById('fleet-state');
const panel = document.getElementById('fleet-route');
const laneSelect = document.getElementById('lane');
const pollMs = Number(root.dataset.pollMs) || 3000;
const BUCKETS = [[0, 'w0'], [36, 'w1'], [72, 'w2'], [127, 'w3'], [Infinity, 'w4']];

let region = null;
let fullView = null;
let view = null;
const layers = {};
const lanes = new Map();
let laneId = Number(root.dataset.lane);
let npcId = Number(root.dataset.npc) || 0;
let following = npcId > 0;
let reframe = laneId >= 0 ? (npcId ? 'ship' : 'route') : null;
let fleet = null;
let shipKey = '';
const markers = new Map();
const rows = new Map();
let timer = null;
let inFlight = false;
let stopped = false;
let failures = 0;
let request = 0;

class SignedOut extends Error {}

function el(name, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (parent) parent.appendChild(node);
  return node;
}

function html(name, attrs = {}, text = null, parent = null) {
  const node = document.createElement(name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== null) node.textContent = text;
  if (parent) parent.appendChild(node);
  return node;
}

function setState(state, text) {
  stateEl.dataset.state = state;
  stateEl.textContent = text;
}

async function fetchJson(url) {
  const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
  if (response.status === 401 || response.status === 403 || response.redirected) throw new SignedOut();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

const url = (base, params) => base + '?' + new URLSearchParams(params);
const words = (id) => id.replaceAll('-', ' ');
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const unit = () => view.w / Math.max(1, svg.clientWidth);

// --- View: zoom, pan and fixed-size labels.

function applyView() {
  svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  const u = unit();
  for (const label of svg.querySelectorAll('[data-fixed-size]')) {
    label.setAttribute('font-size', String(Number(label.dataset.fixedSize) * u));
  }
  // Reserve label space in screen pixels. Major ports get the first choice.
  const occupied = [];
  for (const group of layers.places.querySelectorAll('.settlement')) {
    const label = group.querySelector('text');
    const x = (Number(label.getAttribute('x')) - view.x) / u;
    const y = (Number(label.getAttribute('y')) - view.y) / u;
    const half = label.textContent.length * 4 + 6;
    const show = x >= 0 && x <= svg.clientWidth && y >= 0 && y <= view.h / u
      && !occupied.some((b) => Math.abs(x - b.x) < half + b.half && Math.abs(y - b.y) < 20);
    label.setAttribute('visibility', show ? 'visible' : 'hidden');
    if (show) occupied.push({ x, y, half });
    group.querySelector('circle').setAttribute('r', String(1.5 * u));
  }
  for (const m of markers.values()) placeMarker(m);
}

function zoom(factor, cx = view.x + view.w / 2, cy = view.y + view.h / 2) {
  const w = Math.min(fullView.w * 1.5, Math.max(800, view.w * factor));
  const h = w * (view.h / view.w);
  view = { x: cx - (cx - view.x) * (w / view.w), y: cy - (cy - view.y) * (h / view.h), w, h };
  applyView();
}

function aspect() {
  const rect = svg.getBoundingClientRect();
  return rect.height / Math.max(1, rect.width);
}

/** Show a box of world x and SVG y with a margin, keeping the chart's aspect. */
function frame(minX, minY, maxX, maxY, margin = 1.25, minWidth = 1000) {
  const a = aspect();
  const w = Math.max(minWidth, (maxX - minX) * margin, ((maxY - minY) * margin) / a);
  view = { x: (minX + maxX) / 2 - w / 2, y: (minY + maxY) / 2 - (w * a) / 2, w, h: w * a };
  applyView();
}

function fit() {
  const b = region.bounds;
  frame(b.minX, -b.maxZ, b.maxX, -b.minZ, 1);
  fullView = { ...view };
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

// --- Chart and route lines.

function routeLabel(route) {
  return route.circuit ?? `${route.from} ↔ ${route.to}`;
}

function drawChart(map, routes) {
  region = map.region;
  svg.replaceChildren();
  for (const name of ['grid', 'land', 'lanes', 'hits', 'places', 'ships']) layers[name] = el('g', {}, svg);
  layers.hits.setAttribute('class', 'lane-hits');
  const b = region.bounds;
  const grid = 100000;
  for (let gx = Math.ceil(b.minX / grid) * grid; gx <= b.maxX; gx += grid) {
    el('line', { x1: gx, x2: gx, y1: -b.maxZ, y2: -b.minZ, class: 'grid-line' }, layers.grid);
  }
  for (let gz = Math.ceil(b.minZ / grid) * grid; gz <= b.maxZ; gz += grid) {
    el('line', { x1: b.minX, x2: b.maxX, y1: -gz, y2: -gz, class: 'grid-line' }, layers.grid);
  }
  const ring = (points) => 'M' + points.map(([x, z]) => `${x},${-z}`).join('L') + 'Z';
  for (const points of map.shallows) el('path', { d: ring(points), class: 'shallow' }, layers.land);
  for (const points of map.coastlines) el('path', { d: ring(points), class: 'coast' }, layers.land);
  for (const p of region.places) label(p.name, p.pos.x, -p.pos.z, 12, 'place', layers.places);
  for (const s of region.settlements.slice().sort((a, c) => a.rank - c.rank)) {
    const g = el('g', { class: 'settlement' }, layers.places);
    el('circle', { cx: s.pos.x, cy: -s.pos.z, r: 18 }, g);
    label(s.name, s.pos.x, -s.pos.z - 40, 14, '', g);
  }
  // Busy routes drawn last so they stay on top where lanes overlap.
  for (const route of routes.slice().sort((a, c) => a.ships - c.ships)) {
    const points = route.line.map(([x, z]) => `${x},${-z}`).join(' ');
    const bucket = BUCKETS.find(([max]) => route.ships <= max)[1];
    const line = el('polyline', { points, class: `lane-line ${bucket}` }, layers.lanes);
    const hit = el('polyline', { points, class: 'lane-hit', 'data-route': route.id }, layers.hits);
    el('title', {}, hit).textContent = `${routeLabel(route)}: ${route.ships} ships`;
    lanes.set(route.id, { route, line });
  }
  fit();
}

function frameRoute(id) {
  const lane = lanes.get(id);
  if (!lane) return;
  const xs = lane.route.line.map((p) => p[0]);
  const ys = lane.route.line.map((p) => -p[1]);
  frame(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
}

function highlightRoute() {
  for (const [id, lane] of lanes) {
    const on = id === laneId;
    lane.line.classList.toggle('selected', on);
    if (on) layers.lanes.append(lane.line);
  }
}

// --- Ships of the selected route.

// The outer group moves (and eases between polls in CSS); the inner group only rescales on zoom.
function placeMarker(m) {
  m.g.style.transform = `translate(${m.x}px, ${-m.z}px)`;
  m.inner.setAttribute('transform', `scale(${unit()})`);
  m.hull.setAttribute('transform', `rotate(${m.heading})`);
}

function drawShips(ships) {
  const key = ships.map((s) => `${s.id}:${s.name}`).join('|');
  if (key !== shipKey) {
    layers.ships.replaceChildren();
    markers.clear();
    for (const s of ships) {
      const g = el('g', { class: 'npc', 'data-ship': s.id }, layers.ships);
      const inner = el('g', {}, g);
      el('circle', { r: 13, class: 'ring' }, inner);
      const hull = el('path', { d: 'M0,-8 L5,6 L0,4 L-5,6 Z', class: 'npc-marker' }, inner);
      const text = el('text', { x: 15, y: 4, class: 'map-label', 'font-size': 13 }, inner);
      text.textContent = s.name;
      const title = el('title', {}, g);
      markers.set(s.id, { g, inner, hull, title });
      // Appear in place instead of sliding in from the origin.
      g.style.transition = 'none';
      requestAnimationFrame(() => requestAnimationFrame(() => (g.style.transition = '')));
    }
    shipKey = key;
  }
  for (const s of ships) {
    const m = markers.get(s.id);
    Object.assign(m, { x: s.x, z: s.z, heading: s.heading });
    m.title.textContent = `${s.name} → ${s.destination}`;
    m.g.classList.toggle('selected', s.id === npcId);
    placeMarker(m);
  }
  const chosen = markers.get(npcId);
  if (chosen) layers.ships.append(chosen.g);
}

function shipDetail(s) {
  return (s.knots ? `${s.knots.toFixed(1)} kn` : 'At quay') + ' · ' + (s.trades ? capital(words(s.goods)) : 'No trade');
}

function renderPanel(data) {
  const key = data.ships.map((s) => `${s.id}:${s.name}:${s.hullId}`).join('|') + '#' + data.route;
  if (panel.dataset.key !== key) {
    panel.dataset.key = key;
    rows.clear();
    const h2 = html('h2', { id: 'route-title' }, `${routeLabel(data)} · ${data.ships.length} ships`);
    const links = html('p', { class: 'links compact', id: 'route-links' });
    html('a', { href: url(root.dataset.editUrl, { lane: data.route }) }, 'Create NPC on this route', links);
    html('a', { href: url(root.dataset.marketsUrl, { port: data.a }) }, `${data.from} market`, links);
    html('a', { href: url(root.dataset.marketsUrl, { port: data.b }) }, `${data.to} market`, links);
    const info = html('p', { id: 'fleet-ship', class: 'num', 'aria-live': 'polite' });
    const table = html('table');
    const head = html('tr', {}, null, html('thead', {}, null, table));
    html('th', { scope: 'col' }, 'Ship', head);
    html('th', { scope: 'col' }, 'Heading for', head);
    html('span', { class: 'visually-hidden' }, 'Actions', html('th', { scope: 'col' }, null, head));
    const body = html('tbody', { id: 'fleet-ships' }, null, table);
    for (const s of data.ships) {
      const tr = html('tr', { 'data-ship': s.id }, null, body);
      const name = html('th', { scope: 'row' }, s.name + ' ', tr);
      html('small', { class: 'muted' }, `#${s.id} · ${s.faction} · ${s.role} · ${words(s.hullId)}`, name);
      const where = html('td', {}, null, tr);
      const dest = html('span', {}, s.destination, where);
      html('br', {}, null, where);
      const detail = html('small', { class: 'muted' }, shipDetail(s), where);
      const actions = html('td', {}, null, tr);
      html('a', { href: url(root.dataset.chartUrl, { npc: s.id }), 'data-show': s.id }, 'Show', actions);
      actions.append(' · ');
      html('a', { href: url(root.dataset.editUrl, { id: s.id }) }, 'Edit', actions);
      rows.set(s.id, { tr, dest, detail });
    }
    if (!data.ships.length) html('td', { colspan: 3 }, 'There are no ships on this route.', html('tr', {}, null, body));
    panel.replaceChildren(h2, links, info, table);
  }
  for (const s of data.ships) {
    const row = rows.get(s.id);
    row.dest.textContent = s.destination;
    row.detail.textContent = shipDetail(s);
    row.tr.setAttribute('aria-selected', String(s.id === npcId));
  }
  renderShipInfo(data);
}

function renderShipInfo(data) {
  const info = document.getElementById('fleet-ship');
  if (!info) return;
  const s = data.ships.find((v) => v.id === npcId);
  if (!s) {
    const time = new Date(data.serverTimeMs).toISOString().slice(11, 19);
    info.textContent = npcId ? `Ship #${npcId} is no longer on this route.` : `Positions at ${time} UTC. Select a ship to follow it.`;
    return;
  }
  info.replaceChildren(html('strong', {}, s.name), ` → ${s.destination} · ` + (s.knots ? `${s.knots.toFixed(1)} kn · ${Math.round(s.heading) % 360}°` : 'At quay') + ' ');
  if (!following) {
    const follow = html('button', { type: 'button', class: 'link', id: 'fleet-follow' }, 'Follow', info);
    follow.addEventListener('click', () => selectShip(s.id, true));
    info.append(' · ');
  }
  html('a', { href: url(root.dataset.editUrl, { id: s.id }) }, 'Edit ship', info);
}

function render(data) {
  fleet = data;
  drawShips(data.ships);
  renderPanel(data);
  const target = data.ships.find((s) => s.id === npcId);
  if (reframe === 'ship' && target) {
    view = { ...view, w: 8000, h: 8000 * aspect() };
    centerOn(target.x, -target.z);
  } else if (reframe === 'route') {
    frameRoute(laneId);
  } else if (following && target) {
    centerOn(target.x, -target.z);
  }
  reframe = null;
}

// --- Selection and URL state.

function remember() {
  const next = new URL(location.href);
  next.searchParams.delete('q');
  next.searchParams.delete('npc');
  next.searchParams.delete('lane');
  if (laneId >= 0) next.searchParams.set('lane', laneId);
  if (npcId) next.searchParams.set('npc', npcId);
  history.replaceState(null, '', next);
}

function selectRoute(id, frameIt) {
  if (!lanes.has(id)) return;
  if (id !== laneId) {
    laneId = id;
    npcId = 0;
    following = false;
    fleet = null;
    shipKey = '';
    layers.ships.replaceChildren();
    markers.clear();
    const lane = lanes.get(id).route;
    panel.dataset.key = '';
    panel.replaceChildren(html('h2', { id: 'route-title' }, routeLabel(lane)), html('p', { class: 'muted' }, 'Loading ships…'));
  }
  if (laneSelect && laneSelect.querySelector(`option[value="${id}"]`)) laneSelect.value = String(id);
  reframe = frameIt ? 'route' : null;
  if (frameIt) frameRoute(id);
  highlightRoute();
  remember();
  poll();
}

function selectShip(id, follow) {
  npcId = id;
  following = follow;
  remember();
  if (!fleet) return;
  const s = fleet.ships.find((v) => v.id === id);
  if (follow && s) {
    if (view.w > 20000) view = { ...view, w: 8000, h: 8000 * aspect() };
    centerOn(s.x, -s.z);
  }
  render(fleet);
}

// --- Polling.

function schedule(delay) {
  clearTimeout(timer);
  if (!stopped && !document.hidden && laneId >= 0) timer = setTimeout(poll, delay);
}

async function poll() {
  if (stopped || laneId < 0) return;
  if (inFlight) {
    request++;
    return;
  }
  inFlight = true;
  clearTimeout(timer);
  const asked = laneId;
  const mine = ++request;
  try {
    const data = await fetchJson(url(root.dataset.positionsUrl, { lane: asked }));
    failures = 0;
    if (asked === laneId) {
      render(data);
      setState('live', `Live · ${data.ships.length} ships on this route`);
    }
  } catch (error) {
    if (error instanceof SignedOut) {
      stopped = true;
      setState('stale', 'Signed out. Reload the page to sign in again.');
      return;
    }
    failures++;
    setState('stale', 'Ship positions unavailable, retrying…');
  } finally {
    inFlight = false;
  }
  // A selection made while this request was in flight asks again at once.
  if (mine !== request || asked !== laneId) poll();
  else schedule(Math.min(30000, pollMs * 2 ** failures));
}

// --- Interaction.

function setupInteraction() {
  document.getElementById('zoom-in').addEventListener('click', () => zoom(0.6));
  document.getElementById('zoom-out').addEventListener('click', () => zoom(1 / 0.6));
  document.getElementById('zoom-reset').addEventListener('click', () => {
    following = false;
    if (fleet) renderShipInfo(fleet);
    fit();
  });
  svg.addEventListener('wheel', (event) => {
    event.preventDefault();
    const rect = svg.getBoundingClientRect();
    const cx = view.x + ((event.clientX - rect.left) / rect.width) * view.w;
    const cy = view.y + ((event.clientY - rect.top) / rect.height) * view.h;
    zoom(event.deltaY > 0 ? 1.25 : 0.8, cx, cy);
  }, { passive: false });
  // Capture the pointer only once the chart is really dragged, so route and ship clicks still land.
  let press = null;
  let dragged = false;
  svg.addEventListener('pointerdown', (event) => {
    press = { x: event.clientX, y: event.clientY, view: { ...view }, id: event.pointerId };
    dragged = false;
  });
  svg.addEventListener('pointermove', (event) => {
    if (!press) return;
    if (!dragged && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 4) return;
    if (!dragged) {
      dragged = true;
      if (following && fleet) {
        following = false;
        renderShipInfo(fleet);
      }
      svg.setPointerCapture(press.id);
      svg.classList.add('dragging');
    }
    const scale = view.w / svg.getBoundingClientRect().width;
    view = { ...press.view, x: press.view.x - (event.clientX - press.x) * scale, y: press.view.y - (event.clientY - press.y) * scale };
    applyView();
  });
  const end = () => {
    press = null;
    svg.classList.remove('dragging');
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('click', (event) => {
    if (dragged) return;
    const ship = event.target.closest('[data-ship]');
    if (ship) return selectShip(Number(ship.dataset.ship), true);
    const route = event.target.closest('[data-route]');
    if (route) selectRoute(Number(route.dataset.route), false);
  });
  panel.addEventListener('click', (event) => {
    const show = event.target.closest('a[data-show]');
    if (show && fleet) {
      event.preventDefault();
      selectShip(Number(show.dataset.show), true);
      svg.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });
  laneSelect?.form.addEventListener('submit', (event) => {
    if (!laneSelect.value) return;
    event.preventDefault();
    selectRoute(Number(laneSelect.value), true);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) poll();
  });
  new ResizeObserver(() => view && applyView()).observe(svg);
}

async function start() {
  for (const link of panel.querySelectorAll('[data-ship] a[href*="npc="]')) link.dataset.show = link.closest('tr').dataset.ship;
  try {
    const [map, routes] = await Promise.all([fetchJson(root.dataset.mapUrl), fetchJson(root.dataset.routesUrl)]);
    drawChart(map, routes.routes);
  } catch (error) {
    setState('stale', error instanceof SignedOut ? 'Signed out. Reload the page to sign in again.' : 'The chart could not be loaded. Reload the page to try again.');
    return;
  }
  setupInteraction();
  highlightRoute();
  if (laneId >= 0) poll();
  else setState('live', 'Select a route on the chart to show its ships.');
}

start();
