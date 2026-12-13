// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import type { Font } from './font-picker';

const all: Font[] = Array.from({ length: 1000 }, (_, i) => ({ family: `Family ${String(i).padStart(4, '0')}`, monospace: i % 10 === 0 }));
all.push({ family: 'JetBrains Mono', monospace: true }, { family: 'Georgia', monospace: false });

// Counted by hand: the count has to span tests, since the list is kept for the session.
let scans = 0;
const invoke = async (command: string) => {
  expect(command).toBe('list_fonts');
  scans++;
  return all;
};
vi.mock('./font-picker.css', () => ({}));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('./fonts', () => ({ isInstalled: (name: string) => name === 'Hidden Font' }));
const { closeFontPicker, filterFonts, pickFont, visibleRows } = await import('./font-picker');

const options = () => [...document.querySelectorAll<HTMLElement>('.font-picker [role=option]')];
const type = (text: string) => {
  const input = document.querySelector<HTMLInputElement>('.font-picker input[type=text]')!;
  input.value = text;
  input.dispatchEvent(new Event('input'));
};
const key = (name: string) => document.querySelector('.font-picker [role=combobox]')!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
const open = async (value = '', onPick = vi.fn()) => {
  pickFont({ title: 'Editor font', value, onPick });
  await Promise.resolve();
  await Promise.resolve();
  return onPick;
};

beforeEach(() => closeFontPicker());

test('the search matches every word in any case, and can keep only monospace fonts', () => {
  expect(filterFonts(all, 'jet mono', false).map((f) => f.family)).toEqual(['JetBrains Mono']);
  expect(filterFonts(all, 'MONO BRAINS', false)).toHaveLength(1);
  expect(filterFonts(all, '', true)).toHaveLength(101);
  expect(filterFonts(all, 'georgia', true)).toHaveLength(0);
  expect(filterFonts(all, 'no such font', false)).toHaveLength(0);
});

test('only the rows on screen, and a few around them, are asked for', () => {
  expect(visibleRows(0, 320, 1000)).toEqual([0, 14]);
  expect(visibleRows(3200, 320, 1000)).toEqual([96, 114]);
  expect(visibleRows(0, 320, 3)).toEqual([0, 3]);
  expect(visibleRows(999999, 320, 1000)[1]).toBe(1000);
});

test('a list of 1,000 fonts draws a screenful of rows, each in its own typeface', async () => {
  await open();
  expect(options().length).toBeLessThan(20);
  expect(options()[0]!.textContent).toBe('System fontCurrent');
  expect(options()[1]!.textContent).toBe('Family 0000');
  expect(options()[1]!.querySelector<HTMLElement>('.font-name')!.style.fontFamily).toContain('"Family 0000"');
  // The whole list is still there to scroll through.
  expect(document.querySelector<HTMLElement>('.font-picker .rows > div')!.style.height).toBe(`${1003 * 32}px`);
});

test('the fonts are read once per session, not once per picker', async () => {
  await open();
  await open();
  expect(scans).toBe(1);
});

test('typing filters, and Enter picks the highlighted font', async () => {
  const onPick = await open();
  type('georg');
  expect(options().map((o) => o.textContent)).toEqual(['Use “georg”Not installed', 'Georgia']);
  key('ArrowDown');
  key('Enter');
  expect(onPick).toHaveBeenCalledWith('Georgia');
  expect(document.querySelector('.font-picker')).toBeNull();
});

test.each(['Editor font', 'View font', 'Interface font'])('the %s picker keeps its dialog title while searching', async (title) => {
  pickFont({ title, value: '', onPick: vi.fn() });
  await Promise.resolve();
  const dialog = document.querySelector('.font-picker[role=dialog]')!;
  const heading = dialog.querySelector('h2')!;
  expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
  expect(document.activeElement?.getAttribute('role')).toBe('combobox');
  type('georgia');
  expect(heading.textContent).toBe(title);
  expect(options().map((option) => option.textContent)).toEqual(['Georgia']);
});

test('a name that is not in the list can be used, with a warning unless the system knows it', async () => {
  const onPick = await open();
  type('Hidden Font');
  expect(options()[0]!.textContent).toBe('Use “Hidden Font”');
  type('My Own Font');
  expect(options()[0]!.textContent).toBe('Use “My Own Font”Not installed');
  key('Enter');
  expect(onPick).toHaveBeenCalledWith('My Own Font');
});

test('an exact name offers no extra row, the system font clears the choice, and Esc picks nothing', async () => {
  let onPick = await open('Georgia');
  type('GEORGIA');
  expect(options().map((o) => o.textContent)).toEqual(['GeorgiaCurrent']);
  key('Escape');
  expect(onPick).not.toHaveBeenCalled();
  expect(document.querySelector('.font-picker')).toBeNull();

  onPick = await open('Georgia');
  expect(options().some((o) => o.querySelector('.current') && o.textContent === 'GeorgiaCurrent')).toBe(true);
  type('');
  document.querySelector<HTMLElement>('.font-picker .rows')!.scrollTop = 0;
  document.querySelector('.font-picker .rows')!.dispatchEvent(new Event('scroll'));
  options()[0]!.click();
  expect(onPick).toHaveBeenCalledWith('');
});

test('keyboard selection stays in the virtual window and is announced by the search field', async () => {
  await open();
  for (let i = 0; i < 80; i++) key('ArrowDown');
  const search = document.querySelector('[role=combobox]')!;
  const option = document.getElementById(search.getAttribute('aria-activedescendant')!)!;
  expect(option.textContent).toBe('Family 0079');
  expect(option.getAttribute('aria-selected')).toBe('true');
  expect(options().length).toBeLessThan(20);
});
