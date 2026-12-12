import { EditorState, type TransactionSpec } from '@codemirror/state';
import { expect, test, vi } from 'vitest';
import { paragraphAt, typewriter } from './writing';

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
  expect(line.mock.calls.length).toBeLessThan(100);
});

test('scrolling away from the cursor still respects offscreen paragraph breaks', () => {
  const right = { from: doc.indexOf('Third'), to: doc.length };
  expect(paragraphAt(state, 0, right)[1]).toBeLessThan(right.from);
  expect(paragraphAt(state, doc.length, { from: 0, to: 5 })[0]).toBeGreaterThan(5);
  expect(paragraphAt(state, 0, { from: 14, to: 16 })[1]).toBe(doc.indexOf('\n\n'));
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
