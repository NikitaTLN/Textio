import { expect, test, vi } from 'vitest';
import { defaults, initSettings, loadSettings, onSettingChange, setSetting, settings } from './settings';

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

test('changing a setting applies it, saves it, and tells listeners; a bad value does nothing', () => {
  const style = { setProperty: vi.fn() };
  vi.stubGlobal('document', { documentElement: { style } });
  const save = vi.fn();
  const heard = vi.fn();
  initSettings({ zoom: 1.5 }, save);
  onSettingChange(heard);
  expect(style.setProperty).toHaveBeenCalledWith('--editor-size', '24px');

  setSetting('vimKeys', true);
  expect(settings().vimKeys).toBe(true);
  expect(save).toHaveBeenCalledWith({ ...defaults, zoom: 1.5, vimKeys: true });
  expect(heard).toHaveBeenCalledWith('vimKeys');

  setSetting('zoom', 99);
  setSetting('vimKeys', true);
  expect(settings().zoom).toBe(1.5);
  expect(save).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals();
});
