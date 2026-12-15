import { computed, shallowRef, watch } from 'vue';
import type { SeaAudio } from '@aos/audio';
import type { SoundSettings } from '@aos/game-api';
import type { OnlineAccount } from '../gameBoot';
import type { SoloStore } from './soloStore';

type Mixer = Pick<SeaAudio, 'setVolume' | 'setBusVolume' | 'setMuted'>;
const defaults: SoundSettings = { muted: false, volume: 60, ambient: 100, effects: 100 };
const silent = { ...defaults, muted: true };
const soloKey = 'maestrale.mediterranean.solo.sound.v1';
const percentage = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100;

function loadSoloSound(store?: SoloStore): SoundSettings {
  try {
    const raw = store?.getItem(soloKey);
    if (!raw) return defaults;
    const value: unknown = JSON.parse(raw);
    if (
      !value ||
      typeof value !== 'object' ||
      !('muted' in value) ||
      typeof value.muted !== 'boolean' ||
      !('volume' in value) ||
      !percentage(value.volume) ||
      !('ambient' in value) ||
      !percentage(value.ambient) ||
      !('effects' in value) ||
      !percentage(value.effects)
    )
      return defaults;
    const { muted, volume, ambient, effects } = value;
    return { muted, volume, ambient, effects };
  } catch {
    return defaults;
  }
}

export function useSound(account?: OnlineAccount | null, soloStore?: SoloStore) {
  const userId = account?.identity.kind === 'captain' ? account.identity.userId : undefined;
  const session = userId === undefined ? undefined : account?.session;
  const store = account ? undefined : soloStore;
  const local = shallowRef(loadSoloSound(store));
  const preview = shallowRef<Partial<SoundSettings>>();
  const active = computed(() => !session || (!session.state.expired && session.state.user?.id === userId));
  const current = computed(() => {
    if (!session) return local.value;
    if (!active.value) return silent;
    return session.state.pendingSound ?? session.state.user?.sound ?? silent;
  });
  const sound = computed(() => (preview.value ? { ...current.value, ...preview.value } : current.value));
  const soundStatus = computed(() =>
    session && !session.state.user?.sound ? 'unavailable' : session?.state.soundStatus,
  );
  watch(active, () => (preview.value = undefined), { flush: 'sync' });

  function changeSound(patch: Partial<SoundSettings>, previewOnly = false) {
    if (!active.value) return;
    if (previewOnly) {
      preview.value = patch;
      return;
    }
    preview.value = undefined;
    const next = { ...current.value, ...patch };
    if (session) {
      void session.changeSound(next);
      return;
    }
    local.value = next;
    try {
      store?.setItem(soloKey, JSON.stringify(next));
    } catch {
      // Storage can be blocked even when the browser exposes localStorage.
    }
  }

  // Apply the stored mix before the first gesture can unlock Web Audio, including in town.
  let mixer: Mixer | undefined;
  function apply(settings: SoundSettings) {
    mixer?.setVolume(settings.volume / 100);
    mixer?.setBusVolume('ambient', settings.ambient / 100);
    mixer?.setBusVolume('effects', settings.effects / 100);
    mixer?.setMuted(settings.muted);
  }
  function bindAudio(audio: Mixer) {
    mixer = audio;
    apply(sound.value);
  }
  watch(sound, apply);
  return { sound, soundStatus, changeSound, bindAudio };
}
