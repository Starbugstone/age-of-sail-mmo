// Admin world view: draws the shared chart and polls the live player list.
// One request in flight, paused while the tab is hidden, backing off after errors.
// World metres: +x east, +z north. SVG user space uses (x, -z) so north is up.

const SVG = 'http://www.w3.org/2000/svg';
const root = document.getElementById('world-root');
const svg = document.getElementById('world-map');
const roster = document.getElementById('world-roster');
const stateEl = document.getElementById('world-state');
const pollMs = Number(root.dataset.pollMs) || 3000;
const userUrl = (id) => root.dataset.userUrl.replace(/0$/, String(id));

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
const layers = {};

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
  for (const marker of markers.values()) placeMarker(marker);
}

function zoom(factor, cx = view.x + view.w / 2, cy = view.y + view.h / 2) {
  const w = Math.min(fullView.w * 1.5, Math.max(fullView.w / 40, view.w * factor));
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
  layers.players = el('g', {}, svg);
  const b = region.bounds;
  for (let gx = Math.ceil(b.minX / 1000) * 1000; gx <= b.maxX; gx += 1000) {
    el('line', { x1: gx, x2: gx, y1: -b.maxZ, y2: -b.minZ, class: 'grid-line' }, layers.grid);
  }
  for (let gz = Math.ceil(b.minZ / 1000) * 1000; gz <= b.maxZ; gz += 1000) {
    el('line', { x1: b.minX, x2: b.maxX, y1: -gz, y2: -gz, class: 'grid-line' }, layers.grid);
  }
  const ring = (points) => 'M' + points.map(([x, z]) => `${x},${-z}`).join('L') + 'Z';
  for (const points of data.shallows) el('path', { d: ring(points), class: 'shallow' }, layers.land);
  for (const points of data.coastlines) el('path', { d: ring(points), class: 'coast' }, layers.land);
  for (const p of region.places) label(p.name, p.pos.x, -p.pos.z, 12, 'place', layers.places);
  for (const s of region.settlements) {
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
  for (const row of roster.querySelectorAll('tr[data-user]')) {
    row.setAttribute('aria-selected', String(Number(row.dataset.user) === userId));
  }
  const m = markers.get(userId);
  if (center && m) centerOn(m.x, m.y);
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
  if (data.truncated) setState('stale', `Showing the first ${data.players.length} players only.`);
}

function schedule(delay) {
  clearTimeout(timer);
  if (!stopped && !document.hidden) timer = setTimeout(poll, delay);
}

async function poll() {
  if (inFlight || stopped) return;
  inFlight = true;
  try {
    const response = await fetch(root.dataset.playersUrl, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (response.status === 401 || response.status === 403 || response.redirected) {
      stopped = true;
      setState('stale', 'Signed out. Reload the page to sign in again.');
      return;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    failures = 0;
    lastOk = Date.now();
    render(data);
    if (!data.truncated) setState('live', `Live · updated ${new Date(data.serverTimeMs).toISOString().slice(11, 19)} UTC`);
    if (selected && markers.has(selected) && root.dataset.focus) {
      select(selected, true);
      delete root.dataset.focus;
    }
  } catch {
    failures++;
    if (Date.now() - lastOk > pollMs * 2) setState('stale', 'Connection lost, retrying…');
  } finally {
    inFlight = false;
    const backoff = failures === 0 ? pollMs : Math.min(30000, pollMs * 2 ** failures);
    schedule(backoff + Math.random() * 400);
  }
}

function setupInteraction() {
  document.getElementById('zoom-in').addEventListener('click', () => zoom(0.6));
  document.getElementById('zoom-out').addEventListener('click', () => zoom(1 / 0.6));
  document.getElementById('zoom-reset').addEventListener('click', fit);
  svg.addEventListener('wheel', (event) => {
    event.preventDefault();
    const rect = svg.getBoundingClientRect();
    const cx = view.x + ((event.clientX - rect.left) / rect.width) * view.w;
    const cy = view.y + ((event.clientY - rect.top) / rect.height) * view.h;
    zoom(event.deltaY < 0 ? 0.8 : 1.25, cx, cy);
  }, { passive: false });
  let drag = null;
  svg.addEventListener('pointerdown', (event) => {
    drag = { x: event.clientX, y: event.clientY, view: { ...view } };
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('dragging');
  });
  svg.addEventListener('pointermove', (event) => {
    if (!drag) return;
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
