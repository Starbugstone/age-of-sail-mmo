import type { Vec2 } from '@aos/contracts';
import { engraverFont, noise, type Layer } from './chartInk';
import { cartouche, compassRose, graticule, neatLine, rhumbLines, writeSeaNames, type Plate } from './chartOrnaments';
import { washSheet, type SheetSpec, type Surface } from './chartPaint';
import { hachures, type ChartRelief } from './chartRelief';
import { bounds } from './geography';
import { fieldPx } from './shoreDistance';

const { floor, round } = Math;

/** Draws a sheet of the great chart: the ground, and the engraving over it. */
export function paintSheet(surface: Surface, spec: SheetSpec, relief: ChartRelief | undefined) {
  const { center, density: d, pixelsPerM, opacity, width: w, height: h } = spec;
  const { layer, sea } = washSheet(surface, spec, relief);
  layer.scale(d, d);
  const scale = pixelsPerM / d;
  const plate: Plate = {
    width: w / d,
    height: h / d,
    scale,
    project: (p) => ({ x: w / d / 2 + (p.x - center.x) * scale, y: h / d / 2 - (p.z - center.z) * scale }),
  };
  layer.save();
  const a = plate.project({ x: bounds.minX, z: bounds.maxZ }),
    b = plate.project({ x: bounds.maxX, z: bounds.minZ });
  layer.beginPath();
  layer.rect(a.x, a.y, b.x - a.x, b.y - a.y);
  layer.clip();
  graticule(layer, plate);
  rhumbLines(layer, plate);
  if (relief && opacity > 0) {
    engraveHills(layer, plate, relief, center, d);
    soundings(layer, plate, relief, center, d, sea);
  }
  compassRose(layer, plate);
  writeSeaNames(layer, plate);
  layer.restore();
  neatLine(layer, plate);
  cartouche(layer, plate);
}

function engraveHills(ctx: Layer, { width, height, scale }: Plate, relief: ChartRelief, center: Vec2, density: number) {
  ctx.fillStyle = '#4a3018';
  ctx.globalAlpha = 0.72;
  // Many small paths: one of twenty thousand strokes takes ten times as long to fill.
  let strokes = new Path2D(),
    held = 0;
  const corner = { x: center.x - width / 2 / scale, z: center.z + height / 2 / scale };
  hachures(
    relief,
    corner,
    1 / scale,
    width,
    height,
    ([a, b, c, d, e, f]) => {
      strokes.moveTo(a, b);
      strokes.lineTo(c, d);
      strokes.lineTo(e, f);
      strokes.closePath();
      if (++held % 200) return;
      ctx.fill(strokes);
      strokes = new Path2D();
    },
    density,
  );
  ctx.fill(strokes);
  ctx.globalAlpha = 1;
}

/** Depths in fathoms, clear of the shore, on a scatter that keeps its place while the chart moves. */
function soundings(
  ctx: Layer,
  { width, height, scale }: Plate,
  relief: ChartRelief,
  center: Vec2,
  density: number,
  sea: Uint16Array,
) {
  const cell = 2 ** round(Math.log2(66 / scale));
  const left = center.x - width / 2 / scale,
    top = center.z + height / 2 / scale;
  ctx.fillStyle = '#39514f';
  ctx.globalAlpha = 0.62;
  ctx.font = `italic 500 9px ${engraverFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = round(width * density);
  for (let j = floor(-top / cell); j * cell < -top + height / scale; j++)
    for (let i = floor(left / cell); i * cell < left + width / scale; i++) {
      if (noise(i, j) < 0.36) continue;
      const wx = (i + 0.7 * noise(i, j + 7919)) * cell,
        wz = -(j + 0.7 * noise(i + 7919, j)) * cell;
      const x = (wx - left) * scale,
        y = (top - wz) * scale;
      const near = sea[round(y * density) * w + round(x * density)];
      if (near === undefined || near < 17 * density * fieldPx) continue;
      const depth = -relief.at(wx, wz, 2000);
      const fathoms = round(depth / 1.8288);
      // Shoal water reads the same for miles: a few figures say it.
      if (fathoms > 1 && (fathoms > 5 || noise(j, i) > 0.6)) ctx.fillText(String(fathoms), x, y);
    }
  ctx.globalAlpha = 1;
}
