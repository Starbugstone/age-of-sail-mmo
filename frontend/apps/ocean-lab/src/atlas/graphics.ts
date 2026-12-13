import type { QualityPreset } from '@aos/contracts';

export type GraphicsChoice = QualityPreset | 'auto';

const key = 'maestrale.graphics.v1';
const choice = (value: string | null) =>
  value === 'low' || value === 'medium' || value === 'high' || value === 'auto' ? value : undefined;

export function initialGraphics(override: string | null): GraphicsChoice {
  try {
    return choice(override) ?? choice(localStorage.getItem(key)) ?? 'auto';
  } catch {
    return 'auto';
  }
}

export function saveGraphics(value: GraphicsChoice) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The chosen preset still applies for this voyage when browser storage is blocked.
  }
}

// A startup hint from the active WebGL adapter. A masked name says nothing about performance.
export function recommendGraphics(renderer: string): QualityPreset {
  if (/swiftshader|llvmpipe|softpipe|swrast|software rasterizer|basic render driver/i.test(renderer)) return 'low';
  if (/\b(?:Mali-(?:4\d\d|T\d+|G3[01])|Adreno(?: \(TM\))? [345]\d\d|Intel.*HD Graphics [234]\d{3})\b/i.test(renderer))
    return 'low';

  if (/\b(?:RTX|GTX (?:9[78]0|10[678]0|16[56]0)|Arc(?:\(TM\))? [AB][57]\d\d)\b/i.test(renderer)) return 'high';
  if (/\bRadeon.*\bRX (?:5[78]0|[5-9][6-9]\d\d)\b/i.test(renderer)) return 'high';
  if (/\bApple M\d+\b/i.test(renderer)) return 'high';

  return 'medium';
}
