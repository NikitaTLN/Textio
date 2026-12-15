// @vitest-environment jsdom
import { findNext, findPrevious, replaceNext, SearchQuery, setSearchQuery } from '@codemirror/search';
import { EditorView, type ViewUpdate } from '@codemirror/view';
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

test.each([false, true])('typing in a scrolled line reserves only the sticky gutter until Home (numbers = %s)', (lineNumbers) => {
  const { view } = editor;
  editor.setOptions({ ...defaults, wordWrap: false, lineNumbers });
  editor.setDoc('Short line\n' + 'w'.repeat(225), 90);
  vi.spyOn(view.contentDOM, 'offsetLeft', 'get').mockReturnValue(530);
  const gutter = view.scrollDOM.querySelector<HTMLElement>('.cm-gutters');
  if (gutter) vi.spyOn(gutter, 'offsetWidth', 'get').mockReturnValue(48);
  view.scrollDOM.scrollLeft = 1289;
  const margin = () => Math.max(...view.state.facet(EditorView.scrollMargins).map((get) => get(view)?.left ?? 0));
  view.dispatch(view.state.replaceSelection('x'));
  expect(margin()).toBe(lineNumbers ? 48 : 0);
  view.dispatch({ selection: { anchor: view.state.doc.line(2).from }, scrollIntoView: true });
  expect(margin()).toBe(530);
});

test('the caret clears the corner button whether or not WebKit reserved a scrollbar gutter', ({ onTestFinished }) => {
  const { view } = editor;
  editor.setOptions({ ...defaults, wordWrap: false });
  const width = vi.spyOn(view.scrollDOM, 'clientWidth', 'get');
  const right = () => Math.max(...view.state.facet(EditorView.scrollMargins).map((get) => get(view)?.right ?? 0));
  width.mockReturnValue(innerWidth);
  // The button stands in the toolbar when there is one.
  expect(right()).toBe(0);
  setSetting('zen', true);
  expect(right()).toBe(44);
  document.body.style.setProperty('--scrollbar', '17px');
  onTestFinished(() => {
    document.body.style.removeProperty('--scrollbar');
    setSetting('zen', false);
  });
  expect(right()).toBe(61);
  width.mockReturnValue(innerWidth - 17);
  expect(right()).toBe(44);
});

test('blank margins start CodeMirror selections and leave scrollbars and gutters alone', () => {
  editor.setOptions({ ...defaults, lineNumbers: true });
  editor.setDoc('First\nLast');
  const { view } = editor;
  const scroll = view.scrollDOM;
  vi.spyOn(scroll, 'clientWidth', 'get').mockReturnValue(965);
  vi.spyOn(scroll, 'clientHeight', 'get').mockReturnValue(525);
  vi.spyOn(view, 'posAndSideAtCoords').mockImplementation(({ x }) => x > 500 ? { pos: 10, assoc: -1 } : { pos: 6, assoc: 1 });
  const down = (x: number, y: number, target: Element = scroll) => target.dispatchEvent(
    new MouseEvent('mousedown', { clientX: x, clientY: y, detail: 1, bubbles: true, cancelable: true }),
  );
  expect(down(975, 75)).toBe(false);
  expect(down(110, 536)).toBe(false);
  expect(down(110, 75, scroll.querySelector('.cm-gutter')!)).toBe(true);
  expect(view.state.selection.main.head).toBe(0);
  expect(down(940, 75)).toBe(false);
  expect(view.hasFocus).toBe(true);
  expect(view.state.selection.main.head).toBe(10);
  document.dispatchEvent(new MouseEvent('mousemove', { clientX: 42, clientY: 75, buttons: 1 }));
  document.dispatchEvent(new MouseEvent('mouseup'));
  expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('Last');
});

test.each([0, 15])('scrollbar presses keep focus and selection without swallowing adjacent padding (gutter %i)', (gutter) => {
  const { view } = editor;
  editor.setDoc('First line of text');
  view.focus();
  view.dispatch({ selection: { anchor: 2, head: 11 } });
  const scroll = view.scrollDOM;
  Object.defineProperties(scroll, {
    clientWidth: { value: 800 }, clientHeight: { value: 600 },
    offsetWidth: { value: 800 + gutter }, offsetHeight: { value: 600 + gutter },
    scrollWidth: { value: 1200 }, scrollHeight: { value: 900 },
  });
  const forward = vi.spyOn(view.contentDOM, 'dispatchEvent').mockReturnValue(true);
  const press = (x: number, y: number) => scroll.dispatchEvent(
    new MouseEvent('mousedown', { clientX: x, clientY: y, bubbles: true, cancelable: true }),
  );
  expect(press(795 + gutter, 100)).toBe(false);
  expect(press(100, 595 + gutter)).toBe(false);
  if (!gutter) {
    expect(press(783, 23)).toBe(false);
    expect(press(100, 583)).toBe(false);
  }
  expect(forward).not.toHaveBeenCalled();
  expect(view.state.selection.main).toMatchObject({ anchor: 2, head: 11 });
  expect(view.hasFocus).toBe(true);
  const field = view.dom.appendChild(document.createElement('input'));
  field.focus();
  expect(press(795 + gutter, 100)).toBe(false);
  expect(document.activeElement).toBe(field);
  expect(forward).not.toHaveBeenCalled();
  press(gutter ? 799 : 782, 100);
  press(100, gutter ? 599 : 582);
  expect(forward).toHaveBeenCalledTimes(2);
});

test('padding at the window edges remains clickable without overflow', () => {
  const { scrollDOM, contentDOM } = editor.view;
  Object.defineProperties(scrollDOM, {
    clientWidth: { value: 800 }, clientHeight: { value: 600 },
    offsetWidth: { value: 800 }, offsetHeight: { value: 600 },
    scrollWidth: { value: 800 }, scrollHeight: { value: 600 },
  });
  const forward = vi.spyOn(contentDOM, 'dispatchEvent').mockReturnValue(true);
  for (const clientX of [2, 798]) {
    scrollDOM.dispatchEvent(new MouseEvent('mousedown', { clientX, clientY: 598, bubbles: true }));
  }
  expect(forward).toHaveBeenCalledTimes(2);
});

test('a zoomed line step glides but a large jump within a short line snaps', async ({ onTestFinished }) => {
  if (!Object.hasOwn(Range.prototype, 'getClientRects')) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    onTestFinished(() => { Reflect.deleteProperty(Range.prototype, 'getClientRects'); });
  }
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

test('line number gap redraws the same selection only when numbers are visible', () => {
  const { view } = editor;
  editor.setDoc('First line\nSecond line');
  view.dispatch({ selection: { anchor: 8, head: 2 } });
  const { selection } = view.state;
  const update = vi.fn();
  editor.onUpdate(update);
  setSetting('lineNumberGap', 0);
  expect(update).not.toHaveBeenCalled();
  editor.setOptions({ ...defaults, lineNumbers: true });
  setSetting('lineNumberGap', defaults.lineNumberGap);
  expect(update).toHaveBeenCalledTimes(1);
  expect(view.state.selection).toBe(selection);
});

test('changing glyph spacing redraws a selection without scrolling to its offscreen head', () => {
  const { view } = editor;
  editor.setWriting(typewriter);
  editor.setDoc('Notebook entry\n'.repeat(900));
  view.dispatch({ selection: { anchor: 4, head: view.state.doc.length } });
  const { selection } = view.state;
  const updates: ViewUpdate[] = [];
  editor.onUpdate((update) => updates.push(update));
  setSetting('editorLetterSpacing', 3);
  setSetting('editorLetterSpacing', defaults.editorLetterSpacing);
  expect(updates).toHaveLength(2);
  for (const update of updates) {
    expect(update.selectionSet).toBe(true);
    expect(update.state.selection).toBe(selection);
    expect(update.transactions[0]!.scrollIntoView).toBe(false);
    expect(update.transactions[0]!.effects).toHaveLength(0);
  }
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

test.each([false, true])('Find follows the whole match and restores the line inset only for hits at column zero (typewriter = %s)', (center) => {
  const { view } = editor;
  editor.setOptions({ ...defaults, wordWrap: false });
  if (center) editor.setWriting(typewriter);
  editor.setDoc('target\nearly target');
  find(editor);
  view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: 'target' })) });
  vi.spyOn(view.contentDOM, 'offsetLeft', 'get').mockReturnValue(530);
  const left = () => Math.max(...view.state.facet(EditorView.scrollMargins).map((get) => get(view)?.left ?? 0));
  const updates: ViewUpdate[] = [];
  editor.onUpdate((update) => updates.push(update));
  const y = center ? 'center' : 'nearest';
  expect(findNext(view)).toBe(true);
  expect(updates.at(-1)!.transactions[0]!.effects.at(-1)).toEqual(EditorView.scrollIntoView(view.state.selection.main, { y }));
  expect(left()).toBe(530);
  expect(findPrevious(view)).toBe(true);
  expect(updates.at(-1)!.transactions[0]!.effects.at(-1)).toEqual(EditorView.scrollIntoView(view.state.selection.main, { y }));
  expect(left()).toBe(0);
  view.dispatch({ selection: { anchor: 0, head: 6 }, userEvent: 'select', scrollIntoView: true });
  expect(left()).toBe(0);
  if (center) expect(updates.at(-1)!.transactions[0]!.effects.at(-1)).toEqual(EditorView.scrollIntoView(6, { y }));
});

test.each([false, true])('Replace reveals a match beyond the old EOF in the updated document (typewriter = %s)', (center) => {
  const { view } = editor;
  editor.setOptions({ ...defaults, wordWrap: false });
  if (center) editor.setWriting(typewriter);
  editor.setDoc('target\ntarget');
  find(editor);
  view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: 'target', replace: 'a longer\\nreplacement' })) });
  findNext(view);
  const dispatch = vi.spyOn(view, 'dispatch');
  expect(replaceNext(view)).toBe(true);
  const { main } = view.state.selection;
  expect(view.state.doc.line(3).from).toBe(main.from);
  expect(main.to).toBe(view.state.doc.length);
  expect(dispatch).toHaveBeenLastCalledWith({ effects: EditorView.scrollIntoView(main, { y: center ? 'center' : 'nearest' }) });
});

test('typewriter centers the new caret after a paste grows the document beyond the old EOF', () => {
  const { view } = editor;
  editor.setWriting(typewriter);
  editor.setDoc('text', 4);
  const dispatch = vi.spyOn(view, 'dispatch');
  view.dispatch(view.state.replaceSelection('line\n'.repeat(320)), { userEvent: 'input.paste', scrollIntoView: true });
  expect(dispatch).toHaveBeenLastCalledWith({ effects: EditorView.scrollIntoView(view.state.doc.length, { y: 'center' }) });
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
