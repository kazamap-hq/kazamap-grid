import { describe, expect, it } from 'vitest';
import { DEFAULT_KEY_BINDINGS, VIM_KEY_BINDINGS, createKeyTracker, formatKey, keyBindingEntries, matchesKey, mergeKeyBindings, type GridKeyBindings } from './keyboard';

const ev = (key: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; code: string }> = {}) => ({
  key,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe('matchesKey', () => {
  it('Mod is Meta on Mac and Ctrl elsewhere', () => {
    expect(matchesKey('Mod+Home', ev('Home', { metaKey: true }), true)).toBe(true);
    expect(matchesKey('Mod+Home', ev('Home', { ctrlKey: true }), true)).toBe(false);
    expect(matchesKey('Mod+Home', ev('Home', { ctrlKey: true }), false)).toBe(true);
    expect(matchesKey('Mod+Home', ev('Home', { metaKey: true }), false)).toBe(false);
  });

  it('matches only when exactly the written modifiers are pressed', () => {
    expect(matchesKey('Enter', ev('Enter'), false)).toBe(true);
    expect(matchesKey('Enter', ev('Enter', { shiftKey: true }), false)).toBe(false);
    expect(matchesKey('Enter', ev('Enter', { ctrlKey: true }), false)).toBe(false);
    expect(matchesKey('Shift+Tab', ev('Tab', { shiftKey: true }), false)).toBe(true);
    expect(matchesKey('Shift+Tab', ev('Tab'), false)).toBe(false);
  });

  it('compares single-character keys by the typed character, ignoring Shift', () => {
    expect(matchesKey('G', ev('G', { shiftKey: true }), false)).toBe(true);
    expect(matchesKey('G', ev('g'), false)).toBe(false);
    expect(matchesKey('g', ev('G', { shiftKey: true }), false)).toBe(false);
    expect(matchesKey('$', ev('$', { shiftKey: true }), false)).toBe(true);
    expect(matchesKey('0', ev('0'), false)).toBe(true);
  });

  it('compares Shift too for characters with modifiers', () => {
    expect(matchesKey('Ctrl+d', ev('d', { ctrlKey: true }), false)).toBe(true);
    expect(matchesKey('Ctrl+d', ev('D', { ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(matchesKey('Mod+Shift+C', ev('C', { metaKey: true, shiftKey: true }), true)).toBe(true);
    expect(matchesKey('Mod+Shift+C', ev('c', { metaKey: true }), true)).toBe(false);
  });

  it('also compares letters with Alt by physical key (e.code) (Option+v on Mac is √)', () => {
    expect(matchesKey('Alt+v', ev('√', { altKey: true, code: 'KeyV' }), true)).toBe(true);
    expect(matchesKey('Alt+v', ev('v', { altKey: true, code: 'KeyV' }), false)).toBe(true);
    expect(matchesKey('Alt+v', ev('√', { altKey: true, code: 'KeyB' }), true)).toBe(false);
  });

  it('Space is the space bar; a trailing + is the key itself', () => {
    expect(matchesKey('Space', ev(' '), false)).toBe(true);
    expect(matchesKey('Space', ev(' ', { shiftKey: true }), false)).toBe(false);
    expect(matchesKey('Shift+Space', ev(' ', { shiftKey: true }), false)).toBe(true);
    expect(matchesKey('Ctrl++', ev('+', { ctrlKey: true }), false)).toBe(true);
  });

  it('an array matches if any key matches; undefined never matches', () => {
    expect(matchesKey(['Delete', 'Backspace'], ev('Backspace'), false)).toBe(true);
    expect(matchesKey(undefined, ev('Enter'), false)).toBe(false);
  });

  it('does not match key sequences', () => {
    expect(matchesKey('g g', ev('g'), false)).toBe(false);
  });
});

// Looks up bindings with custom applied over the defaults (the pressed keys are remembered)
const resolverOf = (custom?: GridKeyBindings, timeout?: number) => {
  const resolve = createKeyTracker(false, timeout);
  const entries = keyBindingEntries(custom);
  return (e: ReturnType<typeof ev>, now = 0) => resolve(e, entries, now);
};

describe('keyBindingEntries / createKeyTracker', () => {
  it('looks up the default bindings', () => {
    const resolve = resolverOf();
    expect(resolve(ev('ArrowDown')).matched).toEqual(['moveDown']);
    expect(resolve(ev('Enter')).matched).toEqual(['edit']);
    expect(resolve(ev('End', { ctrlKey: true })).matched).toEqual(['moveLast']);
    expect(resolve(ev('c', { ctrlKey: true })).matched).toEqual(['copyCell']);
    expect(resolve(ev('j'))).toEqual({ matched: [], pending: false });
  });

  it('returns all actions bound to the same key (Space)', () => {
    expect(resolverOf()(ev(' ')).matched).toEqual(['toggleValue', 'toggleSelect']);
  });

  it('false disables the action', () => {
    const resolve = resolverOf({ toggleValue: false, clearCell: false });
    expect(resolve(ev(' ')).matched).toEqual(['toggleSelect']);
    expect(resolve(ev('Delete')).matched).toEqual([]);
  });

  it('replaces the default keys of listed actions (use mergeKeyBindings to add)', () => {
    const resolve = resolverOf({ edit: 'e' });
    expect(resolve(ev('e')).matched).toEqual(['edit']);
    expect(resolve(ev('Enter')).matched).toEqual([]);
  });

  it('the vim preset keeps the default keys', () => {
    const resolve = resolverOf(VIM_KEY_BINDINGS);
    expect(resolve(ev('j')).matched).toEqual(['moveDown']);
    expect(resolve(ev('ArrowDown')).matched).toEqual(['moveDown']);
    expect(resolve(ev('G', { shiftKey: true })).matched).toEqual(['moveBottom']);
  });

  it('key sequences ("g g"): waits on the first key, matches on the second, then forgets the sequence', () => {
    const resolve = resolverOf(VIM_KEY_BINDINGS);
    expect(resolve(ev('g'), 0)).toEqual({ matched: [], pending: true });
    expect(resolve(ev('g'), 300)).toEqual({ matched: ['moveTop'], pending: false });
    expect(resolve(ev('g'), 400)).toEqual({ matched: [], pending: true });
  });

  it('waits 1 second after the previous key, then starts over', () => {
    const resolve = resolverOf(VIM_KEY_BINDINGS);
    resolve(ev('g'), 0);
    expect(resolve(ev('g'), 1001)).toEqual({ matched: [], pending: true });
    expect(resolve(ev('g'), 2001).matched).toEqual(['moveTop']);
  });

  it("another key mid-sequence looks up that key's bindings; a modifier alone does not break the sequence", () => {
    const resolve = resolverOf(VIM_KEY_BINDINGS);
    resolve(ev('g'), 0);
    expect(resolve(ev('j'), 100).matched).toEqual(['moveDown']);
    expect(resolve(ev('g'), 200).pending).toBe(true);
    expect(resolve(ev('x'), 300)).toEqual({ matched: [], pending: false });
    expect(resolve(ev('g'), 400).pending).toBe(true);

    const seq = resolverOf({ moveBottom: 'g G', pageDown: 'Ctrl+x Ctrl+s' });
    seq(ev('g'), 0);
    expect(seq(ev('Shift', { shiftKey: true }), 100)).toEqual({ matched: [], pending: false });
    expect(seq(ev('G', { shiftKey: true }), 200).matched).toEqual(['moveBottom']);
    seq(ev('x', { ctrlKey: true }), 300);
    expect(seq(ev('s', { ctrlKey: true }), 400).matched).toEqual(['pageDown']);
  });

  it('a single-key binding equal to the first key of a sequence never fires because the grid waits', () => {
    const resolve = resolverOf({ edit: 'g', moveTop: 'g g' });
    expect(resolve(ev('g'), 0)).toEqual({ matched: [], pending: true });
    expect(resolve(ev('g'), 100).matched).toEqual(['moveTop']);
  });

  it('can look up other entries too (row action shortcuts)', () => {
    const resolve = createKeyTracker(false);
    const entries: [string, string | string[] | undefined][] = [
      ['delete', 'd d'],
      ['open', ['o', 'Enter']],
      ['none', undefined],
    ];
    expect(resolve(ev('d'), entries, 0).pending).toBe(true);
    expect(resolve(ev('d'), entries, 100).matched).toEqual(['delete']);
    expect(resolve(ev('Enter'), entries, 200).matched).toEqual(['open']);
  });
});

describe('mergeKeyBindings', () => {
  it('combines keys for the same action', () => {
    expect(mergeKeyBindings({ edit: 'Enter' }, { edit: ['e'] }, undefined).edit).toEqual(['Enter', 'e']);
    expect(mergeKeyBindings(VIM_KEY_BINDINGS, { edit: ['e'] }).edit).toEqual([...DEFAULT_KEY_BINDINGS.edit, 'i', 'a', 'e']);
  });

  it('false removes the keys so far (keys can be added afterwards)', () => {
    expect(mergeKeyBindings({ edit: ['Enter'] }, { edit: false }).edit).toBe(false);
    expect(mergeKeyBindings({ edit: ['Enter'] }, { edit: false }, { edit: 'e' }).edit).toEqual(['e']);
  });
});

describe('formatKey', () => {
  it('uses symbols on Mac and joins with + elsewhere', () => {
    expect(formatKey('Mod+Shift+C', true)).toBe('⇧⌘C');
    expect(formatKey('Mod+Shift+C', false)).toBe('Ctrl+Shift+C');
    expect(formatKey('Mod+Delete', true)).toBe('⌘Del');
    expect(formatKey('Ctrl+Enter', true)).toBe('⌃Enter');
  });

  it('arrows, Space, and function keys', () => {
    expect(formatKey('ArrowUp', false)).toBe('↑');
    expect(formatKey('Space', false)).toBe('Space');
    expect(formatKey('Shift+F10', false)).toBe('Shift+F10');
  });

  it('separates key sequences with spaces', () => {
    expect(formatKey('d d', false)).toBe('D D');
    expect(formatKey('Ctrl+x Ctrl+s', true)).toBe('⌃X ⌃S');
  });
});
