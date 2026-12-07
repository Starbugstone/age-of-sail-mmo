import { describe, expect, it } from 'vitest';
import { helmAction } from './input';

describe('helm action keys', () => {
  it.each(['Slash', 'KeyM', 'Minus'])('opens help for ? reported on %s', (code) => {
    expect(helmAction({ key: '?', code })).toBe('help');
  });

  it('keeps the positional chart key and ignores the bare slash', () => {
    expect(helmAction({ key: 'm', code: 'KeyM' })).toBe('chart');
    expect(helmAction({ key: ',', code: 'KeyM' })).toBe('chart');
    expect(helmAction({ key: '/', code: 'Slash' })).toBeUndefined();
  });
});
