// @vitest-environment jsdom
import { expect, test, vi } from 'vitest';
import { tokens } from './theme';

vi.mock('./theme-editor.css', () => ({}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({}));
const { freeId, sample } = await import('./theme-editor');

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
