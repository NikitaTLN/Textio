// @vitest-environment jsdom
import { getCM, Vim, vim } from '@replit/codemirror-vim';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createEditor, type Editor } from './editor';
import { find } from './find';
import { defaults, setSetting } from './settings';
import { typewriter } from './writing';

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

test('a zoomed line step glides but a large jump within a short line snaps', async () => {
  Range.prototype.getClientRects = vi.fn(() => [] as unknown as DOMRectList);
  const { view } = editor;
  editor.setDoc('abc\n' + 'x'.repeat(225));
  view.focus();
  vi.spyOn(view.scrollDOM, 'clientHeight', 'get').mockReturnValue(320);
  vi.spyOn(view.scrollDOM, 'clientWidth', 'get').mockReturnValue(480);
  vi.spyOn(view, 'defaultLineHeight', 'get').mockReturnValue(68);
  vi.spyOn(view, 'coordsAtPos').mockImplementation((pos) => {
    const top = pos < 4 ? 0 : 68;
    const left = pos < 4 ? 0 : (pos - 4) * 24;
    return { top, bottom: top + 44, left, right: left };
  });
  const frame = () => new Promise(requestAnimationFrame);
  await frame();
  const caret = view.scrollDOM.querySelector<HTMLElement>('.cm-cursor')!;
  const animate = vi.fn(() => ({ cancel() {} }));
  Object.defineProperty(caret, 'animate', { value: animate });
  view.dispatch({ selection: { anchor: 4 }, scrollIntoView: true });
  await frame();
  expect(animate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ duration: 48 }));
  view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
  await frame();
  expect(view.scrollDOM.style.scrollBehavior).toBe('auto');
  expect(animate).toHaveBeenCalledTimes(1);
  // A local step also has to catch up if typing outran the scroll.
  view.dispatch({ selection: { anchor: view.state.doc.length - 1 }, scrollIntoView: true });
  await frame();
  expect(view.scrollDOM.style.scrollBehavior).toBe('auto');
  expect(animate).toHaveBeenCalledTimes(1);
});

test('a layout change follows a visible typewriter caret but leaves an offscreen one alone', () => {
  const { view } = editor;
  editor.setWriting(typewriter);
  editor.setDoc('Notebook entry\n'.repeat(100));
  vi.spyOn(view.scrollDOM, 'clientHeight', 'get').mockReturnValue(320);
  vi.spyOn(view.scrollDOM, 'clientWidth', 'get').mockReturnValue(480);
  const caret = view.scrollDOM.appendChild(document.createElement('div'));
  caret.className = 'cm-cursor-primary';
  caret.style.cssText = 'left:24px; top:140px; height:20px';
  const dispatch = vi.spyOn(view, 'dispatch');
  view.scrollDOM.scrollTop = 350;
  expect(view.viewport.from).toBe(0);
  setSetting('paddingX', 64);
  expect(dispatch).not.toHaveBeenCalled();
  view.scrollDOM.scrollTop = 0;
  setSetting('paddingX', defaults.paddingX);
  expect(dispatch).toHaveBeenCalledWith({ selection: view.state.selection, scrollIntoView: true });
});

test.each([false, true])('opening search for the first time preserves Vim insert mode (replace = %s)', (replace) => {
  editor.setDoc('abc foo');
  editor.setKeys(vim());
  const { view } = editor;
  const cm = getCM(view)!;
  Vim.handleKey(cm, 'i', 'user');
  expect(cm.state.vim?.insertMode).toBe(true);
  find(editor, replace);
  document.querySelector<HTMLButtonElement>('.cm-search [name=close]')!.click();
  expect(getCM(view)?.state.vim?.insertMode).toBe(true);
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
