import { afterEach, describe, expect, it, vi } from 'vitest';
import { HelmKeyboard } from './input';

const press = (target: EventTarget, code: string, type = 'keydown', repeat = false) =>
  target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, key: code, repeat }));

describe('the helm under the hand', () => {
  vi.stubGlobal('Element', class {});
  afterEach(() => vi.clearAllMocks());
  const target = new EventTarget();
  const act = vi.fn();
  const sails = vi.fn();
  let atHelm = true;
  const helm = new HelmKeyboard(target as Window, act, () => atHelm, sails);

  it('has the order in the same event, before any frame', () => {
    press(target, 'KeyD');
    expect(helm.rudder()).toBe(1);
    press(target, 'KeyA');
    expect(helm.rudder()).toBe(0);
    press(target, 'KeyD', 'keyup');
    expect(helm.rudder()).toBe(-1);
    press(target, 'KeyA', 'keyup');
    expect(helm.rudder()).toBe(0);
    press(target, 'KeyW');
    expect(sails).toHaveBeenCalledExactlyOnceWith('full');
  });

  it.each([
    ['C', 'recentre'],
    ['V', 'captainView'],
  ])('changes the view on %s, only at the helm and once a press', (key, action) => {
    atHelm = true;
    press(target, 'Key' + key);
    press(target, 'Key' + key, 'keydown', true);
    expect(act).toHaveBeenCalledExactlyOnceWith(action);
    atHelm = false;
    press(target, 'Key' + key);
    expect(act).toHaveBeenCalledOnce();
  });
});
