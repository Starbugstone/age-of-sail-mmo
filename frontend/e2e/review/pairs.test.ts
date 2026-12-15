import { describe, expect, it } from 'vitest';
import { HARNESS, closeEnough, refusal, sameRequest, type Capture, type Skipped } from './pairs';
import { loadShots } from './shots';

const list = loadShots();
const shot = list.shots.find((s) => s.id === 'venice-approach')!;
const framing = {
  pos: { x: -232997.31, z: 827240.52 },
  headingDeg: 315,
  utcMs: 1782050405000,
  hudHidden: true,
  camera: { zoom: 0.19, fovRad: 0.8, eye: [51.3158912, 22.1861782, -40.25] },
};
const capture = (over: Partial<Capture> = {}): Capture => ({
  harness: HARNESS,
  id: shot.id,
  preset: 'high',
  label: 'a1b2c3d',
  commit: 'a1b2c3d',
  definition: shot,
  viewport: list.viewport,
  url: 'http://ocean-lab:5174/?shot=1',
  framing,
  counters: { drawCalls: 48, activeMeshes: 36 },
  renderer: 'SwiftShader',
  capturedAtUtc: '2026-12-15T22:00:00.000Z',
  seconds: { load: 8, settle: 30, screenshot: 20, total: 60 },
  ...over,
});
const moved = (change: (f: typeof framing) => void) => {
  const copy = structuredClone(framing);
  change(copy);
  return capture({ framing: copy, label: 'e4f5a6b', commit: 'e4f5a6b' });
};

describe('pairing two captures', () => {
  it('pairs the same shot rendered on two commits, whatever it cost', () => {
    const after = capture({
      label: 'e4f5a6b',
      commit: 'e4f5a6b',
      counters: { drawCalls: 61, activeMeshes: 40 },
      capturedAtUtc: '2026-12-16T09:00:00.000Z',
      seconds: { load: 1, settle: 2, screenshot: 3, total: 6 },
    });
    expect(refusal(capture(), after)).toEqual([]);
  });

  it('allows float noise in what the page read back', () => {
    expect(
      refusal(
        capture(),
        moved((f) => (f.camera.zoom += 4e-7)),
      ),
    ).toEqual([]);
    expect(
      refusal(
        capture(),
        moved((f) => (f.utcMs += 0.0003)),
      ),
    ).toEqual([]);
    expect(closeEnough(827240.52, 827240.5200003)).toBe(true);
    expect(closeEnough(827240.52, 827240.53)).toBe(false);
  });

  it('refuses a camera that moved', () => {
    // The drift that an early run of this harness had at Venice: 6 cm of camera height.
    const reasons = refusal(
      capture(),
      moved((f) => (f.camera.eye[1] = 22.2434787)),
    );
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toContain('read back a different framing');
    expect(reasons[0]).toContain('framing.camera.eye.1: 22.1861782 → 22.2434787');
  });

  it('refuses a changed lens, a shown HUD and a ship elsewhere', () => {
    expect(
      refusal(
        capture(),
        moved((f) => (f.camera.fovRad = 0.7)),
      )[0],
    ).toContain('framing.camera.fovRad: 0.8 → 0.7');
    expect(
      refusal(
        capture(),
        moved((f) => (f.hudHidden = false)),
      )[0],
    ).toContain('framing.hudHidden: true → false');
    expect(
      refusal(
        capture(),
        moved((f) => (f.pos.x += 0.01)),
      )[0],
    ).toContain('framing.pos.x');
  });

  it('refuses a reading that one side lacks', () => {
    const { hudHidden: _gone, ...less } = framing;
    expect(refusal(capture(), capture({ framing: less }))[0]).toContain('framing.hudHidden: present → missing');
  });

  it('refuses a shot whose definition changed, even by one parameter', () => {
    const redefined = { ...shot, params: { ...shot.params, zoom: 0.2 } };
    const reasons = refusal(capture(), capture({ definition: redefined }));
    expect(reasons[0]).toContain('the shot definition differs');
    expect(reasons[0]).toContain('definition.params.zoom: 0.19 → 0.2');
  });

  it('refuses another shot, preset, viewport or runner', () => {
    expect(refusal(capture(), capture({ preset: 'medium' }))[0]).toContain('not the same shot');
    expect(refusal(capture(), capture({ id: 'venice' }))[0]).toContain('not the same shot');
    expect(refusal(capture(), capture({ viewport: { width: 1280, height: 720 } }))[0]).toContain('viewport.height');
    expect(refusal(capture(), capture({ harness: HARNESS + 1 }))[0]).toContain('different runners');
  });
});

describe('reusing a capture', () => {
  it('keeps a capture of the same shot at the same commit', () => {
    expect(sameRequest(capture(), shot, 'high', 'a1b2c3d', list.viewport)).toBe(true);
  });

  it('renders again for another commit, preset, shot definition, viewport or runner', () => {
    expect(sameRequest(capture(), shot, 'high', 'e4f5a6b', list.viewport)).toBe(false);
    expect(sameRequest(capture(), shot, 'medium', 'a1b2c3d', list.viewport)).toBe(false);
    const redefined = { ...shot, crops: [{ name: 'ship', x: 0, y: 0, w: 100, h: 100 }] };
    expect(sameRequest(capture(), redefined, 'high', 'a1b2c3d', list.viewport)).toBe(false);
    expect(sameRequest(capture(), shot, 'high', 'a1b2c3d', { width: 1280, height: 720 })).toBe(false);
    expect(sameRequest(capture({ harness: HARNESS - 1 }), shot, 'high', 'a1b2c3d', list.viewport)).toBe(false);
  });

  it('never reuses uncommitted work', () => {
    const dirty = capture({ commit: 'a1b2c3d-dirty' });
    expect(sameRequest(dirty, shot, 'high', 'a1b2c3d-dirty', list.viewport)).toBe(false);
  });

  it('remembers that a commit has no capture hook', () => {
    const skipped: Skipped = {
      harness: HARNESS,
      id: shot.id,
      preset: 'high',
      label: '2821a58',
      commit: '2821a58',
      skipped: 'no-capture-hook',
      reason: 'Commit 2821a58 predates the game capture hook.',
    };
    expect(sameRequest(skipped, shot, 'high', '2821a58', list.viewport)).toBe(true);
  });
});
