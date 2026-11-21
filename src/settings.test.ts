import { expect, test, vi } from 'vitest';
import v0 from './fixtures/settings-v0.json';
import {
  VERSION,
  adoptSettings,
  defaults,
  initSettings,
  loadSettings,
  migrate,
  onSettingChange,
  resetSettings,
  setSetting,
  settings,
} from './settings';

const page = () => {
  const style = { setProperty: vi.fn() };
  vi.stubGlobal('document', { documentElement: { style } });
  return style;
};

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
  const s = loadSettings({ version: 1, mode: 'neon', editorFontSize: '20', columnWidth: 5, tabSize: 2.5, darkTheme: 'mine' }, warn);
  expect(s).toEqual({ ...defaults, darkTheme: 'mine' });
  expect(warn).toHaveBeenCalledTimes(4);
});

test('an unknown key is ignored with a warning', () => {
  const warn = vi.fn();
  expect(loadSettings({ version: 1, telemetry: true }, warn)).toEqual(defaults);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('telemetry'));
});

test('a version 0 file is migrated to version 1', () => {
  expect(migrate(v0)).toEqual({
    version: 1,
    mode: 'dark',
    editorFont: 'JetBrains Mono',
    editorFontSize: 18,
    editorLineHeight: 1.5,
    wordWrap: false,
  });
  const warn = vi.fn();
  expect(loadSettings(v0, warn)).toEqual({
    ...defaults,
    mode: 'dark',
    editorFont: 'JetBrains Mono',
    editorFontSize: 18,
    editorLineHeight: 1.5,
    wordWrap: false,
  });
  expect(warn).not.toHaveBeenCalled();
});

test('a current file is not touched by the migration, and a nonsense version counts as 0', () => {
  expect(migrate({ version: VERSION, editorFontSize: 20 })).toEqual({ version: VERSION, editorFontSize: 20 });
  expect(migrate({ version: 'one', fontSize: 20 })).toEqual({ version: VERSION, editorFontSize: 20 });
});

test('a file from a newer Textio still loads, with a warning', () => {
  const warn = vi.fn();
  expect(loadSettings({ version: VERSION + 1, mode: 'dark', futureKey: 1 }, warn)).toEqual({ ...defaults, mode: 'dark' });
  expect(warn).toHaveBeenCalledTimes(2);
});

test('changing a setting applies it, saves it, and tells listeners; a bad value does nothing', () => {
  const style = page();
  const save = vi.fn();
  const heard = vi.fn();
  initSettings({ version: 1, zoom: 1.5 }, save);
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

test('with no font chosen, the editor and the view get pleasant system fonts, and a chosen font goes first', () => {
  const style = page();
  initSettings(null, vi.fn());
  expect(style.setProperty).toHaveBeenCalledWith('--editor-font', expect.stringMatching(/^Menlo, .*monospace$/));
  expect(style.setProperty).toHaveBeenCalledWith('--preview-font', expect.stringMatching(/^Charter, .*serif$/));
  initSettings({ version: 1, editorFont: 'Fira Code', previewFont: 'My "Own" Font' }, vi.fn());
  expect(style.setProperty).toHaveBeenCalledWith('--editor-font', expect.stringMatching(/^"Fira Code", Menlo, /));
  expect(style.setProperty).toHaveBeenCalledWith('--preview-font', expect.stringMatching(/^"My Own Font", Charter, /));
  vi.unstubAllGlobals();
});

test('padding and smooth motion reach the page as CSS variables', () => {
  const style = page();
  initSettings(null, vi.fn());
  expect(style.setProperty).toHaveBeenCalledWith('--pad-x', '24px');
  expect(style.setProperty).toHaveBeenCalledWith('--pad-y', '80px');
  expect(style.setProperty).toHaveBeenCalledWith('--cursor-move', '90ms');
  expect(style.setProperty).toHaveBeenCalledWith('--cursor-blink', 'ease-in-out');
  expect(style.setProperty).toHaveBeenCalledWith('--scroll-behavior', 'smooth');

  initSettings({ version: 1, paddingX: 96, paddingY: 0, smoothCursor: false, smoothScrolling: false }, vi.fn());
  expect(style.setProperty).toHaveBeenCalledWith('--pad-x', '96px');
  expect(style.setProperty).toHaveBeenCalledWith('--pad-y', '0px');
  expect(style.setProperty).toHaveBeenCalledWith('--cursor-move', '0ms');
  expect(style.setProperty).toHaveBeenCalledWith('--cursor-blink', 'steps(1)');
  expect(style.setProperty).toHaveBeenCalledWith('--scroll-behavior', 'auto');
  vi.unstubAllGlobals();
});

test('resetting a section only touches its own settings', () => {
  page();
  const save = vi.fn();
  initSettings({ version: 1, tabSize: 2, lineNumbers: true, math: true }, save);
  resetSettings(['tabSize', 'lineNumbers']);
  expect(settings()).toEqual({ ...defaults, math: true });
  expect(save).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals();
});

test('settings saved by another window are taken over without saving again', () => {
  page();
  const save = vi.fn();
  const heard = vi.fn();
  initSettings(null, save);
  onSettingChange(heard);
  adoptSettings({ version: 1, mode: 'dark', tabSize: 2 });
  expect(settings()).toEqual({ ...defaults, mode: 'dark', tabSize: 2 });
  expect(heard.mock.calls.map((call) => call[0]).sort()).toEqual(['mode', 'tabSize']);
  expect(save).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
