// @vitest-environment jsdom
import { Text } from '@codemirror/state';
import { expect, test, vi } from 'vitest';
import { createEditor } from './editor';
import { formatFor } from './formats/registry';
import { defaults } from './settings';
import { setStatus, wordCount } from './status';

test('word totals follow inserts, joins and deletes without rescanning unchanged chunks', () => {
  const doc = Text.of(Array<string>(10000).fill('one\ttwo\u00a0three'));
  expect(wordCount(doc)).toBe(30000);
  let tail = doc;
  while (tail.children) tail = tail.children.at(-1)!;
  const untouched = vi.spyOn(tail, 'iter');
  const joined = doc.replace(doc.line(1).to, doc.line(2).from, Text.empty);
  expect(wordCount(joined)).toBe(29999);
  const edited = joined.replace(0, joined.line(3).from, Text.of(['', 'new words', '']));
  expect(wordCount(edited)).toBe(9997 * 3 + 2);
  expect(untouched).not.toHaveBeenCalled();
  expect(wordCount(Text.empty)).toBe(0);
});

test('hiding the status line cancels a pending count until it is shown again', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {} }));
  const editor = createEditor(document.body.appendChild(document.createElement('main')), defaults);
  const source = { editor, format: () => formatFor(null) };
  try {
    setStatus(source, true);
    editor.view.dispatch(editor.view.state.replaceSelection('one'));
    const scan = vi.spyOn(editor.view.state.doc, 'iter');
    setStatus(source, false);
    vi.advanceTimersByTime(500);
    expect(scan).not.toHaveBeenCalled();
    setStatus(source, true);
    expect(document.querySelector('#status')!.textContent).toBe('Markdown  ·  1 word  ·  1:4');
  } finally {
    editor.view.destroy();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
