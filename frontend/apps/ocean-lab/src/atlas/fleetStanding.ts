/** What the fleet standing plate says (FleetStanding.vue, docs/navigation-and-hud.md#fleet-standing-and-purse). */
export type Side = 'Pirates' | 'Neutral' | 'Merchants';

/**
 * The single place that names a score. Switch it to `standingStep` from factions.ts once that is on
 * develop (branch feat/neutral-standing): it answers the same shape, with the named steps.
 */
export function fleetStep(score: number): { side: Side; label: string } {
  const side = score < 0 ? 'Pirates' : score > 0 ? 'Merchants' : 'Neutral';
  return { side, label: side };
}

export const signedScore = (n: number) => (n > 0 ? '+' + n : n < 0 ? '−' + -n : '0');

/** Where the fleet stands on the scale, in percent from pirate (0) to merchant (100). */
export const scalePercent = (score: number) => (Math.max(-100, Math.min(100, score)) + 100) / 2;

const grouped = (value: number, digits: number) =>
  value.toLocaleString('en', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Every coin, for the panel and screen readers. */
export const exactSilver = (minor: number) => grouped(minor / 100, 2);

/**
 * At most seven or so characters for the plate: exact below 10,000 silver, then whole silver, then
 * millions. Rounded down, so it never shows silver the captain does not have.
 */
export function plateSilver(minor: number) {
  if (minor < 1_000_000) return (minor / 100).toFixed(2);
  if (minor < 100_000_000) return grouped(Math.floor(minor / 100), 0);
  const millions = Math.floor(minor / 1_000_000) / 100;
  return (millions < 1000 ? millions.toFixed(2) : grouped(Math.floor(millions), 0)) + 'M';
}

/** A change beside its value: the arrow says the direction without colour. */
export const silverChange = (delta: number) => (delta > 0 ? '▲ ' : '▼ ') + plateSilver(Math.abs(delta));
export const scoreChange = (delta: number) => (delta > 0 ? '▲ ' : '▼ ') + Math.abs(delta);

/** One quiet sentence per change for screen readers. */
export function changeSentence(score: { now?: number; delta: number }, purse: { now?: number; delta: number }) {
  const lines = [];
  if (purse.delta && purse.now !== undefined)
    lines.push(
      `Purse ${purse.delta > 0 ? 'up' : 'down'} ${exactSilver(Math.abs(purse.delta))} to ${exactSilver(purse.now)} silver.`,
    );
  if (score.delta && score.now !== undefined)
    lines.push(
      `Fleet standing ${score.delta > 0 ? 'up' : 'down'} ${Math.abs(score.delta)}: ${fleetStep(score.now).label}, ${signedScore(score.now)}.`,
    );
  return lines.join(' ');
}
