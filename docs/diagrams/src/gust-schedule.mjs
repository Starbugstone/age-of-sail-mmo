// Generates docs/diagrams/gust-schedule.svg from the real gust schedule and HUD cue code.
// Run from the repository root with Node 24 (native TypeScript type stripping):
//   node docs/diagrams/src/gust-schedule.mjs
// Both imported modules use type-only imports, so Node can load them without a build step.
//
// Every label is measured from the samples the curve is drawn from. Nothing here re-implements
// the schedule, so a change to the hash or the lobe shape in gusts.ts cannot leave a stale label.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { effectiveWind } from '../../../frontend/packages/sailing-model/src/gusts.ts';
import { windCues } from '../../../frontend/apps/ocean-lab/src/windCues.ts';

// The fixture used by frontend/packages/sailing-model/src/gusts.test.ts, with the lab's
// region ID and wave seed (shared/data/ocean/weather.json seed 17491).
const snapshot = {
  regionId: 'lab-region',
  revision: 12,
  waveSeed: 17491,
  effectiveAtMs: 0,
  seaState: 'rough',
  wind: { fromRad: 0, speedMs: 12 },
};
const MEAN = snapshot.wind.speedMs;
const BLOCK = 600;
const PAIR = 150;
const LOBE = 75;
const STEP = 0.5; // plateaus and ramps are multiples of 0.5 s, so this grid lands on every corner
const gust = (t) => effectiveWind(snapshot, t).gust;

// The plotted samples. Everything below reads this array.
const samples = [];
for (let i = 0; i <= BLOCK / STEP; i++) samples.push([i * STEP, gust(i * STEP)]);

// Measure each 75 s lobe from the samples: its extreme, and where the curve sits on it.
const lobes = [];
for (let n = 0; n < BLOCK / LOBE; n++) {
  const t0 = n * LOBE;
  const inside = samples.filter(([t]) => t > t0 && t < t0 + LOBE);
  const peak = inside.reduce((best, [, m]) => (Math.abs(m - 1) > Math.abs(best - 1) ? m : best), 1);
  const flat = inside.filter(([, m]) => m === peak).map(([t]) => t);
  const from = flat[0];
  const to = flat[flat.length - 1];
  lobes.push({ t0, peak, sign: Math.sign(peak - 1), from, to, plateau: to - from, rampIn: from - t0, rampOut: t0 + LOBE - to });
}

// Numerical block mean, to print on the figure.
let sum = 0;
const fine = 0.01;
for (let i = 0; i < BLOCK / fine; i++) sum += gust((i + 0.5) * fine);
const blockMean = (sum * fine) / BLOCK;

// The figure states the documented schedule (docs/wind-physics.md §10), so refuse to draw one that breaks it.
const check = (ok, message) => {
  if (!ok) throw new Error(`gust-schedule.mjs: ${message}`);
};
for (const [n, l] of lobes.entries()) {
  check(l.sign !== 0, `lobe ${n} is flat`);
  check(l.rampIn === l.rampOut, `lobe ${n} has unequal ramps ${l.rampIn} and ${l.rampOut}`);
  check(l.plateau >= 35 && l.plateau <= 70, `lobe ${n} plateau ${l.plateau} s is outside 35–70 s`);
  check(l.peak >= 0.85 - 1e-12 && l.peak <= 1.15 + 1e-12, `lobe ${n} peak ${l.peak} is outside ×0.85–1.15`);
  check(gust(l.t0) === 1, `lobe ${n} does not start at ×1.00`);
}
for (let p = 0; p < BLOCK / PAIR; p++) {
  const [a, b] = [lobes[2 * p], lobes[2 * p + 1]];
  check(a.sign === -b.sign, `pair ${p} lobes have the same sign`);
  check(Math.abs(a.peak - 1 + (b.peak - 1)) < 1e-12 && a.plateau === b.plateau, `pair ${p} lobes are not mirror images`);
}
check(Math.abs(blockMean - 1) < 1e-6, `block mean ${blockMean} is not 1`);

// Plot frame. The right margin holds the m/s scale and the labels of the three reference lines.
const W = 1160;
const H = 800;
const X0 = 96;
const X1 = 920;
const Y_TOP = 166;
const Y_BOT = 486;
const LO = 0.76;
const HI = 1.24;
const px = (t) => X0 + ((X1 - X0) * t) / BLOCK;
const py = (m) => Y_BOT - ((Y_BOT - Y_TOP) * (m - LO)) / (HI - LO);
const f = (v) => (Math.round(v * 10) / 10).toString();
const sec = (v) => `${f(v)} s`;

// Curve: every plateau corner and lobe boundary, and one point per second along the ramps.
const corner = (i) => i === 0 || i === samples.length - 1 || (samples[i - 1][1] === samples[i][1]) !== (samples[i + 1][1] === samples[i][1]);
const kept = samples.filter(([t, m], i) => corner(i) || (t % 1 === 0 && !(samples[i - 1][1] === m && samples[i + 1][1] === m)));
const curve = kept.map(([t, m], i) => `${i ? 'L' : 'M'}${f(px(t))} ${f(py(m))}`).join('');
const fill = `${curve}L${f(px(BLOCK))} ${f(py(1))}L${f(px(0))} ${f(py(1))}Z`;

// HUD gale cue, evaluated at the HUD's 10 Hz with the real Schmitt trigger.
let cues = { gale: false, irons: false, luffing: false };
const galeSpans = [];
let start = null;
for (let i = 0; i <= BLOCK * 10; i++) {
  const t = i / 10;
  cues = windCues(cues, MEAN * gust(t), Math.PI / 2, (36 * Math.PI) / 180, 1, 'full');
  if (cues.gale && start === null) start = t;
  if ((!cues.gale || i === BLOCK * 10) && start !== null) {
    galeSpans.push([start, t]);
    start = null;
  }
}

const out = [];
const push = (s) => out.push(s);
push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">`);
push(`<title id="t">Gust schedule: one ten-minute block</title>`);
push(
  `<desc id="d">Speed multiplier from effectiveWind for region lab-region, revision 12, wave seed 17491, mean wind 12 m/s in a rough sea, UTC 0 to 600 s. Four 150 s pairs, each a gust lobe and a lull lobe of equal area, so the block mean is ${blockMean.toFixed(4)}. ${lobes
    .filter((_, n) => n % 2 === 0)
    .map((l, p) => `Pair ${p}: ${l.sign > 0 ? 'gust' : 'lull'} first, ±${Math.abs(l.peak - 1).toFixed(2)}, ${sec(l.plateau)} plateaus, ${sec(l.rampIn)} ramps.`)
    .join(' ')} Horizontal lines mark the 12 m/s gale threshold and the HUD gale cue thresholds of 12.5 m/s on and 11.5 m/s off. A strip shows when the cue is displayed. Generated by docs/diagrams/src/gust-schedule.mjs.</desc>`,
);
push(`<defs><style>
.t{font:bold 22px Georgia,'Times New Roman',serif;fill:#2b2620}
.c{font:italic 13.5px Georgia,'Times New Roman',serif;fill:#5a4a35}
.h{font:bold 14px Georgia,'Times New Roman',serif;fill:#2b2620}
.l{font:13px Georgia,'Times New Roman',serif;fill:#2b2620}
.s{font:12px Georgia,'Times New Roman',serif;fill:#4a3f31}
.m{font:12px 'Courier New',Courier,monospace;fill:#2b2620}
.g{stroke:#b9a782;stroke-width:.8;fill:none}
.ink{stroke:#2b2620;fill:none}
</style>
<pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="#9a3b26" stroke-width="1" opacity=".45"/></pattern>
</defs>`);
push(`<rect width="${W}" height="${H}" fill="#f3ead3"/>`);
push(`<rect x="10" y="10" width="${W - 20}" height="${H - 20}" class="ink" stroke-width="2"/><rect x="15" y="15" width="${W - 30}" height="${H - 30}" class="ink" stroke-width=".7"/>`);
push(`<text x="40" y="50" class="t">Gust schedule: one ten-minute block</text>`);
push(
  `<text x="40" y="73" class="c">effectiveWind(snapshot, utc) for lab-region, revision 12, seed 17491, mean 12 m/s, rough sea. Speed only; direction is unchanged.</text>`,
);

// Pair headers, from the measured lobes.
for (let p = 0; p < BLOCK / PAIR; p++) {
  const l = lobes[2 * p];
  const x = f(px(p * PAIR + LOBE));
  push(`<text x="${x}" y="${Y_TOP - 30}" class="h" text-anchor="middle">pair ${p}: ±${Math.abs(l.peak - 1).toFixed(2)}</text>`);
  push(`<text x="${x}" y="${Y_TOP - 12}" class="s" text-anchor="middle">${sec(l.plateau)} plateaus, ${sec(l.rampIn)} ramps</text>`);
}

// Gale band above 12 m/s (the §6 sail-efficiency loss), hatched.
push(`<rect x="${X0}" y="${Y_TOP}" width="${X1 - X0}" height="${f(py(1) - Y_TOP)}" fill="url(#hatch)" opacity=".55"/>`);
// Grid. The m/s scale skips the rows that sit next to a labelled reference line.
for (let m = 0.8; m <= 1.201; m += 0.05) {
  const y = f(py(m));
  push(`<line x1="${X0}" y1="${y}" x2="${X1}" y2="${y}" class="g"/>`);
  push(`<text x="${X0 - 8}" y="${f(py(m) + 4)}" class="m" text-anchor="end">×${m.toFixed(2)}</text>`);
  if (Math.abs(m - 1) > 0.075) push(`<text x="${X1 + 10}" y="${f(py(m) + 4)}" class="m">${(MEAN * m).toFixed(1)} m/s</text>`);
}
for (let t = 0; t <= BLOCK; t += LOBE) {
  const x = f(px(t));
  const major = t % PAIR === 0;
  push(`<line x1="${x}" y1="${Y_TOP}" x2="${x}" y2="${Y_BOT}" stroke="#2b2620" stroke-width="${major ? 1.1 : 0.6}" ${major ? '' : 'stroke-dasharray="3 4"'}/>`);
  push(`<text x="${x}" y="${Y_BOT + 18}" class="m" text-anchor="middle">${t}</text>`);
}
push(`<text x="${(X0 + X1) / 2}" y="${Y_BOT + 38}" class="s" text-anchor="middle">server UTC, seconds into the block · pair = floor(utc ÷ 150) · solid lines: pair boundaries · dashed: lobe boundaries</text>`);
push(`<text x="${(X0 + X1) / 2}" y="${Y_BOT + 55}" class="s" text-anchor="middle">Each 75 s lobe is a plateau between two equal smoothstep ramps. The two lobes of a pair have equal and opposite area.</text>`);
push(`<text x="${X0 - 62}" y="${(Y_TOP + Y_BOT) / 2}" class="s" text-anchor="middle" transform="rotate(-90 ${X0 - 62} ${(Y_TOP + Y_BOT) / 2})">speed multiplier (gust)</text>`);
push(`<text x="${X1 + 10}" y="${Y_TOP - 12}" class="s">true wind speed</text>`);

// Curve and its area against the mean.
push(`<path d="${fill}" fill="#2f5d73" opacity=".13"/>`);

// Reference lines, labelled in the right margin so no label sits on the curve.
const hline = (m, dash, label) => {
  push(`<line x1="${X0}" y1="${f(py(m))}" x2="${X1 + 6}" y2="${f(py(m))}" stroke="#2b2620" stroke-width="1.3" stroke-dasharray="${dash}"/>`);
  push(`<text x="${X1 + 10}" y="${f(py(m) + 4)}" class="s"><tspan class="m">${(MEAN * m).toFixed(1)} m/s</tspan> ${label}</text>`);
};
hline(12.5 / MEAN, '9 4', 'gale cue shows above');
hline(1, '2 3', 'mean; gale band above');
hline(11.5 / MEAN, '9 4', 'gale cue clears below');
push(`<path d="${curve}" stroke="#2f5d73" stroke-width="2.4" fill="none" stroke-linejoin="round"/>`);

// Lobe annotations: a bracket over the measured plateau, then the peak on a plate clear of the grid.
const plate = (x, y, w, h) => push(`<rect x="${f(x - w / 2)}" y="${f(y)}" width="${w}" height="${h}" rx="3" fill="#f3ead3" opacity=".92"/>`);
for (const l of lobes) {
  const up = l.sign > 0;
  const yPeak = py(l.peak);
  const xa = px(l.from);
  const xb = px(l.to);
  const xm = (xa + xb) / 2;
  const yb = up ? yPeak - 9 : yPeak + 9;
  push(`<path d="M${f(xa)} ${f(yb - 4)}V${f(yb + 4)}M${f(xa)} ${f(yb)}H${f(xb)}M${f(xb)} ${f(yb - 4)}V${f(yb + 4)}" class="ink" stroke-width="1"/>`);
  plate(xm, up ? yb - 42 : yb + 8, 96, 34);
  push(`<text x="${f(xm)}" y="${f(up ? yb - 27 : yb + 22)}" class="l" text-anchor="middle">${up ? 'Gust' : 'Lull'} ×${l.peak.toFixed(2)}</text>`);
  push(`<text x="${f(xm)}" y="${f(up ? yb - 12 : yb + 37)}" class="s" text-anchor="middle">${sec(l.plateau)} plateau</text>`);
}

// Gale cue strip, with the span times underneath.
const SY = Y_BOT + 76;
push(`<text x="${X0 - 8}" y="${SY + 15}" class="s" text-anchor="end">gale cue</text>`);
push(`<rect x="${X0}" y="${SY}" width="${X1 - X0}" height="22" fill="none" stroke="#2b2620" stroke-width=".8"/>`);
for (const [a, b] of galeSpans) {
  push(`<rect x="${f(px(a))}" y="${SY}" width="${f(px(b) - px(a))}" height="22" fill="url(#hatch)" stroke="#9a3b26" stroke-width="1.2"/>`);
  push(`<text x="${f((px(a) + px(b)) / 2)}" y="${SY + 38}" class="s" text-anchor="middle">${f(a)}–${f(b)} s</text>`);
}
push(`<text x="${X1 + 10}" y="${SY + 15}" class="s">hatched: “Gale · consider reefing”</text>`);
push(`<text x="${X1 + 10}" y="${SY + 38}" class="s">shown, at the HUD's 10 Hz</text>`);

// Footer: cosmetic versus gameplay flag.
const FY = SY + 58;
push(`<rect x="40" y="${FY}" width="530" height="118" fill="#fbf6e8" stroke="#2b2620"/>`);
push(`<text x="54" y="${FY + 22}" class="h">?gusts=cosmetic (lab default)</text>`);
push(`<text x="54" y="${FY + 44}" class="l">Cloth, heel, audio, cat's-paw contrast and HUD readings use this curve.</text>`);
push(`<text x="54" y="${FY + 64}" class="l">stepShip uses the steady 12 m/s, so passage speed does not change.</text>`);
push(`<text x="54" y="${FY + 84}" class="l">The gale cue follows the gusted speed in both modes.</text>`);
push(`<text x="54" y="${FY + 104}" class="s">Override for captures: control.setGustOverride(×0.85–1.2).</text>`);
push(`<rect x="590" y="${FY}" width="530" height="118" fill="url(#hatch)" stroke="#2b2620"/><rect x="590" y="${FY}" width="530" height="118" fill="#fbf6e8" opacity=".86"/>`);
push(`<rect x="590" y="${FY}" width="530" height="118" fill="none" stroke="#2b2620" stroke-width="2"/>`);
push(`<text x="604" y="${FY + 22}" class="h">?gusts=gameplay (lab flag, off by default)</text>`);
push(`<text x="604" y="${FY + 44}" class="l">Player and NPC stepShip sample effectiveWind on every 1/30 s tick.</text>`);
push(`<text x="604" y="${FY + 64}" class="l">The MMO keeps gameplay gusts off until PHP parity fixtures pass.</text>`);
push(`<text x="604" y="${FY + 84}" class="l">Gusts never create a weather revision or per-frame server work.</text>`);
push(`<text x="604" y="${FY + 104}" class="s">Pure function of (region, revision, seed, UTC): any time is replayable.</text>`);

push(`<text x="40" y="${H - 26}" class="s">Numerical block mean ${blockMean.toFixed(4)} (0.01 s midpoint sum). Labels are measured from the plotted samples. Hatched band: full-sail efficiency 1 − 0.48·(V − 12) ÷ 10.</text>`);
push(`</svg>`);

const target = fileURLToPath(new URL('../gust-schedule.svg', import.meta.url));
writeFileSync(target, out.join('\n') + '\n');
console.log(`wrote ${target}: mean ${blockMean.toFixed(6)}`);
for (const [n, l] of lobes.entries()) console.log(`  lobe ${n}: ×${l.peak.toFixed(2)}, plateau ${l.plateau} s, ramps ${l.rampIn} s`);
console.log(`  gale cue spans ${JSON.stringify(galeSpans)}`);
