// The lab's recorded sounds stay in step with their manifest, the files on disk and the provenance
// document. Decoding is checked in a browser by the "sound" journey (e2e/journeys.spec.ts).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOOP_KINDS, ONE_SHOT_KINDS, SAILING_SOUNDS, SOUND_SOURCES, soundCredits } from '@aos/audio';

const audioDir = new URL('../public/assets/audio/', import.meta.url);
const provenance = readFileSync(new URL('../../../../docs/provenance/audio.md', import.meta.url), 'utf8');

describe('recorded sailing sounds', () => {
  it('ships exactly the files in the manifest', () => {
    const onDisk = readdirSync(audioDir)
      .filter((f) => f.endsWith('.mp3'))
      .sort();
    expect(onDisk).toEqual(SAILING_SOUNDS.map((s) => s.file).sort());
    for (const s of SAILING_SOUNDS) expect(statSync(new URL(s.file, audioDir)).size, s.file).toBeGreaterThan(1000);
  });

  it('keeps the audio small enough for plain git (under 4.5 MiB in total)', () => {
    const total = SAILING_SOUNDS.reduce((sum, s) => sum + statSync(new URL(s.file, audioDir)).size, 0);
    expect(total).toBeLessThan(4.5 * 1024 * 1024);
  });

  it('has one loop per ambience layer and several variants per one-shot', () => {
    for (const kind of LOOP_KINDS) {
      const files = SAILING_SOUNDS.filter((s) => s.kind === kind);
      expect(files, kind).toHaveLength(1);
      expect(files[0]!.seamSec, kind).toBeGreaterThan(0);
    }
    for (const kind of ONE_SHOT_KINDS) {
      expect(SAILING_SOUNDS.filter((s) => s.kind === kind).length, kind).toBeGreaterThanOrEqual(2);
    }
  });

  it('uses only CC0 or attributed CC BY sources, each credited in docs/provenance/audio.md with every file', () => {
    const used = new Set(SAILING_SOUNDS.map((s) => s.source));
    expect([...used].sort()).toEqual(Object.keys(SOUND_SOURCES).sort());
    for (const id of used) {
      const src = SOUND_SOURCES[id];
      expect(['CC0 1.0', 'CC BY 4.0']).toContain(src.licence);
      expect(provenance, `${id} page`).toContain(src.page);
      expect(provenance, `${id} author`).toContain(src.author);
    }
    for (const s of SAILING_SOUNDS) expect(provenance, s.file).toContain(s.file);
  });

  it('lists every file in the in-lab credits', () => {
    const files = soundCredits().flatMap((c) => c.files.map((f) => f.file));
    expect(files.sort()).toEqual(SAILING_SOUNDS.map((s) => s.file).sort());
  });
});
