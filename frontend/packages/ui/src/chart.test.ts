import type { ChartData } from '@aos/contracts';
import fishingAreas from '@shared/data/economy/fishing-areas.json';
import fisheries from '@shared/data/economy/fishing-grounds.json';
import { rescue } from '@shared/data/economy/lab-contracts.json';
import catalogue from '@shared/data/economy/settlements.json';
import region from '@shared/data/world/lab-region/manifest.json';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  drawChart,
  placeGroundLabel,
  placeLabels,
  rescueAt,
  snapToChartSymbol,
  type ChartMarker,
  type ChartRoute,
} from './chart';
import {
  boundedChartCentre,
  canvasToWorld,
  chartScale,
  panChart,
  transformChart,
  worldToCanvas,
  zoomChartAt,
  type ChartView,
} from './chartView';

const ports = catalogue.settlements.map(({ id, name, pos, harbour }) => ({
  kind: 'port' as const,
  id,
  name,
  pos: harbour,
  owner: id === 'velastra' ? 'Merchants' : 'Pirates',
  settlement: pos,
  landing: [],
}));
const grounds = fisheries.grounds.map(({ id, name, centre, radiusM }) => ({
  kind: 'fishing-ground' as const,
  id,
  name,
  pos: centre,
  radiusM,
}));
const patrol = {
  kind: 'patrol',
  id: 'red-kestrel',
  name: 'Pirate patrol',
  pos: { x: 380, z: -1130 },
  radiusM: 145,
} as const;

describe('chart projection', () => {
  afterEach(() => vi.unstubAllGlobals());
  const view: ChartView = { center: { x: 100, z: 200 }, spanM: 2000, rotationRad: 0.7 };

  it.each([700, 8400])('snaps only taps inside the anchor symbol at a span of %i m', (spanM) => {
    const sheet = { ...view, spanM };
    for (const port of ports) {
      const { x, y } = worldToCanvas(port.pos, sheet, 355, 355);
      const inside = canvasToWorld(x, y - 6.9, sheet, 355, 355);
      const outside = canvasToWorld(x + 5, y + 5, sheet, 355, 355);
      const snap = (pos: typeof inside) =>
        snapToChartSymbol(pos, ports, sheet, 355, true, { isPointInPath: () => false });
      expect(snap(inside)).toEqual(port.pos);
      expect(snap(outside)).toEqual(outside);
      expect(snap(port.settlement)).toEqual(port.settlement);
    }
  });

  it.each([
    [355, true, 13],
    [160, false, 10],
  ] as const)('picks the real ground only on the offset fish at %i CSS pixels', (width, fullChart, fishOffset) => {
    vi.stubGlobal('Path2D', class {});
    const sheet = { ...view, spanM: 8400 };
    const reef = grounds.find((g) => g.id === 'secca-dei-franti')!;
    const centre = worldToCanvas(reef.pos, sheet, width, width);
    const fishX = centre.x + (reef.radiusM * width) / sheet.spanM + fishOffset;
    const ctx = { isPointInPath: vi.fn(() => true) };
    const tap = canvasToWorld(fishX, centre.y, sheet, width, width);
    expect(snapToChartSymbol(tap, [reef], sheet, width, fullChart, ctx)).toEqual(reef.pos);
    expect(ctx.isPointInPath).toHaveBeenCalledWith(expect.anything(), expect.closeTo(0), expect.closeTo(0));
    ctx.isPointInPath.mockReturnValue(false);
    const sea = canvasToWorld(fishX, centre.y + 10, sheet, width, width);
    expect(snapToChartSymbol(sea, [reef], sheet, width, fullChart, ctx)).toEqual(sea);
    ctx.isPointInPath.mockClear();
    expect(snapToChartSymbol(tap, [reef], view, width, fullChart, ctx)).toEqual(tap);
    expect(ctx.isPointInPath).not.toHaveBeenCalled();
  });

  it('puts north up and round-trips canvas ↔ world', () => {
    const north = worldToCanvas({ x: 100, z: 700 }, { ...view, rotationRad: 0 }, 400, 400);
    expect(north.x).toBeCloseTo(200);
    expect(north.y).toBeLessThan(200);
    const p = { x: 340, z: -55 };
    const c = worldToCanvas(p, view, 400, 300);
    const back = canvasToWorld(c.x, c.y, view, 400, 300);
    expect(back.x).toBeCloseTo(p.x, 6);
    expect(back.z).toBeCloseTo(p.z, 6);
  });
});

describe('chart navigation view', () => {
  const view: ChartView = { center: { x: 100, z: 200 }, spanM: 18520, rotationRad: 0 };

  it('draws the player marker tip along the projected course in a rotated view', () => {
    const rotated = { ...view, rotationRad: Math.PI / 2 };
    const chart: ChartData = {
      regionId: 'fixture',
      bounds: { minX: -4000, maxX: 4000, minZ: -4000, maxZ: 4000 },
      coastlines: [],
      shallows: [],
      places: [],
    };
    vi.stubGlobal('Path2D', class {});
    try {
      for (const [headingRad, ahead] of [
        [0, { x: 100, z: 1200 }],
        [Math.PI / 2, { x: 1100, z: 200 }],
      ] as const) {
        const noop = () => {};
        const rotate = vi.fn<(angle: number) => void>();
        const moveTo = vi.fn<(x: number, y: number) => void>();
        const ctx = {
          canvas: { width: 400, height: 400 },
          save: noop,
          restore: noop,
          scale: noop,
          translate: noop,
          fillRect: noop,
          setLineDash: noop,
          stroke: noop,
          fill: noop,
          beginPath: noop,
          lineTo: noop,
          closePath: noop,
          rotate,
          moveTo,
        } as unknown as CanvasRenderingContext2D;
        drawChart(ctx, chart, rotated, [{ kind: 'player', pos: view.center, headingRad }], {
          width: 400,
          height: 400,
          labels: false,
          grid: false,
        });
        const [rotation] = rotate.mock.calls.at(-1)!;
        const [x, y] = moveTo.mock.calls[0]!;
        const tip = {
          x: x * Math.cos(rotation) - y * Math.sin(rotation),
          y: x * Math.sin(rotation) + y * Math.cos(rotation),
        };
        const target = worldToCanvas(ahead, rotated, 400, 400);
        const dx = target.x - 200;
        const dy = target.y - 200;
        expect((tip.x * dx + tip.y * dy) / (Math.hypot(tip.x, tip.y) * Math.hypot(dx, dy))).toBeCloseTo(1);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('drags the map along the pointer and keeps a zoom anchor under the pointer', () => {
    const size = [400, 400] as const;
    const off = panChart(view, 100, -100, ...size);
    expect(off).toEqual({ x: -4530, z: -4430 });
    const pos = canvasToWorld(300, 100, view, ...size);
    const spanM = view.spanM / 2;
    const center = zoomChartAt(view, spanM, 300, 100, ...size);
    expect(canvasToWorld(300, 100, { ...view, center, spanM }, ...size)).toEqual(pos);
  });

  it.each([
    [0.01, 800],
    [0.5, 2000],
    [4, 12_800],
  ])('anchors a moving pinch midpoint at scale %s, including at the zoom limits', (factor, spanM) => {
    const rotated = { ...view, spanM: 4000, rotationRad: Math.PI / 3 };
    const from = { x: 190, y: 60 };
    const to = { x: 210, y: 112 };
    const size = [300, 240] as const;
    const result = transformChart(rotated, { factor, from, to }, ...size, 800, 12_800);
    const before = canvasToWorld(from.x, from.y, rotated, ...size);
    const after = canvasToWorld(to.x, to.y, result, ...size);
    expect(result.spanM).toBe(spanM);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.z).toBeCloseTo(before.z);
  });

  it('clamps both axes, including asymmetric bounds, and leaves interior centres alone', () => {
    const bounds = { minX: -400, maxX: 800, minZ: -600, maxZ: 200 };
    expect(boundedChartCentre({ x: -500, z: 350 }, bounds)).toEqual({ x: -400, z: 200 });
    expect(boundedChartCentre({ x: 1000, z: -900 }, bounds)).toEqual({ x: 800, z: -600 });
    expect(boundedChartCentre({ x: 0, z: -100 }, bounds)).toEqual({ x: 0, z: -100 });
  });

  it.each([
    [7_408, 1, 25],
    [18_520, 2, 20],
    [37_040, 5, 25],
    [1_852, 0.2, 20],
  ])('uses the largest 1/2/5 scale increment up to a quarter of %s m', (span, nm, percent) => {
    expect(chartScale(span)).toEqual({ nm, percent });
  });
});

describe('chart place names', () => {
  afterEach(() => vi.unstubAllGlobals());
  const ink = { left: 36, right: 38, ascent: 9, descent: 4 };

  function paintSheet(
    places: ChartData['places'],
    view: ChartView,
    size: number,
    fullChart = true,
    markers: ChartMarker[] = [],
    route?: ChartRoute,
  ) {
    const font = Math.max(11, size / 55);
    const chart = { regionId: region.regionId, bounds: region.bounds, places, coastlines: [], shallows: [] };
    vi.stubGlobal('Path2D', class {});
    const labels: (ReturnType<typeof placeLabels>[number] & { name: string })[] = [];
    const painted: string[] = [];
    const textPositions = new Map<string, { x: number; y: number }>();
    const circles: { x: number; y: number; radius: number }[] = [];
    const translations: { x: number; y: number }[] = [];
    const measured: string[] = [];
    const noop = () => {};
    const ctx = {
      canvas: { width: size * 2, height: size * 2 },
      save: noop,
      restore: noop,
      scale: noop,
      translate: (x: number, y: number) => translations.push({ x, y }),
      rotate: noop,
      fillRect: noop,
      setLineDash: noop,
      stroke: noop,
      fill: noop,
      beginPath: noop,
      closePath: noop,
      arc: (x: number, y: number, radius: number) => circles.push({ x, y, radius }),
      clip: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      fillText(name: string, x: number, y: number) {
        painted.push(name);
        textPositions.set(name, { x, y });
      },
      measureText(name: string) {
        measured.push(name);
        const half = name.length * font * 0.29;
        return {
          actualBoundingBoxLeft: half - 0.5,
          actualBoundingBoxRight: half + 1.5,
          actualBoundingBoxAscent: ink.ascent - 1.5,
          actualBoundingBoxDescent: ink.descent - 1.5,
        };
      },
      strokeText(name: string, x: number, y: number) {
        const half = name.length * font * 0.29;
        labels.push({ name, x, y, ...ink, left: half + 1, right: half + 3 });
      },
    } as unknown as CanvasRenderingContext2D;
    const flag = drawChart(ctx, chart, view, markers, {
      width: size,
      height: size,
      grid: false,
      labels: fullChart,
      ...(route ? { route, selectedStop: 0 } : {}),
    });
    return { labels, measured, translations, painted, textPositions, circles, flag };
  }

  const fitView = { center: { x: 0, z: 0 }, spanM: 8400, rotationRad: 0 };

  it('fits a waypoint near the lower right edge without pinning it there after a pan', () => {
    const pos = canvasToWorld(253, 254, fitView, 256, 256);
    const waypoint: ChartMarker = { pos, kind: 'waypoint', headingRad: 0, label: 'Waypoint' };
    const paint = (view: ChartView) => paintSheet([], view, 256, true, [waypoint]);
    const { textPositions, translations } = paint(fitView);
    const name = textPositions.get('Waypoint')!;
    expect(name.x + 8 * 11 * 0.29 + 1.5).toBeLessThanOrEqual(256);
    expect(name.y).toBeLessThan(254 - 7);
    expect(translations.at(-1)).toEqual({ x: 253, y: 254 });
    const center = panChart(fitView, 10, 0, 256, 256);
    expect(paint({ ...fitView, center }).painted).not.toContain('Waypoint');
  });

  it.each([228, 256, 290])('keeps names inside a crowded %i px full chart', (size) => {
    const places = [...(region.places as ChartData['places']), ...ports, ...grounds, patrol];
    const player: ChartMarker = { kind: 'player', headingRad: 0, pos: region.spawn.pos };
    for (const site of [undefined, ...rescue.sites]) {
      const chart = site
        ? [...places, { ...site, id: 'distress', kind: 'distress' as const, radiusM: rescue.rangeM }]
        : places;
      const route = site && { origin: player.pos, stops: [site.pos], warningLegs: [], currentIndex: 0 };
      const { labels } = paintSheet(chart, fitView, size, true, [player], route);
      const priority = chart.filter((p) => p.kind === 'port' || 'radiusM' in p);
      expect(labels.map((label) => label.name)).toEqual(expect.arrayContaining(priority.map((p) => p.name)));
      for (const port of ports) {
        const town = worldToCanvas(port.settlement, fitView, size, size);
        const label = labels.find((l) => l.name === port.name)!;
        expect(Math.abs(label.x - town.x)).toBeLessThan(label.left + 10);
        expect(Math.abs(label.y - town.y)).toBeLessThan(55);
      }
      for (const [i, a] of labels.entries()) {
        expect(
          Math.min(a.x - a.left, a.y - a.ascent, size - a.x - a.right, size - a.y - a.descent),
          a.name,
        ).toBeGreaterThanOrEqual(0);
        for (const b of labels.slice(i + 1)) {
          const gapX = Math.max(b.x - b.left - a.x - a.right, a.x - a.left - b.x - b.right);
          const gapY = Math.max(b.y - b.ascent - a.y - a.descent, a.y - a.ascent - b.y - b.descent);
          expect(Math.max(gapX, gapY), `${a.name} and ${b.name}`).toBeGreaterThanOrEqual(6 - 1e-8);
        }
      }
    }
  });

  it.each([
    [355, true, 8400],
    [524, true, 700],
    [154, false, 3200],
    [108, false, 800],
  ] as const)(
    'keeps the rescue name and tappable flag clear of the course at %i px, full chart %s, span %i',
    (size, fullChart, spanM) => {
      for (const site of rescue.sites) {
        const place = { ...site, id: 'distress', kind: 'distress', radiusM: rescue.rangeM } as const;
        const view = { center: site.pos, spanM, rotationRad: 0.6 };
        const centre = size / 2;
        const player: ChartMarker = { kind: 'player', headingRad: 1, pos: site.pos };
        const waypoint: ChartMarker = { ...player, kind: 'waypoint', label: site.name };
        const route = { origin: region.spawn.pos, stops: [site.pos], warningLegs: [], currentIndex: 0 };
        for (const [markers, plan] of [
          [[player, waypoint], undefined],
          [[player], route],
        ] as const) {
          const { flag, circles, labels, painted } = paintSheet([place], view, size, fullChart, [...markers], plan);
          expect(circles[0]).toMatchObject({ x: centre, y: centre });
          expect(circles[0]!.radius).toBeCloseTo((rescue.rangeM * size) / spanM);
          expect(painted.filter((name) => name === site.name)).toHaveLength(1);
          expect(flag).toBeDefined();
          for (const c of [flag!, labels[0]!]) {
            const gap = Math.max(Math.abs(c.x - centre) - c.left, c.y - c.ascent - centre, centre - c.y - c.descent);
            expect(gap).toBeGreaterThan(plan ? (size < 220 ? 11 : 13) : Math.min(13, Math.max(7, size / 40)));
          }
          expect(rescueAt(flag, flag!.x, flag!.y)).toBe(site.pos);
          expect(rescueAt(flag, flag!.x + 5, flag!.y - 3)).toBe(site.pos);
          expect(rescueAt(flag, centre, centre)).toBeUndefined();
          expect(rescueAt(flag, flag!.x + flag!.right + 4, flag!.y)).toBeUndefined();
        }
      }
    },
  );

  it('moves the signal away from a ship and clears its tap target when the rescue ends', () => {
    const place = { ...rescue.sites[0]!, id: 'distress', kind: 'distress', radiusM: rescue.rangeM } as const;
    const size = 524;
    const before = paintSheet([place], fitView, size).flag!;
    const pos = canvasToWorld(before.x, before.y, fitView, size, size);
    const marker: ChartMarker = { pos, kind: 'ship', headingRad: 0 };
    const after = paintSheet([place], fitView, size, true, [marker]).flag!;
    expect(rescueAt(after, before.x, before.y)).toBeUndefined();
    expect(rescueAt(after, after.x, after.y)).toEqual(place.pos);
    const ended = paintSheet([], fitView, size, true, [marker]);
    expect(ended.painted).not.toContain(place.name);
    expect(rescueAt(ended.flag, after.x, after.y)).toBeUndefined();
  });

  it('keeps a tappable flag without clipping an overlong name on the minimap', () => {
    const place = {
      kind: 'distress',
      id: 'distress',
      pos: fitView.center,
      radiusM: 35,
      name: 'Santa Maria del Mare',
    } as const;
    const { flag, painted } = paintSheet([place], fitView, 100, false);
    expect(painted).not.toContain(place.name);
    expect(rescueAt(flag, flag!.x, flag!.y)).toBe(place.pos);
  });

  it.each([108, 154, 355, 524])('keeps the active signal legible among charted landmarks at %i px', (size) => {
    const full = size > 200;
    const view = full ? fitView : { ...fitView, center: region.spawn.pos, spanM: 3200 };
    for (const site of rescue.sites) {
      const place = { ...site, id: 'distress', kind: 'distress', radiusM: rescue.rangeM } as const;
      const places = [...ports, ...grounds, patrol, place];
      const { labels, flag } = paintSheet(places, view, size, full, [
        { kind: 'player', headingRad: 0, pos: region.spawn.pos },
        { kind: 'waypoint', headingRad: 0, pos: site.pos, label: site.name },
      ]);
      const name = labels.find((label) => label.name === place.name)!;
      for (const box of [name, flag!]) {
        if (!full) {
          const dx = Math.max(size / 2 - box.x + box.left, box.x + box.right - size / 2);
          const dy = Math.max(size / 2 - box.y + box.ascent, box.y + box.descent - size / 2);
          expect(Math.hypot(dx, dy), place.name).toBeLessThanOrEqual(size / 2 + 1e-8);
        }
        for (const other of labels.filter((l) => l !== box)) {
          const gapX = Math.max(box.x - box.left - other.x - other.right, other.x - other.left - box.x - box.right);
          const gapY = Math.max(
            box.y - box.ascent - other.y - other.descent,
            other.y - other.ascent - box.y - box.descent,
          );
          expect(Math.max(gapX, gapY), place.name).toBeGreaterThanOrEqual(full ? 6 - 1e-8 : 2);
        }
      }
    }
  });

  it.each([
    [355, 8400],
    [355, 6720],
    [524, 8400],
  ])('keeps the patrol readable in crowded waters at %i px and %i m span', (size, spanM) => {
    const view = { ...fitView, spanM };
    const reef = { ...grounds[1]!, pos: { x: 1560, z: -195 } };
    const places = [reef, patrol, ...ports];
    const raider: ChartMarker = { kind: 'ship', label: 'Red Kestrel', pos: { x: 380, z: -1172 }, headingRad: 0 };
    const fleet: ChartMarker[] = [
      raider,
      { kind: 'player', pos: { x: -119, z: -1522 }, headingRad: 4.28 },
      { kind: 'ship', pos: { x: -250, z: -1300 }, headingRad: 2 },
    ];
    const { labels, painted, translations } = paintSheet(places, view, size, true, fleet);
    const name = labels[1]!;
    const flag = worldToCanvas(patrol.pos, view, size, size);
    expect(Math.abs(name.y - flag.y)).toBeLessThan(40);
    expect(name.x - name.left).toBeLessThan(flag.x);
    expect(name.x + name.right).toBeGreaterThan(flag.x);
    const centres = fleet.map((m) => worldToCanvas(m.pos, view, size, size));
    expect(translations.slice(-fleet.length)).toEqual(centres);
    for (const { x, y } of centres) {
      const gap = Math.max(
        name.x - name.left - x,
        x - name.x - name.right,
        name.y - name.ascent - y,
        y - name.y - name.descent,
      );
      expect(gap).toBeGreaterThan(Math.min(size / 40, 13));
    }
    expect(painted).not.toContain('Red Kestrel');
    expect(paintSheet([], view, size, true, [raider]).painted).toContain('Red Kestrel');
  });

  it.each([355, 524])('moves water labels clear of ships without tracking every turn at %i px', (size) => {
    const shoal = { ...grounds[0]!, pos: { x: 2470, z: -3420 } };
    const places = [shoal, patrol, ...ports];
    const layout = (markers: ChartMarker[]) => paintSheet(places, fitView, size, true, markers).labels;
    const original = layout([]);
    const ships: ChartMarker[] = original.slice(0, 2).map(({ x, y }, i) => ({
      kind: i === 0 ? 'ship' : 'player',
      pos: canvasToWorld(x, y, fitView, size, size),
      headingRad: 0,
    }));
    const clear = layout(ships);
    for (const [i, ship] of ships.entries()) {
      const { x, y } = worldToCanvas(ship.pos, fitView, size, size);
      const c = clear[i]!;
      expect(Math.max(c.x - c.left - x, x - c.x - c.right, c.y - c.ascent - y, y - c.y - c.descent)).toBeGreaterThan(8);
    }
    expect(clear.slice(2)).toEqual(original.slice(2));
    expect(layout(ships.map((m) => ({ ...m, headingRad: 1.5, pos: { ...m.pos, x: m.pos.x + 1 } })))).toEqual(clear);
    expect(layout([])).toEqual(original);
  });

  it.each([
    [524, true, ['Velastra · Merchants', 'Torre Grigia · Pirates']],
    [355, true, ['Velastra', 'Torre Grigia']],
    [524, false, ['Velastra', 'Torre Grigia']],
  ] as const)('measures the names it paints at width %i, full chart %s', (size, fullChart, expected) => {
    const { labels, measured } = paintSheet(ports, fitView, size, fullChart);
    expect(measured).toEqual(expected);
    expect(labels.map((label) => label.name)).toEqual(expected);
    for (const [i, port] of ports.entries()) {
      const town = worldToCanvas(port.settlement, fitView, size, size);
      expect(labels[i]!.x).toBeCloseTo(town.x);
      const anchor = worldToCanvas(port.pos, fitView, size, size);
      expect(labels[i]!.y + labels[i]!.descent).toBeCloseTo(Math.min(town.y - 4, anchor.y - 7) - 6);
    }
  });

  it.each([290, 355, 524])('keeps the daily bank names and fish inside a %i px sheet', (size) => {
    const shoal = grounds.find((g) => g.id === 'banco-dei-tonni')!;
    const area = fishingAreas.areas.find((a) => a.groundId === shoal.id)!;
    for (const bank of area.banks.flat()) {
      for (const dx of [-area.offsetM, area.offsetM]) {
        for (const dz of [-area.offsetM, area.offsetM]) {
          const ground = { ...shoal, pos: { x: bank.x + dx, z: bank.z + dz } };
          const { labels, translations } = paintSheet([ground, ...ports, patrol], fitView, size);
          const label = labels[0]!;
          expect(label.x - label.left).toBeGreaterThanOrEqual(0);
          expect(label.x + label.right).toBeLessThanOrEqual(size);
          expect(label.y - label.ascent).toBeGreaterThanOrEqual(0);
          expect(label.y + label.descent).toBeLessThanOrEqual(size);
          // First two translations project the coastline. The fish is painted next.
          const fish = translations[2]!;
          const radius = (ground.radiusM * size) / fitView.spanM;
          if (radius >= 13) continue;
          expect(fish.x - 11.5).toBeGreaterThanOrEqual(0);
          expect(fish.x + 11.5).toBeLessThanOrEqual(size);
          const centre = worldToCanvas(ground.pos, fitView, size, size);
          expect(Math.abs(fish.x - centre.x)).toBeCloseTo(radius + 13);
          expect(fish.y).toBeCloseTo(centre.y);
          const tap = canvasToWorld(fish.x, fish.y, fitView, size, size);
          const ctx = { isPointInPath: vi.fn(() => true) };
          expect(snapToChartSymbol(tap, [ground], fitView, size, true, ctx)).toEqual(ground.pos);
          expect(ctx.isPointInPath).toHaveBeenCalledWith(expect.anything(), expect.closeTo(0), expect.closeTo(0));
        }
      }
    }
  });

  it('leaves names that are apart on their anchors', () => {
    const anchors = [
      { x: 60, y: 100, ...ink },
      { x: 220, y: 102, ...ink },
      { x: 60, y: 140, ...ink },
    ];
    expect(placeLabels(anchors)).toEqual(anchors);
  });

  it('finds space even when a cluster fills more than five lines', () => {
    const anchors = Array.from({ length: 10 }, () => ({ x: 180, y: 300, ...ink }));
    const labels = placeLabels(anchors);
    expect(labels.map(({ y }) => y)).toEqual(anchors.map((_, i) => 300 + 19 * i));
  });

  it.each([
    [390, 844, 12],
    [1280, 720, 14],
    [1920, 1080, 14],
  ])('keeps the real region names apart at %i×%i throughout the zoom range', (width, height, uiFont) => {
    // ChartPanel's square sheet at 100% interface scale. Playwright also checks the browser's real font metrics.
    const size = Math.min(0.91 * width, height - 14 * uiFont, 52 * uiFont);
    const { minX, maxX, minZ, maxZ } = region.bounds;
    const center = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
    const fit = Math.max(maxX - minX, maxZ - minZ) * 1.05;
    const places = [...(region.places as ChartData['places']), ...ports, ...grounds, patrol];
    const layout = (view: ChartView) => {
      const { labels } = paintSheet(places, view, size);
      expect(labels).toHaveLength(places.length);
      return labels;
    };
    for (const zoom of [1 / 12, 0.16, 0.33, 0.64, 0.8, 1, 1.25, 1.5]) {
      const view = { center, spanM: fit * zoom, rotationRad: 0 };
      const labels = layout(view);
      expect(layout(view)).toEqual(labels);
      for (const port of ports) {
        const town = worldToCanvas(port.settlement, view, size, size);
        const label = labels[places.indexOf(port)]!;
        if (label.x > town.x + 1) expect(label.x - label.left).toBeCloseTo(town.x + 10);
        else {
          expect(label.x).toBeCloseTo(town.x);
          expect(label.y + label.descent).toBeLessThanOrEqual(town.y - 10 + 1e-8);
        }
      }
      labels.forEach((a, i) => {
        labels.slice(i + 1).forEach((b, j) => {
          const gapX = Math.max(b.x - b.left - a.x - a.right, a.x - a.left - b.x - b.right);
          const gapY = Math.max(b.y - b.ascent - a.y - a.descent, a.y - a.ascent - b.y - b.descent);
          const pair = `${places[i]!.name} and ${places[i + j + 1]!.name}, zoom ${zoom}`;
          expect(Math.max(gapX, gapY), pair).toBeGreaterThanOrEqual(6 - 1e-8);
        });
      });

      const panned = layout({ ...view, center: panChart(view, -137, 54, size, size) });
      for (const [i, label] of labels.entries()) {
        expect(panned[i]!.x - label.x).toBeCloseTo(-137);
        expect(panned[i]!.y - label.y).toBeCloseTo(54);
      }
    }
  });
});

describe('fishing ground names', () => {
  const ink = { left: 40, right: 40, ascent: 9, descent: 4 };
  const centre = { x: 300, y: 200, ...ink };

  it('sits under the circle when that line is free', () => {
    expect(placeGroundLabel(centre, 10, []).y).toBe(200 + 10 + 9 + 6);
    expect(placeGroundLabel(centre, 10, []).x).toBe(300);
  });

  it('keeps the normal line if ships obstruct every candidate', () => {
    const fleet = { ...centre, left: 150, right: 150, ascent: 50, descent: 50 };
    expect(placeGroundLabel(centre, 10, [], undefined, undefined, [fleet])).toEqual(placeGroundLabel(centre, 10, []));
  });

  it('moves beside its own circle instead of stacking down past a neighbour', () => {
    // A cape name already takes the line under the circle, as Capo dei Franti does at Secca dei Franti.
    const cape = { x: 300, y: 222, ...ink };
    const label = placeGroundLabel(centre, 10, [cape]);
    expect(label.x).toBe(300 + 10 + 6 + 40);
    expect(Math.abs(label.y - 200)).toBeLessThan(ink.ascent);
  });

  it('falls back to the nearest free line only when all four sides are taken', () => {
    const around = [
      { x: 300, y: 222, ...ink },
      { x: 356, y: 202, ...ink },
      { x: 300, y: 184, ...ink },
      { x: 244, y: 202, ...ink },
    ];
    const label = placeGroundLabel(centre, 10, around);
    expect(label.x).toBe(300);
    expect(label.y).toBeGreaterThan(222);
  });
});
