import type { QualityPreset } from '@aos/contracts';
import type { Plan } from '../atlas/town';
import { townArt } from '../atlas/townArt';
import { buffers } from '../atlas/transfer';

self.onmessage = ({ data }: MessageEvent<{ plan: Plan; quality: QualityPreset }>) => {
  const art = townArt(data.plan, data.quality);
  self.postMessage(art, { transfer: buffers(art) });
};
