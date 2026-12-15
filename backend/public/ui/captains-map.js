// Captains page chart: the coast, the major ports and where each of the player's captains is.
// Positions come with the page (server-rendered, read once); the chart is one cached request.
// World metres: +x east, +z north. SVG user space uses (x, -z) so north is up.

const SVG = 'http://www.w3.org/2000/svg';
const svg = document.getElementById('captains-map');
const stateEl = document.getElementById('captains-map-state');

let bounds = null;
let fullView = null;
let view = null;
const ports = [];

function el(name, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (parent) parent.appendChild(node);
  return node;
}

function label(text, x, y, size, parent) {
  const t = el('text', { x, y, class: 'map-label', 'data-fixed-size': size, 'text-anchor': 'middle' }, parent);
  t.textContent = text;
  return t;
}

function applyView() {
  svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  // Markers and labels keep their size on screen at every zoom level.
  const unit = view.w / Math.max(1, svg.clientWidth);
  for (const node of svg.querySelectorAll('[data-fixed-size]')) {
    node.setAttribute('font-size', String(Number(node.dataset.fixedSize) * unit));
  }
  for (const node of svg.querySelectorAll('[data-scale]')) {
    const x = Number(node.dataset.x);
    const y = Number(node.dataset.y);
    node.setAttribute('transform', `translate(${x} ${y}) scale(${unit}) rotate(${Number(node.dataset.rotate || 0)})`);
  }
  // Captains can share a berth. Keep their names separately clickable as the view changes.
  const occupied = [];
  for (const ship of svg.querySelectorAll('.fleet-ship text')) {
    const x = (Number(ship.getAttribute('x')) - view.x) / unit;
    const half = ship.textContent.length * 4 + 6;
    const row = (Number(ship.dataset.y) - view.y) / unit;
    let y = row - 19;
    for (let i = 0; i <= occupied.length; i++) {
      y = row - 19 - i * 22;
      if (y < 14) y = row + 28 + i * 22;
      if (!occupied.some((b) => Math.abs(x - b.x) < half + b.half && Math.abs(y - b.y) < 21)) break;
    }
    ship.setAttribute('y', String(view.y + y * unit));
    occupied.push({ x, y, half });
  }
  for (const port of ports) {
    const x = (port.x - view.x) / unit;
    const y = (-port.z - view.y) / unit;
    const half = port.label.textContent.length * 4 + 6;
    const show = x >= 0 && x <= svg.clientWidth && y >= 0 && y <= view.h / unit
      && !occupied.some((b) => Math.abs(x - b.x) < half + b.half && Math.abs(y - 18 - b.y) < 20);
    port.label.setAttribute('visibility', show ? 'visible' : 'hidden');
    port.dot.setAttribute('r', String(2.5 * unit));
    if (show) occupied.push({ x, y: y - 18, half });
  }
}

function frame(minX, minZ, maxX, maxZ) {
  const rect = svg.getBoundingClientRect();
  const aspect = rect.height / Math.max(1, rect.width);
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxZ - minZ, 1);
  const vw = Math.max(w, h / aspect);
  const vh = vw * aspect;
  return { x: minX - (vw - w) / 2, y: -maxZ - (vh - h) / 2, w: vw, h: vh };
}

function fit(ships) {
  fullView = frame(bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ);
  if (ships.length === 0) {
    view = { ...fullView };
  } else {
    // Frame the captains with a margin of at least 150 km so the coast around them reads.
    const xs = ships.map((s) => s.x);
    const zs = ships.map((s) => s.z);
    const pad = 150000;
    view = frame(Math.min(...xs) - pad, Math.min(...zs) - pad, Math.max(...xs) + pad, Math.max(...zs) + pad);
  }
  applyView();
}

function zoom(factor, cx = view.x + view.w / 2, cy = view.y + view.h / 2) {
  const w = Math.min(fullView.w * 1.5, Math.max(2000, view.w * factor));
  const h = w * (view.h / view.w);
  view = { x: cx - (cx - view.x) * (w / view.w), y: cy - (cy - view.y) * (h / view.h), w, h };
  applyView();
}

function draw(chart, ships) {
  bounds = chart.bounds;
  svg.replaceChildren();
  const land = el('g', {}, svg);
  const places = el('g', {}, svg);
  const fleet = el('g', {}, svg);
  const ring = (points) => 'M' + points.map(([x, z]) => `${x},${-z}`).join('L') + 'Z';
  for (const points of chart.coastlines) el('path', { d: ring(points), class: 'coast' }, land);
  for (const p of chart.ports) {
    const g = el('g', { class: 'home-port' }, places);
    const dot = el('circle', { cx: p.x, cy: -p.z, r: 400 }, g);
    const text = label(p.name, p.x, -p.z - 3000, 12, g);
    ports.push({ x: p.x, z: p.z, dot, label: text });
  }
  for (const s of ships) {
    const g = el('a', {
      class: `fleet-ship${s.active ? ' active' : ''}`,
      href: s.details,
      'data-captain-details': '',
      'data-captain-name': s.name,
      'aria-label': `Details for ${s.name}`,
      'aria-haspopup': 'dialog',
    }, fleet);
    const title = el('title', {}, g);
    title.textContent = `${s.name}: ${s.where}${s.active ? ' (default captain)' : ''}`;
    el('circle', { r: 15, fill: 'transparent', 'data-scale': '1', 'data-x': s.x, 'data-y': -s.z }, g);
    // Heading 0 is north, clockwise: SVG rotate() turns clockwise with y down, the same sense.
    el('path', {
      d: 'M0,-12 L5,-4 L5,9 L-5,9 L-5,-4 Z',
      class: 'hull',
      'data-scale': '1',
      'data-x': s.x,
      'data-y': -s.z,
      'data-rotate': ((s.h * 180) / Math.PI).toFixed(1),
    }, g);
    const t = label(s.name, s.x, -s.z, 13, g);
    t.dataset.y = String(-s.z);
  }
  fit(ships);
}

function setupInteraction(ships) {
  document.getElementById('zoom-in').addEventListener('click', () => zoom(0.6));
  document.getElementById('zoom-out').addEventListener('click', () => zoom(1 / 0.6));
  document.getElementById('zoom-reset').addEventListener('click', () => fit(ships));
  svg.addEventListener('wheel', (event) => {
    event.preventDefault();
    const rect = svg.getBoundingClientRect();
    const cx = view.x + ((event.clientX - rect.left) / rect.width) * view.w;
    const cy = view.y + ((event.clientY - rect.top) / rect.height) * view.h;
    zoom(event.deltaY < 0 ? 0.8 : 1.25, cx, cy);
  }, { passive: false });
  let drag = null;
  let dragged = false;
  svg.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, view: { ...view } };
    dragged = false;
    const target = event.target.closest('.fleet-ship') ?? svg;
    target.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    if (!dragged && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    dragged = true;
    svg.classList.add('dragging');
    const scale = view.w / svg.getBoundingClientRect().width;
    view = { ...drag.view, x: drag.view.x - (event.clientX - drag.x) * scale, y: drag.view.y - (event.clientY - drag.y) * scale };
    applyView();
  });
  const end = (event) => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    svg.classList.remove('dragging');
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('click', (event) => {
    if (dragged && event.detail > 0) event.preventDefault();
  });
  window.addEventListener('resize', () => bounds && applyView());
}

async function start() {
  if (!svg) return;
  let ships = [];
  try {
    ships = JSON.parse(svg.dataset.ships || '[]');
  } catch {
    ships = [];
  }
  try {
    const response = await fetch(svg.dataset.chartUrl, { credentials: 'same-origin' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    draw(await response.json(), ships);
  } catch {
    stateEl.textContent = 'The chart could not be loaded. The list below still shows where each captain is.';
    return;
  }
  setupInteraction(ships);
  stateEl.textContent = ships.length === 0
    ? 'None of your captains has put to sea yet. A new captain appears here after their first voyage starts.'
    : 'Select a ship or name for details. The filled ship marks your default captain. Positions are from when this page loaded.';
}

start();
