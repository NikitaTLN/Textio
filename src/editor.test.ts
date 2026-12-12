// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createEditor, type Editor } from './editor';
import { find } from './find';
import { defaults } from './settings';

let editor: Editor;

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {} }));
  editor = createEditor(document.body, defaults);
});

afterEach(() => {
  editor.view.destroy();
  vi.unstubAllGlobals();
});

test('only nearby cursor moves use smooth scrolling in a long document', () => {
  const { view } = editor;
  editor.setDoc('A line of text\n'.repeat(9999) + 'End', 2);
  expect(view.scrollDOM.style.scrollBehavior).toBe('auto');
  view.dispatch({ selection: { anchor: 3 }, scrollIntoView: true });
  expect(view.scrollDOM.style.scrollBehavior).toBe('var(--scroll-behavior)');
  view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
  expect(view.scrollDOM.style.scrollBehavior).toBe('auto');
});

test('Find and Replace share a single panel and closing it returns focus to the editor', () => {
  find(editor);
  expect(document.querySelector('.cm-search input[name=search]')).not.toBeNull();
  find(editor, true);
  expect(document.activeElement?.getAttribute('name')).toBe('replace');
  expect(document.querySelectorAll('.cm-search')).toHaveLength(1);
  const close = document.querySelector<HTMLButtonElement>('.cm-search [name=close]')!;
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  close.dispatchEvent(down);
  expect(down.defaultPrevented).toBe(true);
  close.click();
  expect(document.activeElement).toBe(editor.view.contentDOM);
  expect(document.querySelector('.cm-search')).toBeNull();
});
