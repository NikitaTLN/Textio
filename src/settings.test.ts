import { expect, test, vi } from 'vitest';
import v0 from './fixtures/settings-v0.json';
import v1 from './fixtures/settings-v1.json';
import v2 from './fixtures/settings-v2.json';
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
  setSettings,
  settings,
  valid,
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

test('a version 0 file picks up the new font keys and fluid widths', () => {
  expect(migrate(v0)).toEqual({
    version: VERSION,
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
  expect(loadSettings({ ...v0, columnWidth: 72, previewWidth: 80 })).toMatchObject({
    columnWidth: 0, previewWidth: 80, editorFontSize: 18,
  });
});

test('each old default width becomes fluid, preserving custom widths and zero insets', () => {
  expect(loadSettings(v1)).toEqual({ ...defaults, ...v1, version: VERSION, columnWidth: 0, previewWidth: 0 });
  expect(loadSettings({ ...v1, columnWidth: 68 })).toMatchObject({ columnWidth: 68, previewWidth: 0 });
  expect(loadSettings({ ...v1, previewWidth: 72 })).toMatchObject({ columnWidth: 0, previewWidth: 72 });
  expect(loadSettings({ ...v1, columnWidth: 90, previewWidth: 96 })).toMatchObject({ columnWidth: 90, previewWidth: 96 });
});

test('the old math switch gives way to Typst, whichever way it was set', () => {
  const warn = vi.fn();
  expect(loadSettings(v2, warn)).toEqual({ ...defaults, darkTheme: 'night', columnWidth: 72 });
  expect(loadSettings({ ...v2, math: false }, warn).math).toBe('typst');
  expect(loadSettings({ version: VERSION, math: 'latex' }, warn).math).toBe('latex');
  expect(warn).not.toHaveBeenCalled();
  expect(loadSettings({ version: VERSION, math: true }, warn).math).toBe('typst');
  expect(warn).toHaveBeenCalledTimes(1);
});

test.each([[80, 0], [0, 80]])('default width migration preserves saved %ipx side and %ipx top padding', (paddingX, paddingY) => {
  expect(loadSettings({ ...v1, paddingX, paddingY })).toMatchObject({ columnWidth: 0, previewWidth: 0, paddingX, paddingY });
});

test.each(['columnWidth', 'previewWidth'] as const)('%s accepts full width or a limit from 20 to 400', (key) => {
  expect(defaults[key]).toBe(0);
  for (const width of [0, 20, 72, 400]) expect(valid[key](width)).toBe(true);
  for (const width of [-1, 1, 19, 401, NaN, '0', false, null]) expect(valid[key](width)).toBe(false);
});

test('line number gap defaults to 12 and accepts only whole pixels from 0 to 64', () => {
  expect(loadSettings(v1).lineNumberGap).toBe(12);
  for (const gap of [0, 1, 23, 64]) expect(valid.lineNumberGap(gap)).toBe(true);
  for (const gap of [-1, 0.5, 65, '1', null]) expect(valid.lineNumberGap(gap)).toBe(false);
});

test('line number gap applies live, persists with numbers hidden and resets independently', () => {
  const style = page();
  const save = vi.fn();
  initSettings({ version: VERSION, paddingX: 80, paddingY: 0 }, save);
  setSetting('lineNumberGap', 0);
  expect(style.setProperty).toHaveBeenCalledWith('--line-number-gap', '0px');
  expect(loadSettings(save.mock.calls[0]![0])).toMatchObject({ lineNumbers: false, lineNumberGap: 0 });
  adoptSettings({ ...settings(), lineNumberGap: 64 });
  expect(style.setProperty).toHaveBeenCalledWith('--line-number-gap', '64px');
  expect(save).toHaveBeenCalledTimes(1);
  resetSettings(['lineNumberGap']);
  expect(settings()).toMatchObject({ lineNumberGap: 12, paddingX: 80, paddingY: 0 });
  vi.unstubAllGlobals();
});

test('explicit widths survive saving and reloading after migration, and reset independently', () => {
  const style = page();
  const save = vi.fn();
  initSettings(v1, save);
  expect(style.setProperty).toHaveBeenCalledWith('--column-width', 'none');
  expect(style.setProperty).toHaveBeenCalledWith('--preview-width', 'none');
  setSettings({ columnWidth: 72, previewWidth: 68 });
  expect(style.setProperty).toHaveBeenCalledWith('--column-width', '72ch');
  expect(style.setProperty).toHaveBeenCalledWith('--preview-width', '68ch');
  expect(loadSettings(save.mock.calls[0]![0])).toMatchObject({ version: VERSION, columnWidth: 72, previewWidth: 68 });
  resetSettings(['columnWidth']);
  expect(settings()).toMatchObject({ columnWidth: 0, previewWidth: 68 });
  resetSettings(['previewWidth']);
  expect(settings()).toMatchObject({ columnWidth: 0, previewWidth: 0, paddingX: 0, paddingY: 0 });
  vi.unstubAllGlobals();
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
  expect(style.setProperty).toHaveBeenCalledWith('--pad-y', '32px');
  expect(style.setProperty).toHaveBeenCalledWith('--cursor-blink', 'ease-in-out');
  expect(style.setProperty).toHaveBeenCalledWith('--scroll-behavior', 'smooth');

  initSettings({ version: 1, paddingX: 96, paddingY: 0, smoothCursor: false, smoothScrolling: false }, vi.fn());
  expect(style.setProperty).toHaveBeenCalledWith('--pad-x', '96px');
  expect(style.setProperty).toHaveBeenCalledWith('--pad-y', '0px');
  expect(style.setProperty).toHaveBeenCalledWith('--cursor-blink', 'steps(1)');
  expect(style.setProperty).toHaveBeenCalledWith('--scroll-behavior', 'auto');
  vi.unstubAllGlobals();
});

test('resetting a section only touches its own settings', () => {
  page();
  const save = vi.fn();
  initSettings({ version: VERSION, tabSize: 2, lineNumbers: true, math: 'latex' }, save);
  resetSettings(['tabSize', 'lineNumbers']);
  expect(settings()).toEqual({ ...defaults, math: 'latex' });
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
