// @vitest-environment jsdom
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { expect, test, vi } from 'vitest';
import { focusMode, paragraphAt, typewriter } from './writing';

const doc = 'First line\nsecond line\n\n\nThird paragraph\n   \nLast one';
const state = EditorState.create({ doc });
const text = (pos: number) => state.sliceDoc(...paragraphAt(state, pos));

test('a paragraph is the run of non-blank lines around the cursor', () => {
  expect(text(0)).toBe('First line\nsecond line');
  expect(text(15)).toBe('First line\nsecond line');
  expect(text(doc.indexOf('Third') + 3)).toBe('Third paragraph');
  expect(text(doc.length)).toBe('Last one');
});

test('on a blank line, only that line is the paragraph', () => {
  expect(text(doc.indexOf('\n\n') + 1)).toBe('');
  expect(text(doc.indexOf('   ') + 1)).toBe('   ');
});

test('focus mode stops at the viewport even in a 10,000-line paragraph', () => {
  const large = EditorState.create({ doc: 'x\n'.repeat(9999) + 'x' });
  const viewport = { from: large.doc.line(4975).from, to: large.doc.line(5025).to };
  const line = vi.spyOn(large.doc, 'line');
  expect(paragraphAt(large, 9998, viewport)).toEqual([viewport.from, viewport.to]);
  expect(line).toHaveBeenCalledTimes(50);
  const edited = large.update({ changes: { from: 9998, insert: 'letter' } }).state;
  const afterEdit = vi.spyOn(edited.doc, 'line');
  paragraphAt(edited, 9999, viewport);
  expect(afterEdit.mock.calls.length).toBeLessThanOrEqual(50);
});

test('scrolling away from the cursor still respects offscreen paragraph breaks', () => {
  const right = { from: doc.indexOf('Third'), to: doc.length };
  expect(paragraphAt(state, 0, right)[1]).toBeLessThan(right.from);
  expect(paragraphAt(state, doc.length, { from: 0, to: 5 })[0]).toBeGreaterThan(5);
  expect(paragraphAt(state, 0, { from: 14, to: 16 })[1]).toBe(doc.indexOf('\n\n'));
});

test('scrolling extends a known paragraph only by newly exposed lines in either direction', () => {
  const large = EditorState.create({ doc: 'word\n'.repeat(9999) + 'word' });
  const middle = (n: number) => (n - 1) * 5 + 2;
  const viewport = (first: number, last: number) => ({ from: middle(first), to: middle(last) });
  const line = vi.spyOn(large.doc, 'line');
  const lineAt = vi.spyOn(large.doc, 'lineAt');
  expect(paragraphAt(large, 2, viewport(8901, 9000))).toEqual([0, middle(9000) + 2]);
  const selected = large.update({ selection: { anchor: 2, head: middle(61) } }).state;
  line.mockClear();
  lineAt.mockClear();
  expect(paragraphAt(selected, selected.selection.main.head, viewport(8903, 9002))).toEqual([middle(61) - 2, middle(9002) + 2]);
  expect(line).toHaveBeenCalledTimes(2);
  line.mockClear();
  expect(paragraphAt(large, 2, viewport(8901, 9000))).toEqual([0, middle(9000) + 2]);
  expect(line).not.toHaveBeenCalled();
  expect(lineAt.mock.calls.length).toBeLessThanOrEqual(2);

  const end = large.doc.length;
  paragraphAt(large, end, viewport(101, 200));
  line.mockClear();
  expect(paragraphAt(large, end, viewport(99, 198))).toEqual([middle(99) - 2, end]);
  expect(line).toHaveBeenCalledTimes(2);
});

test('a known blank boundary stops further scans until the selection or document changes', () => {
  const original = EditorState.create({ doc: 'one\ntwo\n   \nthree\nfour' });
  const line = vi.spyOn(original.doc, 'line');
  expect(paragraphAt(original, 1, { from: 13, to: 16 })).toEqual([0, 7]);
  line.mockClear();
  expect(paragraphAt(original, 6)).toEqual([0, 7]);
  expect(line).not.toHaveBeenCalled();
  expect(paragraphAt(original, 9)).toEqual([8, 11]);
  expect(paragraphAt(original, 15)).toEqual([12, original.doc.length]);
  const joined = original.update({ changes: { from: 9, insert: 'x' } }).state;
  expect(paragraphAt(joined, 15)).toEqual([0, joined.doc.length]);
});

test('focus follows the selection head across blank lines and removes dimming on a join', () => {
  const view = new EditorView({ doc: 'one\ntwo\n \nthree', extensions: focusMode });
  const dimmed = () => Array.from(view.dom.querySelectorAll('.cm-dim'), (line) => line.textContent);
  try {
    expect(dimmed()).toEqual([' ', 'three']);
    view.dispatch({ selection: { anchor: 1, head: 12 } });
    expect(dimmed()).toEqual(['one', 'two', ' ']);
    view.dispatch({ selection: { anchor: 12, head: 8 } });
    expect(dimmed()).toEqual(['one', 'two', 'three']);
    view.dispatch({ changes: { from: 8, insert: 'join' } });
    expect(dimmed()).toEqual([]);
  } finally {
    view.destroy();
  }
});

test('typewriter scrolling centers the cursor on typing and keyboard moves, not on clicks', () => {
  const typed = EditorState.create({ doc, extensions: typewriter });
  // The scroll request is the only effect these transactions can carry.
  const centers = (spec: TransactionSpec) => typed.update(spec).effects.length === 1;
  expect(centers({ changes: { from: 0, insert: 'x' } })).toBe(true);
  expect(centers({ selection: { anchor: 5 }, userEvent: 'select' })).toBe(true);
  expect(centers({ selection: { anchor: 5 }, userEvent: 'select.pointer' })).toBe(false);
  expect(centers({})).toBe(false);
});
