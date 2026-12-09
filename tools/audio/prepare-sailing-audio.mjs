// Rebuilds the recorded sailing sounds of the ocean laboratory from their credited recording sources.
//
// Usage (Node 24, a full ffmpeg with libmp3lame and loudnorm):
//   FFMPEG=/path/to/ffmpeg node tools/audio/prepare-sailing-audio.mjs [file ...]
// With file names (e.g. surf.mp3), only those are rebuilt. Output:
//   frontend/apps/ocean-lab/public/assets/audio/
//
// The recipe for every file (source, trim, filters, loudness, seam, encoding) lives in
// frontend/packages/audio/src/sounds.ts, which the lab also uses for its credits. Steps per file:
//   1. download the source (once per run) and compare its SHA-256 with the manifest;
//   2. trim, apply the clean-up filters and measure loudness (loudnorm pass 1);
//   3. normalise linearly to the target (loudnorm pass 2; true peak -2 dBTP for loops, -3 dBTP
//      for one-shots) and resample to 44.1 kHz;
//   4. loops: blend the last `seamSec` seconds into the head (equal-power) and drop that tail, so
//      the buffer loops without a click or level jump; one-shots: fade in and out;
//   5. encode CBR MP3 without metadata.
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { SAILING_SOUNDS, SOUND_SOURCES } = await import('../../frontend/packages/audio/src/sounds.ts');

const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const output = new URL('../../frontend/apps/ocean-lab/public/assets/audio/', import.meta.url);
const only = process.argv.slice(2);
const RATE = 44100;

const unknown = only.filter((f) => !SAILING_SOUNDS.some((s) => s.file === f));
if (unknown.length) throw new Error(`not in the manifest: ${unknown.join(', ')}`);

/** Runs ffmpeg and returns stderr (loudnorm and the duration report print there). */
function ffmpegStderr(args) {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-nostats', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  return r.stderr;
}

const downloads = new Map();
async function download(id, dir) {
  if (downloads.has(id)) return downloads.get(id);
  const src = SOUND_SOURCES[id];
  const response = await fetch(src.download, { headers: { 'User-Agent': 'aos-audio-prepare/1' } });
  if (!response.ok) throw new Error(`${src.download}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== src.sha256) console.warn(`! ${id}: source changed (sha256 ${sha}); listen before committing`);
  const path = join(dir, `${id}.mp3`);
  await writeFile(path, bytes);
  downloads.set(id, path);
  return path;
}

/** loudnorm pass 1: integrated loudness, true peak, LRA and threshold of the cleaned clip. */
function measure(input, chain) {
  const err = ffmpegStderr(['-i', input, '-af', `${chain},loudnorm=print_format=json`, '-f', 'null', '-']);
  const json = err.slice(err.lastIndexOf('{'), err.lastIndexOf('}') + 1);
  if (!json) throw new Error(`loudnorm measurement failed:\n${err}`);
  return JSON.parse(json);
}

/** Length of the processed clip in seconds (after trims and pitch shifts). */
function duration(input, chain) {
  const err = ffmpegStderr(['-i', input, '-af', chain, '-f', 'null', '-']);
  const times = [...err.matchAll(/time=(\d+):(\d+):([\d.]+)/g)];
  const last = times.at(-1);
  if (!last) throw new Error(`no duration reported:\n${err}`);
  return Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]);
}

/** Equal-power blend of the last `seamSec` into the head; returns the shortened loop as PCM. */
function seamLoop(bytes, channels, seamSec) {
  const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const frames = data.length / channels;
  const overlap = Math.round(seamSec * RATE);
  if (frames < overlap * 3) throw new Error('loop too short for its seam');
  const out = new Float32Array((frames - overlap) * channels);
  out.set(data.subarray(0, out.length));
  for (let f = 0; f < overlap; f++) {
    const t = f / overlap;
    const head = Math.sin((t * Math.PI) / 2);
    const tail = Math.cos((t * Math.PI) / 2);
    for (let c = 0; c < channels; c++) {
      out[f * channels + c] = data[f * channels + c] * head + data[(frames - overlap + f) * channels + c] * tail;
    }
  }
  return Buffer.from(out.buffer);
}

const scratch = await mkdtemp(join(tmpdir(), 'sailing-audio-'));
await mkdir(output, { recursive: true });
try {
  for (const s of SAILING_SOUNDS) {
    if (only.length && !only.includes(s.file)) continue;
    const input = await download(s.source, scratch);
    const trim = s.trim ? `atrim=start=${s.trim.start}:duration=${s.trim.duration},asetpts=PTS-STARTPTS,` : '';
    const clean = `${trim}${s.filter}`;
    const m = measure(input, clean);
    const norm =
      `loudnorm=I=${s.lufs}:TP=${s.seamSec ? -2 : -3}:LRA=20:linear=true` +
      `:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}` +
      `:measured_thresh=${m.input_thresh}:offset=${m.target_offset}`;
    let chain = `${clean},${norm},aresample=${RATE}`;
    let inputArgs;
    if (s.seamSec) {
      const raw = execFileSync(
        ffmpeg,
        ['-hide_banner', '-loglevel', 'error', '-i', input, '-af', chain, '-ac', String(s.channels), '-f', 'f32le', 'pipe:1'],
        { maxBuffer: 256 * 1024 * 1024 },
      );
      const loopPcm = join(scratch, `${s.file}.f32`);
      await writeFile(loopPcm, seamLoop(raw, s.channels, s.seamSec));
      inputArgs = ['-f', 'f32le', '-ar', String(RATE), '-ac', String(s.channels), '-i', loopPcm];
    } else {
      const fade = s.fade ?? { in: 0.005, out: 0.05 };
      const length = duration(input, clean);
      chain += `,afade=t=in:d=${fade.in},afade=t=out:st=${Math.max(0, length - fade.out).toFixed(3)}:d=${fade.out}`;
      inputArgs = ['-i', input, '-af', chain];
    }
    execFileSync(ffmpeg, [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      ...inputArgs,
      '-map_metadata',
      '-1',
      '-ar',
      String(RATE),
      '-ac',
      String(s.channels),
      '-c:a',
      'libmp3lame',
      '-b:a',
      `${s.kbps}k`,
      new URL(s.file, output).pathname,
    ]);
    console.log(`prepared ${s.file.padEnd(16)} from ${s.source} (measured ${m.input_i} LUFS -> ${s.lufs})`);
  }
} finally {
  await rm(scratch, { recursive: true, force: true });
}
