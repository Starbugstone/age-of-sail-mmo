/**
 * The recorded sailing sounds: one data file read by the prepare script
 * (tools/audio/prepare-sailing-audio.mjs), the Web Audio engine (seaAudio.ts), the in-lab credits
 * view and the provenance check in e2e. Change a recording here, re-run the prepare script, and
 * update docs/provenance/audio.md in the same commit.
 *
 * Kept free of imports and non-erasable TypeScript so Node can load it directly (type stripping).
 */

/** Looping ambience layers and randomly chosen one-shots. */
export type LoopKind =
  | 'market'
  | 'sea-calm'
  | 'sea-rough'
  | 'wind-light'
  | 'wind-strong'
  | 'bow-wash'
  | 'surf'
  | 'boil'
  | 'rain'
  | 'insects';
export type OneShotKind = 'creak' | 'creak-heavy' | 'canvas' | 'gull' | 'thunder' | 'fish-splash' | 'bell' | 'dog';
export type AnchorSound = 'anchor-run' | 'anchor-splash' | 'windlass';
export type DeckSound = AnchorSound | 'oar-stroke';
type KrakenSound = 'kraken-voice' | 'kraken-water';
export type SoundKind = LoopKind | OneShotKind | DeckSound | 'combat-music' | 'boarding-voices' | KrakenSound;

export const LOOP_KINDS: readonly LoopKind[] = [
  'market',
  'sea-calm',
  'sea-rough',
  'wind-light',
  'wind-strong',
  'bow-wash',
  'surf',
  'boil',
  'rain',
  'insects',
];
export const ONE_SHOT_KINDS: readonly OneShotKind[] = [
  'creak',
  'creak-heavy',
  'canvas',
  'gull',
  'thunder',
  'fish-splash',
  'bell',
  'dog',
];
/** Fetched on a voyage only once the weather or the coast first calls for them. */
export const LATE_KINDS: readonly SoundKind[] = ['rain', 'insects', 'bell', 'dog'];

export interface SoundSource {
  readonly title: string;
  readonly author: string;
  /** The sound's own page, where its licence was confirmed. */
  readonly page: string;
  readonly licence: 'CC0 1.0' | 'CC BY 4.0';
  readonly licenceUrl: string;
  /** What the prepare script downloads. */
  readonly download: string;
  /** SHA-256 of the download when the files were prepared; the script warns if it changes. */
  readonly sha256: string;
}

export interface SoundFile {
  /** File name under the app's assets/audio/ directory. */
  readonly file: string;
  readonly kind: SoundKind;
  readonly source: SoundSourceId;
  /** Part of the source used, in seconds. */
  readonly trim?: { readonly start: number; readonly duration: number };
  /** ffmpeg clean-up filters applied before loudness normalisation. */
  readonly filter: string;
  /** Integrated loudness target, LUFS (two-pass loudnorm). */
  readonly lufs: number;
  /** Loops only: seconds of the tail cross-faded into the head so the loop has no seam. */
  readonly seamSec?: number;
  /** One-shots only: fade in / fade out, seconds. */
  readonly fade?: { readonly in: number; readonly out: number };
  readonly channels: 1 | 2;
  readonly kbps: number;
  /** Plain-language note on the creative edits (filters), for the credits. */
  readonly note: string;
}

const CC0 = { licence: 'CC0 1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' } as const;

const BY = { licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/' } as const;

export const SOUND_SOURCES = {
  'fs-847909': {
    title: 'Waves crashing into sea wall, Freshwater Bay, Isle of Wight',
    author: 'richwise',
    page: 'https://freesound.org/people/richwise/sounds/847909/',
    download: 'https://cdn.freesound.org/previews/847/847909_1481531-hq.ogg',
    sha256: '53ca08b89d813b726c710b2eaf080eb2253b393a75a140e632c0c2d991809c52',
    ...CC0,
  },
  'fs-574542': {
    title: 'Waves crashing on rocks spray CU storm at sea Irving Nature Park 190929.flac',
    author: 'TRP',
    page: 'https://freesound.org/people/TRP/sounds/574542/',
    download: 'https://cdn.freesound.org/previews/574/574542_97550-hq.ogg',
    sha256: 'a4b7dab03de4b4443c033ac807edb744fed9c1b92558725efcd955371b6af244',
    ...CC0,
  },
  'fs-376799': {
    title: 'Crashing Waves into Rocks 1',
    author: 'Andrew Holman (amholma)',
    page: 'https://freesound.org/people/amholma/sounds/376799/',
    download: 'https://cdn.freesound.org/previews/376/376799_6128004-hq.ogg',
    sha256: 'bb5e836d048f298fa953ee320a454b6ff9aa1d7b92c3d6b5e5d16979edbef081',
    ...CC0,
  },
  'fs-483823': {
    title: 'Creature Throat Growl 1_3',
    author: 'Joao_Janz',
    page: 'https://freesound.org/people/Joao_Janz/sounds/483823/',
    download: 'https://cdn.freesound.org/previews/483/483823_9961300-hq.ogg',
    sha256: 'eb255ac997861b38072351ca10f73481bd993bc5de284462e539b93f1d972657',
    ...CC0,
  },
  'fs-496080': {
    title: 'Voice_Monster_Rattle_Mono.wav',
    author: 'Nox_Sound',
    page: 'https://freesound.org/people/Nox_Sound/sounds/496080/',
    download: 'https://cdn.freesound.org/previews/496/496080_9250976-hq.ogg',
    sha256: '6daeef8032526a3c68c0ce0e298137b38747db73a4b6304ed7fe7fe29a9466de',
    ...CC0,
  },
  'fs-737561': {
    title: 'Screeching Inhale Pack 01',
    author: 'FuzzyTuesday',
    page: 'https://freesound.org/people/FuzzyTuesday/sounds/737561/',
    download: 'https://cdn.freesound.org/previews/737/737561_14598169-hq.ogg',
    sha256: '750b8869ac677deb6607e55db5843c60594e579781ed82653f31288e053253e1',
    ...CC0,
  },
  'fs-849186': {
    title: 'Lobo Marino Grunendo - Growling Sea Lion',
    author: 'Diim_1',
    page: 'https://freesound.org/people/Diim_1/sounds/849186/',
    download: 'https://cdn.freesound.org/previews/849/849186_18601704-hq.ogg',
    sha256: 'c4b3e88a4c6c35fec3d502c4a483b2927b3090cf9415dfccb0405a5da5536156',
    ...CC0,
  },
  'fs-875521': {
    title: 'Macaw Screech',
    author: 'loganzsound',
    page: 'https://freesound.org/people/loganzsound/sounds/875521/',
    download: 'https://cdn.freesound.org/previews/875/875521_16682330-hq.ogg',
    sha256: 'b7da73f08a05cc2d920fb18479a77f3ee1dc2840266431369e06fea2bf84462f',
    ...CC0,
  },
  'star-ninjas': {
    title: 'Crowd Shouting/Speaking Ambience',
    author: 'StarNinjas',
    page: 'https://opengameart.org/content/crowd-shoutingspeaking-ambience',
    download: 'https://opengameart.org/sites/default/files/crowd_shouting.ogg',
    sha256: 'a2c23a64c127c77717cbe4abb21f138bac9d9aa6cb3cc89d62bab5d0d96dd7ca',
    ...CC0,
  },
  'pirate-indenture': {
    title: 'Pirate Indenture (loop)',
    author: 'Eldritch Grim',
    page: 'https://opengameart.org/content/pirate-indenture',
    download: 'https://opengameart.org/sites/default/files/pirate_indenture_loop.wav',
    sha256: 'ae0d1c43a11575237e17923c56aa7f4eaeb91d7d57de738a478083c534007b96',
    ...CC0,
  },
  'fs-588307': {
    title: 'rowing boat from inside.wav',
    author: 'Fenodyrie',
    page: 'https://freesound.org/people/Fenodyrie/sounds/588307/',
    download: 'https://cdn.freesound.org/previews/588/588307_6371307-hq.mp3',
    sha256: 'c1577a4ba82daed7e1756ef382b4e90ba4cbfc4f0958a5cd860b25c2b003400b',
    ...CC0,
  },
  'fs-61688': {
    title: 'Anchor Chain 2.wav',
    author: 'Benboncan',
    page: 'https://freesound.org/people/Benboncan/sounds/61688/',
    download: 'https://cdn.freesound.org/previews/61/61688_634166-hq.mp3',
    sha256: '552301fa7227d04db73e56a7fb0af2cd70b47b88ef5584d4faabe4d394f18215',
    ...BY,
  },
  'fs-69158': {
    title: 'Hand Winch, Double Ratchet.wav',
    author: 'Benboncan',
    page: 'https://freesound.org/people/Benboncan/sounds/69158/',
    download: 'https://cdn.freesound.org/previews/69/69158_634166-hq.mp3',
    sha256: '1949aecb4626366e3bff7dfbb0bddba2b9ce3cb19fd414827aabe344195a90af',
    ...BY,
  },
  'fs-609950': {
    title: 'Rock Splash 7',
    author: 'deadrobotmusic',
    page: 'https://freesound.org/people/deadrobotmusic/sounds/609950/',
    download: 'https://cdn.freesound.org/previews/609/609950_11532701-hq.mp3',
    sha256: '8ec867e609e639b50dad4fb948aa2c3897061f730b2d4aad6e48902438e2bbfb',
    ...CC0,
  },
  'fs-675026': {
    title: 'S13-06 Crowd walla at outdoor farmers’ market',
    author: 'craigsmith',
    page: 'https://freesound.org/people/craigsmith/sounds/675026/',
    download: 'https://cdn.freesound.org/previews/675/675026_2524442-hq.mp3',
    sha256: '348cd38f4d6e2ef71d3e20c94d584edc17f9ba53bb7353adbdcf763cb9522605',
    ...CC0,
  },
  'fs-371169': {
    title: 'Sailboat, mic at the side of the boat',
    author: 'borralbi',
    page: 'https://freesound.org/people/borralbi/sounds/371169/',
    download: 'https://cdn.freesound.org/previews/371/371169_2774517-hq.mp3',
    sha256: '94f4c62aae0f710b773a507342e5957488f848db1b8b37edb748b9dbc96c054d',
    ...CC0,
  },
  'fs-170829': {
    title: 'StormAtSea.mp3',
    author: 'KevinT1001',
    page: 'https://freesound.org/people/KevinT1001/sounds/170829/',
    download: 'https://cdn.freesound.org/previews/170/170829_571017-hq.mp3',
    sha256: '9c891f7bbdd1e38e45e166a0beed35f592d963345c0c1e89b642d379e9c08d4b',
    ...CC0,
  },
  'fs-481139': {
    title: 'R03-03-Cold Wind on Ship.wav',
    author: 'craigsmith',
    page: 'https://freesound.org/people/craigsmith/sounds/481139/',
    download: 'https://cdn.freesound.org/previews/481/481139_2524442-hq.mp3',
    sha256: '2eeeb7b7a0369b54bdedc264e64070a732a1609ddcfdc1cb831b07433e6cae9f',
    ...CC0,
  },
  'fs-463373': {
    title: 'Storm wind whistling through harbour boat masts.wav',
    author: 'dangale',
    page: 'https://freesound.org/people/dangale/sounds/463373/',
    download: 'https://cdn.freesound.org/previews/463/463373_2194924-hq.mp3',
    sha256: 'e58af28a62514d17e3cde7fb4c411fc3cdc5fad94f74d04a8f58b23bec877b9d',
    ...CC0,
  },
  'fs-360631': {
    title: 'Sailing boat, bow wave (close perspective)',
    author: 'Pfannkuchn',
    page: 'https://freesound.org/people/Pfannkuchn/sounds/360631/',
    download: 'https://cdn.freesound.org/previews/360/360631_627541-hq.mp3',
    sha256: 'bc3b6b598e0460f21cc60f7071e46a32cf4c3e536fa88a03cc06f9a38a84802e',
    ...CC0,
  },
  'fs-155641': {
    title: 'Ocean waves crushing on the chilean shore.',
    author: 'felix.blume',
    page: 'https://freesound.org/people/felix.blume/sounds/155641/',
    download: 'https://cdn.freesound.org/previews/155/155641_1661766-hq.mp3',
    sha256: '623a66ef90453921c63970deaebf18e7aacd78c1048d4adb069b8b9b14d31bb8',
    ...CC0,
  },
  'fs-397620': {
    title: 'Wood Creaking.wav',
    author: 'laft2k',
    page: 'https://freesound.org/people/laft2k/sounds/397620/',
    download: 'https://cdn.freesound.org/previews/397/397620_2063984-hq.mp3',
    sha256: '2f64e0c94cf97b695578ec72010d12f5f1a6d4fafe3fe9f4029f7d2c6f3a516b',
    ...CC0,
  },
  'fs-483355': {
    title: 'R28-03-Large Wood Ship Creaking.wav',
    author: 'craigsmith',
    page: 'https://freesound.org/people/craigsmith/sounds/483355/',
    download: 'https://cdn.freesound.org/previews/483/483355_2524442-hq.mp3',
    sha256: '9bf39bcd3547f7e3610fb36c05a98a51351563035d2f056858142c723fe179a2',
    ...CC0,
  },
  'fs-448975': {
    title: 'flag.wav',
    author: 'GeorgeHopkins',
    page: 'https://freesound.org/people/GeorgeHopkins/sounds/448975/',
    download: 'https://cdn.freesound.org/previews/448/448975_1920058-hq.mp3',
    sha256: 'ef10748c95b31654d5e269f37965b2beafc7ad0b57f797b3c6f4b225b3b6f6b2',
    ...CC0,
  },
  'fs-428337': {
    title: 'Canvas Dropcloth Snap 1',
    author: 'zembacraftworks',
    page: 'https://freesound.org/people/zembacraftworks/sounds/428337/',
    download: 'https://cdn.freesound.org/previews/428/428337_8617763-hq.mp3',
    sha256: '903c1e70b51eb2e67d8ab37ddd8adf9092923574e106f0ccffd00b71e93b14c0',
    ...CC0,
  },
  'fs-428336': {
    title: 'Canvas Dropcloth Snap 2',
    author: 'zembacraftworks',
    page: 'https://freesound.org/people/zembacraftworks/sounds/428336/',
    download: 'https://cdn.freesound.org/previews/428/428336_8617763-hq.mp3',
    sha256: '69ea80942b0bd2518c52c2d47dbb6fb4d05c0b15cb296c91e3da49745af8b8ee',
    ...CC0,
  },
  'fs-462462': {
    title: 'Seagulls / gaviotas clean wildtrack.WAV',
    author: 'Soojay',
    page: 'https://freesound.org/people/Soojay/sounds/462462/',
    download: 'https://cdn.freesound.org/previews/462/462462_2752236-hq.mp3',
    sha256: '2a5b080e47e45ffc58ef199cf62c4f247c1fc6a11c0f18984f17ac61b6762dc9',
    ...CC0,
  },
  'fs-361401': {
    title: 'Distant Thunder',
    author: 'richwise',
    page: 'https://freesound.org/people/richwise/sounds/361401/',
    download: 'https://cdn.freesound.org/previews/361/361401_1481531-hq.mp3',
    sha256: 'b78afaa05923aaa709edf2e1cf73c66877c93f4678247b0982889f13be163292',
    ...CC0,
  },
  'fs-347562': {
    title: 'Distant Thunder Clap_Gentle.wav',
    author: 'mikala_oidua',
    page: 'https://freesound.org/people/mikala_oidua/sounds/347562/',
    download: 'https://cdn.freesound.org/previews/347/347562_5481182-hq.mp3',
    sha256: '4812353aae8d844e6b72a721acac7839d0c754e24db0765d31f18458efe60902',
    ...CC0,
  },
  'fs-679403': {
    title: 'frantic splashing',
    author: 'adviseme333',
    page: 'https://freesound.org/people/adviseme333/sounds/679403/',
    download: 'https://cdn.freesound.org/previews/679/679403_14805886-hq.mp3',
    sha256: 'ed40a55fec2e13873afb682888d6d914a015196628169c97c2641b37a6c9ddc7',
    ...CC0,
  },
  'fs-507092': {
    title: 'Fish Jumping Splash 1.wav',
    author: 'paulprit',
    page: 'https://freesound.org/people/paulprit/sounds/507092/',
    download: 'https://cdn.freesound.org/previews/507/507092_8682843-hq.mp3',
    sha256: '19bc2418b81839f41d5d35e98f1b9d514cd91774a2164be77fcf79e7803c5d0a',
    ...CC0,
  },
  'fs-507091': {
    title: 'Fish Jumping Splash 2.wav',
    author: 'paulprit',
    page: 'https://freesound.org/people/paulprit/sounds/507091/',
    download: 'https://cdn.freesound.org/previews/507/507091_8682843-hq.mp3',
    sha256: 'f0ef515427c62c2fb6d80ba466f9ed5f4ff4cdcfe4e89b01312f67951cb12a1f',
    ...CC0,
  },
  'fs-507094': {
    title: 'Fish Splashing Release 1.wav',
    author: 'paulprit',
    page: 'https://freesound.org/people/paulprit/sounds/507094/',
    download: 'https://cdn.freesound.org/previews/507/507094_8682843-hq.mp3',
    sha256: '019b9fd64d205d0d3a88c1eb6dae84d8e22efb9a343d2d85036ec1337b1a83bf',
    ...CC0,
  },
  'fs-578730': {
    title: 'Rain falling on a wooden roof.wav',
    author: 'GregorQuendel',
    page: 'https://freesound.org/people/GregorQuendel/sounds/578730/',
    download: 'https://cdn.freesound.org/previews/578/578730_8432823-hq.mp3',
    sha256: 'c11994ba813e196acbaf8c4d53fd67c300879960a9ed37fe64064c8161659b26',
    ...BY,
  },
  'fs-163697': {
    title: 'Crickets Orchestra.flac',
    author: 'Znalac',
    page: 'https://freesound.org/people/Znalac/sounds/163697/',
    download: 'https://cdn.freesound.org/previews/163/163697_2497892-hq.mp3',
    sha256: '50900a52836caeb4f4b80f3ae811df372c6fe81c1b299d8af5a4fe68d7f24cf4',
    ...CC0,
  },
  'fs-705299': {
    title: 'Dogs barking far with echo in a small village at night',
    author: 'felix.blume',
    page: 'https://freesound.org/people/felix.blume/sounds/705299/',
    download: 'https://cdn.freesound.org/previews/705/705299_1661766-hq.mp3',
    sha256: '26102eba0280ef89499af7bbc8e39706801f2ca61398a0924dfdfdcd645d38e3',
    ...CC0,
  },
  'fs-782970': {
    title: 'Church bells in Napoli Italy',
    author: 'YannSauvin',
    page: 'https://freesound.org/people/YannSauvin/sounds/782970/',
    download: 'https://cdn.freesound.org/previews/782/782970_6921828-hq.mp3',
    sha256: 'c2074f8000094b4553f9336ea16ef198d9efad0918aaefc50f010952b20b675c',
    ...CC0,
  },
  'fs-369678': {
    title: 'Italian church bell close up no background noise.WAV',
    author: 'Paul368',
    page: 'https://freesound.org/people/Paul368/sounds/369678/',
    download: 'https://cdn.freesound.org/previews/369/369678_2971294-hq.mp3',
    sha256: 'b807d0b67e09cbdf3334913124ed461952fb70d6bd2365abcf7850245daf736b',
    ...CC0,
  },
} as const satisfies Record<string, SoundSource>;

export type SoundSourceId = keyof typeof SOUND_SOURCES;

const loop = (
  file: string,
  kind: LoopKind | 'windlass',
  source: SoundSourceId,
  start: number,
  duration: number,
  filter: string,
  lufs: number,
  seamSec: number,
  channels: 1 | 2,
  note: string,
): SoundFile => ({
  file,
  kind,
  source,
  trim: { start, duration },
  filter,
  lufs,
  seamSec,
  channels,
  kbps: channels === 2 ? 96 : 64,
  note,
});

const shot = (
  file: string,
  kind: OneShotKind | Exclude<DeckSound, 'windlass'> | KrakenSound,
  source: SoundSourceId,
  trim: { start: number; duration: number } | undefined,
  filter: string,
  lufs: number,
  fade: { in: number; out: number },
  note: string,
): SoundFile => ({
  file,
  kind,
  source,
  ...(trim ? { trim } : {}),
  filter,
  lufs,
  fade,
  channels: kind === 'kraken-water' ? 2 : 1,
  kbps: kind === 'kraken-water' ? 128 : kind === 'kraken-voice' ? 96 : 64,
  note,
});

const CREAK = 'highpass=f=80,lowpass=f=5000';
const CANVAS = 'asetrate=44100*0.82,aresample=44100,highpass=f=70,lowpass=f=6000';
const GULL = 'highpass=f=400,lowpass=f=9000';
const THUNDER = 'highpass=f=30,lowpass=f=5000';
const BELL = 'pan=mono|c0=0.5*c0+0.5*c1,highpass=f=180,lowpass=f=2600';
const DOG = 'pan=mono|c0=0.5*c0+0.5*c1,highpass=f=220,lowpass=f=2800';
const FISH_SPLASH = 'highpass=f=120,lowpass=f=9000';

export const SAILING_SOUNDS: readonly SoundFile[] = [
  shot(
    'kraken-breaker.mp3',
    'kraken-water',
    'fs-847909',
    { start: 60.78, duration: 2.2 },
    'highpass=f=42,equalizer=f=430:t=q:w=0.85:g=2,lowpass=f=13200',
    -21,
    { in: 0.006, out: 0.26 },
    'The leading edge of the strike. A seawall breaker with the midrange brought forward.',
  ),
  shot(
    'kraken-thump.mp3',
    'kraken-water',
    'fs-574542',
    { start: 41.26, duration: 1.21 },
    'highpass=f=45,lowpass=f=1450',
    -22,
    { in: 0.009, out: 0.41 },
    'The low blow of a wave against rock, filtered under the breaking crest.',
  ),
  shot(
    'kraken-spray.mp3',
    'kraken-water',
    'fs-574542',
    { start: 4.52, duration: 2.23 },
    'highpass=f=235,lowpass=f=14200',
    -22,
    { in: 0.09, out: 0.31 },
    'Close storm spray with the rumble rolled off as the sheet of water falls.',
  ),
  shot(
    'kraken-surge.mp3',
    'kraken-water',
    'fs-376799',
    { start: 19.06, duration: 2.36 },
    'highpass=f=48,lowpass=f=9800',
    -22,
    { in: 0.12, out: 0.33 },
    'Sound Effects by Andrew Holman. The swell as the mantle comes up, slowed and filtered.',
  ),
  shot(
    'kraken-curl.mp3',
    'kraken-water',
    'fs-847909',
    { start: 31.07, duration: 2.13 },
    'highpass=f=102,lowpass=f=11700',
    -22,
    { in: 0.085, out: 0.33 },
    'A second crest shedding water as the hook clears the sea. Low wash softened.',
  ),
  shot(
    'kraken-foam.mp3',
    'kraken-water',
    'fs-376799',
    { start: 0.53, duration: 2.2 },
    'highpass=f=47,lowpass=f=10500',
    -22,
    { in: 0.13, out: 0.36 },
    'Sound Effects by Andrew Holman. A longer roll of surf for the dive, with a soft tail.',
  ),
  shot(
    'kraken-throat.mp3',
    'kraken-voice',
    'fs-483823',
    { start: 0, duration: 1.4 },
    'pan=mono|c0=0.5*c0+0.5*c1,highpass=f=78,lowpass=f=3800',
    -21,
    { in: 0.015, out: 0.12 },
    'The low pulse beneath the Kraken’s open beak. Slowed and filtered.',
  ),
  shot(
    'kraken-rattle.mp3',
    'kraken-voice',
    'fs-496080',
    { start: 3.8, duration: 2.66 },
    'highpass=f=115,lowpass=f=5600',
    -22,
    { in: 0.04, out: 0.17 },
    'A rattling breath as the hood rises. Second take with the ends softened.',
  ),
  shot(
    'kraken-cry.mp3',
    'kraken-voice',
    'fs-737561',
    { start: 27.72, duration: 2.14 },
    'highpass=f=160,lowpass=f=5500,equalizer=f=2900:t=q:w=1:g=-3',
    -21,
    { in: 0.025, out: 0.16 },
    'The long rising cry before the slap. A single breath with the high edge softened.',
  ),
  shot(
    'kraken-inhale.mp3',
    'kraken-voice',
    'fs-737561',
    { start: 9.1, duration: 2.11 },
    'highpass=f=160,lowpass=f=5500,equalizer=f=2900:t=q:w=1:g=-3',
    -21,
    { in: 0.025, out: 0.14 },
    'A second, shorter cry for the grasping arm. Trimmed and filtered.',
  ),
  shot(
    'kraken-bark.mp3',
    'kraken-voice',
    'fs-849186',
    { start: 0.7, duration: 2.18 },
    'pan=mono|c0=0.5*c0+0.5*c1,highpass=f=85,lowpass=f=3900',
    -22,
    { in: 0.024, out: 0.09 },
    'Two short sea lion calls, folded to mono and pitched down in the throat of the creature.',
  ),
  shot(
    'kraken-rasp.mp3',
    'kraken-voice',
    'fs-875521',
    { start: 0, duration: 1.56 },
    'highpass=f=900,lowpass=f=5700,equalizer=f=2800:t=q:w=1:g=-3',
    -23,
    { in: 0.015, out: 0.105 },
    'Two macaw cries slowed to a coarse overtone at the height of the screech.',
  ),
  {
    file: 'boarding.mp3',
    kind: 'boarding-voices',
    source: 'star-ninjas',
    filter: 'highpass=f=110,lowpass=f=6800',
    trim: { start: 3, duration: 10 },
    lufs: -19,
    fade: { in: 0.03, out: 0.15 },
    channels: 1,
    kbps: 96,
    note: 'Crowd voices for the rush across the rail, with rumble and high end rolled off.',
  },
  {
    file: 'combat.mp3',
    kind: 'combat-music',
    source: 'pirate-indenture',
    filter: 'anull',
    lufs: -19,
    fade: { in: 0.002, out: 0.002 },
    channels: 2,
    kbps: 160,
    note: 'Composer’s battle loop with loudness adjustment and 2 ms edge fades.',
  },
  shot(
    'oar-stroke.mp3',
    'oar-stroke',
    'fs-588307',
    { start: 9.34, duration: 1.16 },
    'highpass=f=85,lowpass=f=6900',
    -25,
    { in: 0.035, out: 0.15 },
    'one blade entry and pull at the rowlock',
  ),
  shot(
    'anchor-run.mp3',
    'anchor-run',
    'fs-61688',
    { start: 0.31, duration: 1.55 },
    'highpass=f=90,lowpass=f=4200',
    -22,
    { in: 0.015, out: 0.24 },
    'short running chain with the metallic top rolled off',
  ),
  shot(
    'anchor-splash.mp3',
    'anchor-splash',
    'fs-609950',
    undefined,
    'highpass=f=60,lowpass=f=7500',
    -21,
    { in: 0.005, out: 0.15 },
    'close water impact and settling drops',
  ),
  loop(
    'windlass.mp3',
    'windlass',
    'fs-69158',
    0.45,
    3.55,
    'highpass=f=75,lowpass=f=4400',
    -22,
    0.22,
    1,
    'hand-driven ratchet working against a suspended weight',
  ),
  loop(
    'market.mp3',
    'market',
    'fs-675026',
    10,
    44,
    'highpass=f=170,lowpass=f=4200',
    -26,
    4,
    1,
    'outdoor market voices with low rumble and high frequencies rolled off for distance',
  ),
  loop(
    'sea-calm.mp3',
    'sea-calm',
    'fs-371169',
    6,
    38,
    'highpass=f=60,lowpass=f=10000',
    -26,
    3,
    2,
    'water along the side of a yacht at sea; rumble and top end trimmed',
  ),
  loop(
    'sea-rough.mp3',
    'sea-rough',
    'fs-170829',
    43,
    36,
    'highpass=f=40',
    -26,
    3,
    2,
    'steady stretch without the louder crashes; sub-bass trimmed',
  ),
  loop(
    'wind-light.mp3',
    'wind-light',
    'fs-481139',
    0.5,
    26,
    'highpass=f=120,lowpass=f=2200',
    -28,
    3,
    1,
    'low-passed to a soft breeze in the rigging',
  ),
  loop(
    'wind-strong.mp3',
    'wind-strong',
    'fs-463373',
    6,
    42,
    'highpass=f=120',
    -26,
    4,
    1,
    'whistling rigging with one gust; rumble trimmed',
  ),
  loop('bow-wash.mp3', 'bow-wash', 'fs-360631', 5, 32, 'highpass=f=150', -27, 2, 2, 'steady bow wave; rumble trimmed'),
  loop(
    'surf.mp3',
    'surf',
    'fs-155641',
    22,
    38.6,
    'highpass=f=50',
    -25,
    3,
    2,
    'waves breaking on rocks, cut between two quiet troughs',
  ),
  shot(
    'creak-1.mp3',
    'creak',
    'fs-397620',
    { start: 3.1, duration: 1.7 },
    CREAK,
    -24,
    { in: 0.02, out: 0.3 },
    'single creak, band-limited',
  ),
  shot(
    'creak-2.mp3',
    'creak',
    'fs-397620',
    { start: 16.3, duration: 2 },
    CREAK,
    -24,
    { in: 0.02, out: 0.3 },
    'single creak, band-limited',
  ),
  shot(
    'creak-3.mp3',
    'creak',
    'fs-397620',
    { start: 31.3, duration: 2 },
    CREAK,
    -24,
    { in: 0.02, out: 0.3 },
    'single creak, band-limited',
  ),
  shot(
    'creak-4.mp3',
    'creak',
    'fs-397620',
    { start: 35.1, duration: 1.4 },
    CREAK,
    -24,
    { in: 0.02, out: 0.25 },
    'single creak, band-limited',
  ),
  shot(
    'creak-5.mp3',
    'creak',
    'fs-397620',
    { start: 55.4, duration: 1.8 },
    CREAK,
    -24,
    { in: 0.02, out: 0.3 },
    'single creak, band-limited',
  ),
  shot(
    'groan-1.mp3',
    'creak-heavy',
    'fs-483355',
    { start: 7, duration: 2.5 },
    CREAK,
    -25,
    { in: 0.25, out: 0.6 },
    'heavy hull groan for rough seas',
  ),
  shot(
    'groan-2.mp3',
    'creak-heavy',
    'fs-483355',
    { start: 41, duration: 2.5 },
    CREAK,
    -25,
    { in: 0.25, out: 0.6 },
    'heavy hull groan for rough seas',
  ),
  shot(
    'canvas-1.mp3',
    'canvas',
    'fs-448975',
    { start: 0.85, duration: 0.85 },
    CANVAS,
    -24,
    { in: 0.01, out: 0.2 },
    'one flap, pitched down 18% to sound like heavier sailcloth',
  ),
  shot(
    'canvas-2.mp3',
    'canvas',
    'fs-448975',
    { start: 1.85, duration: 0.7 },
    CANVAS,
    -24,
    { in: 0.01, out: 0.2 },
    'one flap, pitched down 18% to sound like heavier sailcloth',
  ),
  shot(
    'canvas-3.mp3',
    'canvas',
    'fs-448975',
    { start: 9.1, duration: 0.95 },
    CANVAS,
    -24,
    { in: 0.01, out: 0.2 },
    'one flap, pitched down 18% to sound like heavier sailcloth',
  ),
  shot(
    'canvas-4.mp3',
    'canvas',
    'fs-448975',
    { start: 14.95, duration: 1.1 },
    CANVAS,
    -24,
    { in: 0.01, out: 0.25 },
    'one flap, pitched down 18% to sound like heavier sailcloth',
  ),
  shot(
    'canvas-5.mp3',
    'canvas',
    'fs-428337',
    undefined,
    'asetrate=44100*0.85,aresample=44100,highpass=f=70,lowpass=f=6000',
    -24,
    { in: 0.005, out: 0.15 },
    'canvas snap, pitched down 15%',
  ),
  shot(
    'canvas-6.mp3',
    'canvas',
    'fs-428336',
    undefined,
    'asetrate=44100*0.85,aresample=44100,highpass=f=70,lowpass=f=6000',
    -24,
    { in: 0.005, out: 0.15 },
    'canvas snap, pitched down 15%',
  ),
  shot(
    'gull-1.mp3',
    'gull',
    'fs-462462',
    { start: 4.55, duration: 1.35 },
    GULL,
    -26,
    { in: 0.05, out: 0.4 },
    'a few calls from the wildtrack, band-limited',
  ),
  shot(
    'gull-2.mp3',
    'gull',
    'fs-462462',
    { start: 5.9, duration: 1.6 },
    GULL,
    -26,
    { in: 0.05, out: 0.3 },
    'a few calls from the wildtrack, band-limited',
  ),
  shot(
    'gull-3.mp3',
    'gull',
    'fs-462462',
    { start: 7.75, duration: 1.6 },
    GULL,
    -26,
    { in: 0.05, out: 0.3 },
    'a few calls from the wildtrack, band-limited',
  ),
  shot(
    'gull-4.mp3',
    'gull',
    'fs-462462',
    { start: 24.45, duration: 1.7 },
    GULL,
    -26,
    { in: 0.05, out: 0.3 },
    'a few calls from the wildtrack, band-limited',
  ),
  shot(
    'gull-5.mp3',
    'gull',
    'fs-462462',
    { start: 50.5, duration: 1.5 },
    GULL,
    -26,
    { in: 0.05, out: 0.3 },
    'a few calls from the wildtrack, band-limited',
  ),
  shot(
    'thunder-1.mp3',
    'thunder',
    'fs-361401',
    { start: 91.4, duration: 16.5 },
    THUNDER,
    -21,
    { in: 0.3, out: 4 },
    'one distant rumble',
  ),
  shot(
    'thunder-2.mp3',
    'thunder',
    'fs-361401',
    { start: 230.4, duration: 16.3 },
    THUNDER,
    -21,
    { in: 0.3, out: 4 },
    'one distant rumble',
  ),
  shot(
    'thunder-3.mp3',
    'thunder',
    'fs-361401',
    { start: 317.4, duration: 20.2 },
    THUNDER,
    -21,
    { in: 0.3, out: 5 },
    'one distant rumble',
  ),
  shot(
    'thunder-4.mp3',
    'thunder',
    'fs-347562',
    { start: 0.46, duration: 14.7 },
    THUNDER,
    -21,
    { in: 0.2, out: 4 },
    'distant clap and rumble',
  ),
  loop(
    'boil.mp3',
    'boil',
    'fs-679403',
    15.2,
    10.6,
    'highpass=f=150,lowpass=f=10000',
    -26,
    1.6,
    2,
    'the heaviest stretch of hand-thrashed water, for the churn of a feeding shoal; rumble trimmed',
  ),
  shot(
    'fish-splash-1.mp3',
    'fish-splash',
    'fs-507092',
    { start: 0.15, duration: 2.2 },
    FISH_SPLASH,
    -24,
    { in: 0.01, out: 0.4 },
    'one fish leaping and falling back, band-limited',
  ),
  shot(
    'fish-splash-2.mp3',
    'fish-splash',
    'fs-507091',
    { start: 0.95, duration: 1.4 },
    FISH_SPLASH,
    -24,
    { in: 0.01, out: 0.35 },
    'the first landing of a jumping fish, band-limited',
  ),
  shot(
    'fish-splash-3.mp3',
    'fish-splash',
    'fs-507094',
    { start: 0.15, duration: 1.7 },
    FISH_SPLASH,
    -24,
    { in: 0.01, out: 0.3 },
    'a fish thrashing at the surface, band-limited',
  ),
  loop(
    'rain.mp3',
    'rain',
    'fs-578730',
    9.6,
    14.5,
    'highpass=f=180,lowpass=f=9500',
    -27,
    2.5,
    2,
    'steady rain on boards, for a wet deck; rumble trimmed',
  ),
  loop(
    'insects.mp3',
    'insects',
    'fs-163697',
    20,
    12.5,
    'pan=mono|c0=0.5*c0+0.5*c1,highpass=f=1900,lowpass=f=8500',
    -30,
    2.5,
    1,
    'crickets on the island of Mljet; the surf under them removed and the top rolled off for distance',
  ),
  shot(
    'bell-1.mp3',
    'bell',
    'fs-782970',
    { start: 9.4, duration: 10.2 },
    BELL,
    -26,
    { in: 0.6, out: 3.5 },
    'the last strokes of a peal in Naples, softened for distance',
  ),
  shot(
    'bell-2.mp3',
    'bell',
    'fs-369678',
    { start: 87.5, duration: 9.5 },
    BELL,
    -26,
    { in: 0.6, out: 3.5 },
    'a bell in Palermo left to ring out, softened for distance',
  ),
  shot(
    'dog-1.mp3',
    'dog',
    'fs-705299',
    { start: 112.7, duration: 2.6 },
    DOG,
    -27,
    { in: 0.05, out: 0.5 },
    'a far bark with its echo off the houses',
  ),
  shot(
    'dog-2.mp3',
    'dog',
    'fs-705299',
    { start: 119.2, duration: 2.7 },
    DOG,
    -27,
    { in: 0.05, out: 0.5 },
    'a few far barks with their echo',
  ),
  shot(
    'dog-3.mp3',
    'dog',
    'fs-705299',
    { start: 129.7, duration: 2.3 },
    DOG,
    -27,
    { in: 0.05, out: 0.5 },
    'a far bark with its echo off the houses',
  ),
];

/** Plain-language list of everything done to a file, generated so it cannot drift from the recipe. */
export function describeEdits(s: SoundFile): string {
  const parts: string[] = [];
  if (s.trim) parts.push(`${s.trim.start}–${+(s.trim.start + s.trim.duration).toFixed(2)} s of the source`);
  parts.push(s.note);
  parts.push(`normalised to ${s.lufs} LUFS`);
  if (s.seamSec) parts.push(`${s.seamSec} s seam cross-fade for looping`);
  if (s.fade) parts.push(`fades ${s.fade.in}/${s.fade.out} s`);
  parts.push(`${s.channels === 2 ? 'stereo' : 'mono'} ${s.kbps} kbps MP3`);
  return parts.join('; ');
}

export interface SoundCredit {
  readonly source: SoundSource;
  readonly files: readonly { readonly file: string; readonly edits: string }[];
}

/** Credits grouped by source recording, in manifest order. */
export function soundCredits(sounds: readonly SoundFile[] = SAILING_SOUNDS): SoundCredit[] {
  const bySource = new Map<SoundSourceId, { file: string; edits: string }[]>();
  for (const s of sounds) {
    const list = bySource.get(s.source) ?? [];
    list.push({ file: s.file, edits: describeEdits(s) });
    bySource.set(s.source, list);
  }
  return [...bySource].map(([id, files]) => ({ source: SOUND_SOURCES[id], files }));
}
