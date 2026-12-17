import { describe, expect, it } from 'vitest';
import { captureShot } from '../../apps/ocean-lab/src/atlas/captureShot';
import { parseLabParams } from '../../apps/ocean-lab/src/testParams';
import { loadShots, selectShots, shotListProblems, shotQuery, type Shot, type ShotList } from './shots';

const list = loadShots();
const ids = (shots: readonly Shot[]) => shots.map((shot) => shot.id);

describe('the review shot list', () => {
  it('is usable as committed', () => {
    expect(shotListProblems(list)).toEqual([]);
    expect(list.viewport).toEqual({ width: 1600, height: 900 });
    // Medium is the tight preset and has no ship shadow or mirror; High has both.
    expect(list.presets).toEqual(['high', 'medium']);
  });

  it('covers sea, ship, shore, town and land in both scenes', () => {
    for (const subject of ['sea', 'ship', 'shore', 'town', 'land'])
      expect(list.shots.filter((shot) => shot.subjects.includes(subject)).length, subject).toBeGreaterThanOrEqual(5);
    // The nine concept framings of e2e/support/scenarios.ts.
    expect(new Set(list.shots.map((shot) => shot.concept).filter(Boolean)).size).toBe(9);
    // The six Mediterranean framings of the second audit.
    for (const id of ['tyrrhenian', 'squall', 'quarter', 'headland', 'venice', 'hills'])
      expect(list.shots.find((shot) => shot.id === id)?.scene, id).toBe('game');
    expect(list.shots.filter((shot) => shot.scene === 'lab').length).toBe(13);
    expect(list.shots.filter((shot) => shot.scene === 'game').length).toBe(20);
  });

  it('gives the game only parameters its capture hook accepts', () => {
    for (const shot of list.shots.filter((s) => s.scene === 'game'))
      for (const preset of list.presets) {
        const read = captureShot('?' + shotQuery(shot, preset), false);
        expect(read, shot.id).not.toBeNull();
        expect(read!.paused, shot.id).toBe(true);
        expect(read!.hud, shot.id).toBe(false);
      }
  });

  it('gives the island fixture only parameters it accepts', () => {
    for (const shot of list.shots.filter((s) => s.scene === 'lab')) {
      const { params, warnings } = parseLabParams(new URLSearchParams(shotQuery(shot, 'high')));
      expect(warnings, shot.id).toEqual([]);
      expect(params.paused, shot.id).toBe(true);
      expect(params.quality, shot.id).toBe('high');
    }
  });

  it('names what is wrong with a list', () => {
    const [first, second] = list.shots as [Shot, Shot];
    const game = list.shots.find((shot) => shot.scene === 'game')!;
    const broken: ShotList = {
      ...list,
      shots: [
        first,
        { ...second, id: first.id },
        { ...first, id: 'Bad Id', subjects: ['weather'], crops: [{ name: 'off', x: 1000, y: 0, w: 700, h: 900 }] },
        { ...first, id: 'unpinned', params: { paused: 0, quality: 'high' } },
        { ...game, id: 'loose', params: { pos: '1,2', paused: 1 }, step: 900 },
      ],
    };
    const problems = shotListProblems(broken).join('\n');
    expect(problems).toContain(`shot "${first.id}": the id is used twice`);
    expect(problems).toContain('shot "Bad Id": the id must be lower-case words and dashes');
    expect(problems).toContain('unknown subject "weather"');
    expect(problems).toContain('crop "off" is outside the 1600×900 capture');
    expect(problems).toContain('shot "unpinned": "quality" is set by the runner');
    expect(problems).toContain('shot "unpinned": an island shot must pin "hour"');
    expect(problems).toContain('shot "unpinned": an island shot must be paused');
    expect(problems).toContain('shot "loose": a game shot must pin "utc"');
    expect(problems).toContain('shot "loose": a game shot is always paused');
    expect(problems).toContain('shot "loose": step must be 0 to 600 seconds');
  });
});

describe('choosing shots for a run', () => {
  it('takes everything by default', () => {
    const all = selectShots(list, {});
    expect(all.shots.length).toBe(list.shots.length);
    expect(all.presets).toEqual(['high', 'medium']);
  });

  it('filters by id, subject, scene and preset', () => {
    expect(ids(selectShots(list, { ids: 'quarter, venice' }).shots)).toEqual(['quarter', 'venice']);
    const ship = selectShots(list, { subject: 'ship' }).shots;
    expect(ship.length).toBeGreaterThan(5);
    expect(ship.every((shot) => shot.subjects.includes('ship'))).toBe(true);
    const either = selectShots(list, { subject: 'town,land' }).shots;
    expect(either.every((shot) => shot.subjects.some((s) => s === 'town' || s === 'land'))).toBe(true);
    expect(selectShots(list, { scene: 'lab' }).shots.every((shot) => shot.scene === 'lab')).toBe(true);
    expect(selectShots(list, { subject: 'ship', scene: 'game', presets: 'medium' }).presets).toEqual(['medium']);
  });

  it('refuses a name that matches nothing rather than rendering nothing', () => {
    expect(() => selectShots(list, { ids: 'venice,atlantis' })).toThrow('atlantis');
    expect(() => selectShots(list, { subject: 'boats' })).toThrow('boats');
    expect(() => selectShots(list, { scene: 'ocean' })).toThrow('lab or game');
    expect(() => selectShots(list, { presets: 'ultra' })).toThrow('low, medium, high');
    expect(() => selectShots(list, { ids: 'chart', subject: 'ship' })).toThrow('matches no shot');
  });
});
