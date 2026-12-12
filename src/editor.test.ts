// @vitest-environment jsdom
import { EditorView } from '@codemirror/view';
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

function resizeFixture(pos: number) {
  let reflow!: () => void;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { reflow = callback; }
    observe() {}
    disconnect() {}
  });
  const { view } = editor;
  const scroll = view.scrollDOM;
  editor.setDoc('Notebook entry\n'.repeat(4000), pos);
  const height = vi.spyOn(scroll, 'clientHeight', 'get').mockReturnValue(320);
  vi.spyOn(scroll, 'clientWidth', 'get').mockReturnValue(480);
  const caret = scroll.appendChild(document.createElement('div'));
  caret.className = 'cm-cursor-primary';
  caret.style.cssText = 'left:24px; top:1290px; height:20px';
  scroll.scrollTop = 1000;
  scroll.dispatchEvent(new Event('scroll'));
  const resize = (size: number) => {
    height.mockReturnValue(size);
    window.dispatchEvent(new Event('resize'));
  };
  return { view, scroll, resize, reflow, dispatch: vi.spyOn(view, 'dispatch') };
}

test('resizing keeps the visible caret through browser scroll clamping and shrinking', () => {
  const { view, scroll, resize, dispatch } = resizeFixture(35000);
  scroll.style.scrollBehavior = 'var(--scroll-behavior)';
  scroll.scrollTop = 750;
  resize(640);
  expect(scroll.style.scrollBehavior).toBe('auto');
  scroll.dispatchEvent(new Event('scroll'));
  resize(160);
  const target = EditorView.scrollIntoView(view.state.selection.main);
  expect(dispatch.mock.calls).toEqual([[{ effects: target }], [{ effects: target }]]);
});

test('resizing preserves a reading position away from the caret and ignores a hidden editor', () => {
  const { view, scroll, resize, dispatch } = resizeFixture(0);
  scroll.scrollTop = 12500;
  scroll.dispatchEvent(new Event('scroll'));
  const anchor = view.scrollSnapshot();
  resize(640);
  expect(dispatch).toHaveBeenCalledWith({ effects: anchor });
  expect(view.hasFocus).toBe(false);
  resize(0);
  expect(dispatch).toHaveBeenCalledTimes(1);
});

test('a changing top inset keeps the reading line instead of following a distant cursor', () => {
  const { view, scroll, resize, reflow, dispatch } = resizeFixture(0);
  scroll.scrollTop = 12500;
  scroll.dispatchEvent(new Event('scroll'));
  vi.spyOn(view, 'lineWrapping', 'get').mockReturnValue(true);
  const padding = vi.spyOn(view, 'documentPadding', 'get').mockReturnValue({ top: 144, bottom: 160 });
  const { range } = view.scrollSnapshot().value;
  expect(range.head).toBeGreaterThan(0);
  resize(640);
  padding.mockReturnValue({ top: 288, bottom: 320 });
  reflow();
  expect(dispatch).toHaveBeenLastCalledWith({ effects: EditorView.scrollIntoView(range, { y: 'start', yMargin: 0 }) });
  expect(view.state.selection.main.head).toBe(0);
});

test('a missed resize target gets one correction unless the user has since moved', () => {
  const { view, resize, reflow, dispatch } = resizeFixture(35000);
  expect(view.lineBlockAt(35000).top).toBeGreaterThan(1640);
  resize(640);
  reflow();
  reflow();
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect(dispatch.mock.calls[1]).toEqual(dispatch.mock.calls[0]);
  resize(320);
  view.dispatch({ selection: { anchor: 1 } });
  dispatch.mockClear();
  reflow();
  expect(dispatch).not.toHaveBeenCalled();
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

test('Find presents its filters before replacement and supports regex replacement', () => {
  editor.setDoc('item 12, item 34');
  find(editor);
  const bar = document.querySelector('.cm-search')!;
  const controls = [...bar.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button')];
  expect(controls.map((control) => control.name)).toEqual([
    'search', 'next', 'prev', 'select', 'case', 're', 'word', 'replace', 'replace', 'replaceAll', 'close',
  ]);
  expect(controls.every((control) => control.tabIndex === 0)).toBe(true);

  const search = bar.querySelector<HTMLInputElement>('input[name=search]')!;
  const replace = bar.querySelector<HTMLInputElement>('input[name=replace]')!;
  search.value = String.raw`item (\d+)`;
  replace.value = 'entry $1';
  bar.querySelector<HTMLInputElement>('input[name=re]')!.click();
  bar.querySelector<HTMLButtonElement>('button[name=replaceAll]')!.click();
  expect(editor.view.state.doc.toString()).toBe('entry 12, entry 34');
});
