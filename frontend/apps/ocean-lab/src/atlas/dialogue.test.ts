import { expect, it } from 'vitest';
import { companies, hails } from '@shared/data/world/mediterranean/merchants.json';
import shipping from '@shared/data/world/mediterranean/shipping.json';
import { traffic } from '@shared/data/economy/rumours.json';
import { towns } from './directory';
import { npcReply } from './encounters';
import { feedingBout, isLampOpen, nearestOffshoreGround, offshoreGrounds, tavernSeaTip } from './fishing';
import { bulletin, type FoodReport } from './foodNews';
import { harbourTalk } from './harbourTalk';
import { inSentence } from './dialogue';
import { goodsById, trade } from './markets';
import { tavernTalk } from './portTalk';
import { tradeClues } from './tradeIndex';
import { trafficSample, type Contact } from './traffic';

const noon = Date.UTC(2026, 11, 13, 12);
const hour = 3600000;
const venice = towns.find((t) => t.id === 'gn-3164603')!;
const word = (id: string) => inSentence(id, goodsById.get(id)!.name);

it('gives Venice four distinct leads without changing destinations, goods or distances', () => {
  const clues = tradeClues(venice).slice(0, 4);
  expect(clues.map((g) => g.kind)).toEqual(['sell', 'sell', 'sell', 'source']);
  const openings = new Set<string>();
  for (let visit = 1; visit <= 6; visit++) {
    const talk = tavernTalk(venice, clues, noon, visit);
    expect(tavernTalk(venice, clues, noon, visit)).toEqual(talk);
    expect(talk.speciality).toContain('Venetian glass and round shot');
    expect(talk.advice).toMatch(/salt/i);
    expect(talk.advice).toContain('timber');
    openings.add(talk.advice);
    const patterns = talk.gossip.map(({ text, ...clue }, index) => {
      expect(clue).toEqual(clues[index]);
      expect(text).toContain(clue.name);
      expect(text).toContain(word(clue.commodity));
      return text.replace(clue.name, '{port}').replace(word(clue.commodity), '{good}');
    });
    expect(new Set(patterns).size).toBe(clues.length);
  }
  expect(openings.size).toBeGreaterThanOrEqual(5);
  expect(tavernTalk(venice, [], noon, 1).gossip).toEqual([]);
});

it('keeps actual local cargo and proper names in speech across all towns, by day and night', () => {
  expect(['glass', 'marble', 'carpets', 'leather', 'mastic', 'shot'].map(word)).toEqual([
    'Venetian glass',
    'Carrara marble',
    'Anatolian carpets',
    'Morocco leather',
    'Chios mastic',
    'round shot',
  ]);
  for (const town of towns) {
    const market = trade(town.id);
    for (const at of [noon, noon + 12 * hour]) {
      const talk = tavernTalk(town, [], at, 1);
      expect(talk.advice.toLowerCase(), town.name).toContain(word(market.export));
      expect(talk.advice, town.name).toContain(word(market.import));
      for (const id of market.makes) expect(talk.speciality).toContain(word(id));
      expect(talk.advice + talk.speciality + talk.sea).not.toMatch(/undefined|NaN|\d{4}|\{\w+\}/);
    }
  }
});

it('keeps the mark, bearing, fishing method and timely cues in each telling', () => {
  for (const at of [noon, noon + 12 * hour]) {
    const grounds = offshoreGrounds(at);
    for (const kind of ['shoal', 'bank', 'trolling-lane', 'lamp']) {
      const g = grounds.find(
        (g) => g.kind === kind && nearestOffshoreGround({ x: g.x, z: g.z - 1852 }, at).id === g.id,
      )!;
      const pos = { x: g.x, z: g.z - 1852 };
      const tips = [0, 1, 2].map((visit) => tavernSeaTip(pos, at, visit));
      for (const tip of tips) {
        expect(tip).toContain(g.name);
        expect(tip).toMatch(/nm [NESW]/);
        if (kind !== 'trolling-lane') expect(tip).toContain('1.0 nm N');
        if (kind === 'bank') {
          expect(tip).toMatch(/anchor/i);
          expect(tip).toContain(g.depthM + ' m');
        } else if (kind === 'shoal') {
          expect(tip).toContain(g.sea);
          expect(tip).toMatch(/Furl sails.*stow the oars.*below 1 kn.*no anchor/);
          expect(tip.includes('boiling')).toBe(feedingBout(g, at));
        } else if (kind === 'lamp') {
          expect(tip).toMatch(/heave to/i);
          expect(tip.includes('Wait for dusk')).toBe(!isLampOpen(g, at));
        } else {
          expect(tip).toMatch(/2 knots/);
          expect(tip).toMatch(/trail/i);
          expect(tip.includes('Birds')).toBe(feedingBout(g, at));
        }
      }
      if (!feedingBout(g, at)) expect(new Set(tips).size).toBeGreaterThan(1);
    }
  }
});

it('keeps the harbour log tied to its issue time while overdue ages advance', () => {
  const news = { port: venice.id, issuedAt: noon, arrivals: [], storms: [], relief: [], overdue: null };
  const talk = harbourTalk(news);
  const ship = { good: 'glass', ship: 'Dawn', held: true, dueAt: noon, ordinaryDueAt: noon - hour };
  expect(talk.inbound(ship.good)).toContain('Venetian glass');
  expect(talk.quiet).toContain(traffic.hours + ' hours');
  expect(talk.storm(0)).not.toBe(talk.storm(1));
  expect(talk.relief('grain', 0)).not.toBe(talk.relief('grain', 1));
  expect(talk.overdue(ship, '1 h ago')).toContain('hove to');
  expect(talk.overdue(ship, '1 h ago').replace('1 h ago', '2 h ago')).toEqual(talk.overdue(ship, '2 h ago'));
  expect(talk.overdue({ ...ship, held: false }, '2 h ago')).toContain('still on the way');
});

it('distinguishes the warning, famine and historical report without promising prices', () => {
  for (let i = 0; i < 12; i++) {
    const report: FoodReport = { source: 'tavern', observedAt: noon + i * hour, port: venice.id };
    const warning = bulletin({ ...report, severity: 'warning' });
    expect(warning).toMatch(/carts/i);
    expect(warning).not.toMatch(/famish|famine|premium|price/i);
    expect(bulletin(report, 0)).not.toEqual(bulletin(report, 1));
    expect(bulletin(report)).not.toMatch(/premium|pay|price/i);
    expect(bulletin({ ...report, source: 'harbour', severity: 'severe' })).toMatch(/^Harbour master · .*Venice/);
    expect(bulletin({ ...report, source: 'hail' })).toMatch(/when we|When we/);
  }
});

function shipAt(route: number, slot: number): Contact {
  const sample = trafficSample({ route, slot, startMs: 0 }, { x: 0, z: 0 }, noon);
  return { ...sample, id: sample.actorId, kind: 'NPC', speed: 5, hailing: false, range: 1000 };
}

it('uses the displayed role even on scheduled routes and keeps a greeting steady throughout a leg', () => {
  const roles = new Set([...companies.map((row) => row.role), ...shipping.routes.flatMap((r) => r.role ?? [])]);
  expect(new Set(Object.keys(hails))).toEqual(roles);
  const sailors = [
    ...Array.from({ length: 12 }, (_, slot) => shipAt(229, slot)),
    ...['Regional carrier', 'Long-haul trader'].map((role) =>
      shipAt(
        shipping.routes.findIndex((r) => r.role === role),
        0,
      ),
    ),
  ];
  expect(new Set(sailors.map((s) => s.passage!.role))).toEqual(roles);
  for (const ship of sailors) {
    const trip = ship.passage!;
    const pool = hails[trip.role as keyof typeof hails];
    const greetings = new Set<string>();
    for (let leg = 0; leg < 24; leg++) {
      const vessel = { ...ship, passage: { ...trip, departedAt: noon + leg * hour } };
      const line = npcReply(vessel, trip.faction, false, false);
      expect(pool).toContain(line.slice(1, -1));
      expect(npcReply({ ...vessel, range: 20, speed: 0 }, trip.faction, false, true)).toEqual(line);
      greetings.add(line);
      const tip = npcReply(vessel, trip.faction, true, false);
      expect(tip).toContain('prices');
      expect(tip).toContain(trip.faction === 'Merchants' ? trip.destination : trip.home);
      if (trip.faction === 'Merchants') expect(tip).toContain(word(trip.goods));
    }
    expect(greetings.size).toBeGreaterThanOrEqual(3);
  }
});

it('keeps rivals ignorant and never threatens with guns in shelter or from an unarmed deck', () => {
  for (let slot = 0; slot < 12; slot++) {
    const ship = shipAt(229, slot);
    const trip = ship.passage!;
    const rival = trip.faction === 'Merchants' ? 'Pirates' : 'Merchants';
    const armed = companies.find((c) => c.role === trip.role)!.armed;
    for (const exposed of [false, true]) {
      const answer = npcReply(ship, rival, false, exposed);
      expect(answer).toBeTruthy();
      expect(npcReply(ship, rival, true, exposed)).toBe(answer);
      expect(answer).not.toContain(trip.from);
      expect(answer).not.toContain(trip.destination);
      expect(answer).not.toContain(trip.home);
      if (trip.goods) expect(answer).not.toContain(word(trip.goods));
      expect(answer).not.toMatch(/prices|entry|silver|famine/i);
      if (!armed || !exposed) expect(answer).not.toMatch(/gun|broadside|fire|shoot/i);
    }
    expect(npcReply({ ...ship, kind: 'Captain' }, rival, false, true)).toBe('');
    expect(npcReply({ ...ship, kind: 'Guest' }, rival, false, true)).toBe('');
  }
});
