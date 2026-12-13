import { expect, test } from 'vitest';
import { keyLabel, shortcut } from './keys';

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

test('symbol keys keep their own name', () => {
  expect(shortcut(press('/', 'Slash', { ctrlKey: true }), false)).toBe('Mod-/');
  expect(shortcut(press(',', 'Comma', { metaKey: true }), true)).toBe('Mod-,');
  expect(shortcut(press('-', 'Minus', { ctrlKey: true }), false)).toBe('Mod--');
  expect(shortcut(press('+', 'Equal', { ctrlKey: true, shiftKey: true }), false)).toBe('Mod-Shift-+');
  expect(shortcut(press('0', 'Digit0', { ctrlKey: true }), false)).toBe('Mod-0');
});

test('a non-Latin layout falls back to the physical key', () => {
  expect(shortcut(press('ы', 'KeyS', { ctrlKey: true }), false)).toBe('Mod-s');
  expect(shortcut(press('щ', 'KeyO', { metaKey: true }), true)).toBe('Mod-o');
});

test('AltGr combinations are left alone, but Option works on macOS', () => {
  expect(shortcut(press('s', 'KeyS', { ctrlKey: true, altKey: true }), false)).toBeNull();
  expect(shortcut(press('ƒ', 'KeyF', { metaKey: true, altKey: true }), true)).toBe('Mod-Alt-f');
});

test('Ctrl+Cmd+F stays available to the system for Full Screen', () => {
  expect(shortcut(press('f', 'KeyF', { ctrlKey: true, metaKey: true }), true)).toBeNull();
});

test('shortcuts are shown the way each platform writes them', () => {
  expect(keyLabel('Mod-Shift-s', true)).toBe('⇧⌘S');
  expect(keyLabel('Mod-Shift-s', false)).toBe('Ctrl+Shift+S');
  expect(keyLabel('Mod--', false)).toBe('Ctrl+-');
  expect(keyLabel('Mod-Alt-f', true)).toBe('⌥⌘F');
  expect(keyLabel('Mod-/', true)).toBe('⌘/');
});
