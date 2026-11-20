import { expect, test, vi } from 'vitest';
import type { Action } from './actions';

vi.mock('./palette.css', () => ({}));
const { search } = await import('./palette');

const actions: Action[] = ['New', 'Open…', 'Save', 'Save As…', 'New Window', 'Format: Markdown', 'Zoom In'].map(
  (title) => ({ title, run: () => {} }),
);
const titles = (query: string) => search(actions, query).map((a) => a.title);

test('an empty query lists every action in order', () => {
  expect(titles('')).toEqual(actions.map((a) => a.title));
});

test('every word must appear, in any order and any case', () => {
  expect(titles('SAVE')).toEqual(['Save', 'Save As…']);
  expect(titles('as save')).toEqual(['Save As…']);
  expect(titles('mark for')).toEqual(['Format: Markdown']);
  expect(titles('nothing')).toEqual([]);
});

test('titles that start with the query come first', () => {
  expect(titles('n')).toEqual(['New', 'New Window', 'Open…', 'Format: Markdown', 'Zoom In']);
});
