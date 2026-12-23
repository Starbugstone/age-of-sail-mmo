import { loadOverview, paintSheet, shade, type Shading, type SheetSpec } from './chartPaint';
import { loadCoast } from './geography';

export type SheetRequest = { grid: Uint8Array } | { spec: SheetSpec };

let tint: Shading | undefined;
const surface = new OffscreenCanvas(1, 1);

self.onmessage = async ({ data }: MessageEvent<SheetRequest>) => {
  if ('grid' in data) {
    tint = {
      land: shade(data.grid, true, new OffscreenCanvas(1, 1)),
      water: shade(data.grid, false, new OffscreenCanvas(1, 1)),
    };
    // The chart opens around the ship, on the surveyed shore.
    void loadCoast().catch(() => undefined);
    return;
  }
  try {
    await (data.spec.detailed ? loadCoast() : loadOverview());
    paintSheet(surface, data.spec, tint);
    const picture = surface.transferToImageBitmap();
    self.postMessage(picture, { transfer: [picture] });
  } catch {
    self.postMessage(null);
  }
};
