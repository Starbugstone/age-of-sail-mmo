/**
 * Build-time only (vite.config.ts and its test; Node, never the browser bundle). The rules version the
 * server compares with `X-Rules-Version` (docs/api.md#captain): the first 12 hex digits of SHA-256 over
 * "<path>\n<sha256 hex of the file bytes>\n" for each rules file under shared/data, in byte order of its path.
 * Keep the list equal to App\Captain\CaptainCatalog::RULES_FILES.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const RULES_FILES = [
  'captain/wardrobe.json',
  'economy/commodities.json',
  'economy/lab-shipyard.json',
  'economy/lab-trade.json',
  'economy/online-interim.json',
  'economy/settlements.json',
];

const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');

export function rulesFiles(sharedDataDir: string): string[] {
  const ships = readdirSync(join(sharedDataDir, 'ships'))
    .filter((name) => name.endsWith('.json'))
    .map((name) => `ships/${name}`);
  return [...RULES_FILES, ...ships].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function rulesVersion(sharedDataDir: string): string {
  const joined = rulesFiles(sharedDataDir)
    .map((path) => `${path}\n${sha256(readFileSync(join(sharedDataDir, path)))}\n`)
    .join('');
  return sha256(joined).slice(0, 12);
}
