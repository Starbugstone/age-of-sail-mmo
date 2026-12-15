import { describe, expect, it } from 'vitest';
import { eventInfo, eventNote, parseEvent, parseEvents, soloTownEvents, span } from './eventNotes';
import { createRegionalEvents, regionPorts } from './regionalEvents';

/** 2026-12-15 00:00 UTC in half-hour ticks. */
const DAY = 998_496;
const H = 3_600_000;
const events = createRegionalEvents();

describe('regional event notes', () => {
  const e = events.between(DAY, DAY + 48 * 10)[0]!;
  const info = eventInfo(e, e.start * 1_800_000);

  it('reads the server shape and drops malformed entries', () => {
    expect(parseEvent(JSON.parse(JSON.stringify(info)))).toEqual(info);
    expect(parseEvents([info, { ...info, startMs: 'soon' }, null, { ...info, label: '' }])).toEqual([info]);
    expect(parseEvents('nope')).toEqual([]);
  });

  it('says what moves, by how much and when it eases, in words', () => {
    expect(span(20 * H)).toBe('about 20 h');
    expect(span(49 * H)).toBe('about 2 days');
    const note = eventNote(info, info.startMs + 60_000);
    expect(note.startsWith(info.label + ' · ' + info.regionName + ': prices ')).toBe(true);
    expect(note).toContain('building up for about 6 h');
    expect(eventNote(info, info.fullMs + 1)).toContain('easing in');
    expect(eventNote(info, info.easeMs + 1)).toContain('over in');
    const sign = (pct: number) => (pct < 0 ? '−' : '+') + Math.abs(pct) + '%';
    expect(note).toContain('prices ' + sign(e.valuePercent) + ', supply ' + sign(e.targetPercent));
  });

  it('lists the events in force at a town for solo boards', () => {
    const port = regionPorts(e.region)[0]!;
    expect(soloTownEvents(port, (e.start - 1) * 1_800_000, events).map((x) => x.key)).not.toContain(e.key);
    expect(soloTownEvents(port, (e.start + 3) * 1_800_000, events).map((x) => x.key)).toContain(e.key);
    expect(soloTownEvents(port, (e.start + 3) * 1_800_000)).toEqual([]);
  });
});
