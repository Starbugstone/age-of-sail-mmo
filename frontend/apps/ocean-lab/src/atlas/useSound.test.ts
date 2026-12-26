import { effectScope, nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGameApi } from '@aos/game-api';
import { createSession } from '../account/session';
import type { OnlineAccount } from '../gameBoot';
import { memoryStore, type SoloStore } from './soloStore';
import { useSound } from './useSound';

const mix = { muted: true, volume: 39, ambient: 0, effects: 81, revision: 3 };
const user = {
  id: 8,
  email: 'bea@example.test',
  displayName: 'Bea Conti',
  emailVerified: true,
  admin: false,
  createdAt: '2026-12-13T09:00:00+00:00',
  sound: mix,
};

async function setup() {
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
    if (init?.method === 'PUT') return new Response(null, { status: 204 });
    if (init?.method === 'POST')
      return Response.json({ user: { ...user, sound: { ...mix, muted: false, volume: 9, revision: 5 } } });
    return Response.json({ authenticated: true, user });
  });
  const session = createSession({
    api: createGameApi({ pageUrl: 'https://game.test/', fetch }),
    restart: vi.fn(),
    signedInAgain: vi.fn(),
    now: () => 0,
    schedule: () => vi.fn(),
  });
  await session.boot();
  return { session, fetch };
}

function controls(account?: OnlineAccount, store?: SoloStore) {
  const scope = effectScope();
  const state = scope.run(() => useSound(account, store))!;
  const audio = { setVolume: vi.fn(), setMuted: vi.fn(), setBusVolume: vi.fn() };
  state.bindAudio(audio);
  return { ...state, audio, stop: () => scope.stop() };
}

describe('sailing and town sound', () => {
  const identity = { kind: 'captain', userId: 8, captainId: 17, displayName: 'Ada' } as const;
  const stop: Array<() => void> = [];
  afterEach(() => {
    for (const dispose of stop.splice(0)) dispose();
  });

  it('sets the complete mix synchronously at audio creation, then uses the same controls for a new sign-in', async () => {
    const { session, fetch } = await setup();
    const game = controls({ session, identity });
    stop.push(game.stop);
    expect(game.audio.setMuted).toHaveBeenLastCalledWith(true);
    expect(game.audio.setVolume).toHaveBeenLastCalledWith(0.39);
    expect(game.audio.setBusVolume).toHaveBeenCalledWith('ambient', 0);
    expect(game.audio.setBusVolume).toHaveBeenCalledWith('effects', 0.81);
    expect(fetch).toHaveBeenCalledOnce();
    fetch.mockResolvedValueOnce(Response.json({ authenticated: false }));
    await session.doubtSession();
    expect(session.state.expired).toBe(true);
    await session.signIn({ email: user.email, password: 'secret' });
    await nextTick();
    expect(game.audio.setVolume).toHaveBeenLastCalledWith(0.09);
    expect(game.audio.setMuted).toHaveBeenLastCalledWith(false);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('previews slider input locally and sends only the committed change, then preserves levels on town mute', async () => {
    const { session, fetch } = await setup();
    const game = controls({ session, identity });
    stop.push(game.stop);
    for (let volume = 20; volume <= 75; volume++) game.changeSound({ volume }, true);
    await nextTick();
    expect(game.audio.setVolume).toHaveBeenLastCalledWith(0.75);
    expect(fetch).toHaveBeenCalledOnce();
    game.changeSound({ volume: 75 });
    await vi.waitFor(() => expect(game.soundStatus.value).toBe('saved'));
    expect(fetch).toHaveBeenCalledTimes(2);
    game.changeSound({ muted: false });
    await vi.waitFor(() => expect(game.soundStatus.value).toBe('saved'));
    expect(game.audio.setMuted).toHaveBeenLastCalledWith(false);
    expect(game.sound.value).toMatchObject({ ...mix, muted: false, volume: 75, revision: 5 });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('restores a committed solo mix across reloads without persisting previews', () => {
    const store = memoryStore();
    const solo = controls(undefined, store);
    stop.push(solo.stop);
    const levels = { muted: true, volume: 0, ambient: 84, effects: 67 };
    solo.changeSound(levels);
    solo.changeSound({ effects: 55 }, true);
    const reloaded = controls(undefined, store);
    stop.push(reloaded.stop);
    expect(reloaded.sound.value).toEqual(levels);
    expect(reloaded.audio.setVolume).toHaveBeenLastCalledWith(0);
    expect(reloaded.audio.setMuted).toHaveBeenLastCalledWith(true);
  });

  it.each([
    '{',
    'null',
    '[]',
    ...[{ volume: -1 }, { effects: 101 }, { muted: 1 }, { ambient: '0' }, { volume: 1.2 }].map((bad) =>
      JSON.stringify({ ...mix, ...bad }),
    ),
  ])('ignores a malformed solo save %s', (raw) => {
    const solo = controls(undefined, { getItem: () => raw, setItem: vi.fn() });
    stop.push(solo.stop);
    expect(solo.sound.value).toEqual({ muted: false, volume: 60, ambient: 100, effects: 100 });
  });

  it('still applies changes when this browser refuses storage', async () => {
    const denied = () => {
      throw Error('Storage blocked');
    };
    const solo = controls(undefined, { getItem: denied, setItem: denied });
    stop.push(solo.stop);
    solo.changeSound({ muted: true });
    await nextTick();
    expect(solo.audio.setMuted).toHaveBeenLastCalledWith(true);
  });

  it('keeps guests page-only and signed-in play independent of the solo store', async () => {
    const { session, fetch } = await setup();
    const store = { getItem: vi.fn(() => JSON.stringify({ ...mix, volume: 28 })), setItem: vi.fn() };
    const guest = controls({ session, identity: { kind: 'guest', label: 'Guest 1234' } }, store);
    const changed = controls({ session, identity: { ...identity, userId: 3 } }, store);
    const captain = controls({ session, identity }, store);
    stop.push(guest.stop, changed.stop, captain.stop);
    expect(guest.sound.value).toEqual({ muted: false, volume: 60, ambient: 100, effects: 100 });
    guest.changeSound({ volume: 11 });
    changed.changeSound({ muted: false });
    expect(changed.sound.value.muted).toBe(true);
    expect(changed.sound.value.volume).toBe(60);
    expect(guest.sound.value.volume).toBe(11);
    expect(guest.sound.value.ambient).toBe(100);
    expect(session.state.user?.sound).toEqual(mix);
    expect(fetch).toHaveBeenCalledOnce();
    captain.changeSound({ muted: false });
    await vi.waitFor(() => expect(captain.soundStatus.value).toBe('saved'));
    expect(store.getItem).not.toHaveBeenCalled();
    expect(store.setItem).not.toHaveBeenCalled();
  });
});
