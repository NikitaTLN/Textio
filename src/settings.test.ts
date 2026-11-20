import { expect, test, vi } from 'vitest';
import { defaults, loadSettings } from './settings';

test('no settings file gives the defaults without a warning', () => {
  const warn = vi.fn();
  expect(loadSettings(null, warn)).toEqual(defaults);
  expect(warn).not.toHaveBeenCalled();
});

test('a settings file that is not an object gives the defaults', () => {
  const warn = vi.fn();
  expect(loadSettings([1, 2], warn)).toEqual(defaults);
  expect(loadSettings('dark', warn)).toEqual(defaults);
  expect(warn).toHaveBeenCalledTimes(2);
});

test('good values are kept', () => {
  const s = loadSettings({ version: 1, mode: 'dark', editorFontSize: 20, wordWrap: false });
  expect(s).toEqual({ ...defaults, mode: 'dark', editorFontSize: 20, wordWrap: false });
});

test('a bad value falls back to its default and the other keys survive', () => {
  const warn = vi.fn();
  const s = loadSettings({ mode: 'neon', editorFontSize: '20', columnWidth: 5, darkTheme: 'mine' }, warn);
  expect(s).toEqual({ ...defaults, darkTheme: 'mine' });
  expect(warn).toHaveBeenCalledTimes(3);
});

test('an unknown key is ignored with a warning', () => {
  const warn = vi.fn();
  expect(loadSettings({ telemetry: true }, warn)).toEqual(defaults);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('telemetry'));
});
