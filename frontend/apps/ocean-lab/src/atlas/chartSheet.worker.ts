import { paintSheet } from './chartEngraving';
import { loadOverview, type SheetSpec } from './chartPaint';
import { ChartRelief } from './chartRelief';
import { loadCoast } from './geography';

/** The relief and the engraver's letters, or one sheet to draw. */
export type SheetRequest = { grid: Uint8Array; font: string } | { spec: SheetSpec };

let relief: ChartRelief | undefined;
let letters: Promise<unknown> | undefined;
const surface = new OffscreenCanvas(1, 1);

async function loadLetters(url: string) {
  const face = new FontFace('Libre Caslon Text', `url(${url})`, { weight: '400 700' });
  (self as unknown as { fonts: FontFaceSet }).fonts.add(await face.load());
}

self.onmessage = async ({ data }: MessageEvent<SheetRequest>) => {
  if ('grid' in data) {
    letters = loadLetters(data.font).catch(() => undefined);
    relief = new ChartRelief(data.grid);
    // The chart opens around the ship, on the surveyed shore.
    void loadCoast().catch(() => undefined);
    return;
  }
  try {
    await Promise.all([data.spec.detailed ? loadCoast() : loadOverview(), letters]);
    paintSheet(surface, data.spec, relief);
    const picture = surface.transferToImageBitmap();
    self.postMessage(picture, { transfer: [picture] });
  } catch {
    self.postMessage(null);
  }
};
