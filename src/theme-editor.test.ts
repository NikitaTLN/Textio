// @vitest-environment jsdom
import { invoke } from '@tauri-apps/api/core';
import { expect, test, vi } from 'vitest';
import { defaults, initSettings, settings } from './settings';
import paper from './themes/paper.json';
import { tokens } from './theme';

vi.mock('./theme-editor.css', () => ({}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({}));
const { closeThemes, freeId, sample, toggleThemes } = await import('./theme-editor');

test('the sample document uses every color of a theme', () => {
  const root = sample();
  const used = new Set([root, ...root.querySelectorAll<HTMLElement>('[data-token]')].flatMap((node) => (node.dataset.token ?? '').split(' ')));
  used.delete('');
  expect([...used].sort()).toEqual([...tokens].sort());
});

test('each color in the sample is read from the theme, not fixed', () => {
  for (const node of sample().querySelectorAll<HTMLElement>('[data-token]')) {
    for (const token of node.dataset.token!.split(' ')) expect(node.getAttribute('style')).toContain(`var(--${token})`);
  }
});

test('a new theme gets an id made from its name that no other theme has', () => {
  expect(freeId('Paper copy', ['paper', 'ink'])).toBe('paper-copy');
  expect(freeId('Paper copy', ['paper', 'paper-copy'])).toBe('paper-copy-2');
  expect(freeId('Paper copy', ['paper-copy', 'paper-copy-2'])).toBe('paper-copy-3');
  expect(freeId('Ночь · Night!', [])).toBe('night');
  expect(freeId('***', [])).toBe('theme');
  expect(freeId('Ink', ['ink'])).toBe('ink-2');
});

test('a custom theme can be assigned to the slot for its edited type', async () => {
  initSettings(defaults, vi.fn());
  vi.mocked(invoke).mockImplementation(async (command) =>
    command === 'list_themes' ? [{ id: paper.id, builtin: true, theme: paper }] : undefined,
  );
  try {
    await toggleThemes(vi.fn());
    const name = () => document.querySelector<HTMLInputElement>('.themes input[aria-label="Theme name"]')!;
    const themeType = () => document.querySelector<HTMLSelectElement>('.themes select[aria-label="Theme type"]')!;
    expect(name().disabled).toBe(true);
    expect(themeType().disabled).toBe(true);
    const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('.themes .buttons button')];
    buttons().find((button) => button.textContent === 'Duplicate')!.click();
    const type = await vi.waitFor(() => {
      const field = themeType();
      expect(field.disabled).toBe(false);
      return field;
    });
    expect(name().disabled).toBe(false);
    type.value = 'dark';
    type.dispatchEvent(new Event('change'));

    const use = buttons()[0]!;
    expect(use.textContent).toBe('Use as dark theme');
    expect(use.disabled).toBe(false);
    use.click();

    expect(settings().lightTheme).toBe('paper');
    expect(settings().darkTheme).toBe('paper-copy');
    expect(use.textContent).toBe('Active dark theme');
    expect(use.disabled).toBe(true);
  } finally {
    closeThemes();
    vi.mocked(invoke).mockReset();
    initSettings(defaults, vi.fn());
  }
});
