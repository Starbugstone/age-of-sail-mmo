import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RULES_FILES, rulesFiles, rulesVersion } from './rulesVersion';

const shared = fileURLToPath(new URL('../../../../../shared/data', import.meta.url));
const catalog = readFileSync(
  fileURLToPath(new URL('../../../../../backend/src/Captain/CaptainCatalog.php', import.meta.url)),
  'utf8',
);

describe('rulesVersion', () => {
  it('hashes the same file list as the server', () => {
    const block = /RULES_FILES = \[([^\]]*)\]/.exec(catalog)?.[1] ?? '';
    expect([...block.matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual(RULES_FILES);
    expect(catalog).toContain("'ships/*.json'");
    const files = rulesFiles(shared);
    expect(files).toEqual([...files].sort());
    expect(files.some((f) => f.startsWith('ships/'))).toBe(true);
  });

  it('is 12 lower-case hex digits and stable', () => {
    expect(rulesVersion(shared)).toMatch(/^[0-9a-f]{12}$/);
    expect(rulesVersion(shared)).toBe(rulesVersion(shared));
  });
});
