import { expect, test } from 'vitest';
import { shortcut } from './keys';

const press = (key: string, code: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>>) => ({
  key,
  code,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

test('Ctrl is the modifier on Linux and Windows, Cmd on macOS', () => {
  expect(shortcut(press('s', 'KeyS', { ctrlKey: true }), false)).toBe('Mod-s');
  expect(shortcut(press('s', 'KeyS', { metaKey: true }), true)).toBe('Mod-s');
  expect(shortcut(press('s', 'KeyS', { ctrlKey: true }), true)).toBeNull();
  expect(shortcut(press('s', 'KeyS', {}), false)).toBeNull();
});

test('Shift is part of the name', () => {
  expect(shortcut(press('S', 'KeyS', { ctrlKey: true, shiftKey: true }), false)).toBe('Mod-Shift-s');
});

test('a non-Latin layout falls back to the physical key', () => {
  expect(shortcut(press('ы', 'KeyS', { ctrlKey: true }), false)).toBe('Mod-s');
  expect(shortcut(press('щ', 'KeyO', { metaKey: true }), true)).toBe('Mod-o');
});

test('AltGr combinations are left alone', () => {
  expect(shortcut(press('s', 'KeyS', { ctrlKey: true, altKey: true }), false)).toBeNull();
});
