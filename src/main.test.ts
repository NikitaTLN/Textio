// @vitest-environment jsdom
import { language } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { afterAll, expect, test, vi } from 'vitest';
import { checkDisk, newFile, openFile } from './files';
import { formatFor } from './formats/registry';
import { setSetting } from './settings';
import ink from './themes/ink.json';
import meadow from './themes/meadow.json';
import paper from './themes/paper.json';
import sepia from './themes/sepia.json';

vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setInterval'] });
vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {} }));
Range.prototype.getClientRects = vi.fn(() => [] as unknown as DOMRectList);
HTMLElement.prototype.scrollTo = vi.fn();
HTMLElement.prototype.scrollIntoView = vi.fn();
document.body.innerHTML = '<main id="editor"></main>';
window.__TEXTIO__ = {
  settings: {},
  themes: { light: { ...paper, type: 'light' }, dark: { ...ink, type: 'dark' } },
  session: null, restore: false, open: null, notices: [], measure: false,
};
const load = vi.fn();
const loadMarkdown = vi.spyOn(formatFor(null), 'mode');
let modified = 0;
mockWindows('main');
mockIPC((cmd) => {
  if (cmd === 'plugin:dialog|message') return "Don't Save";
  if (cmd === 'file_modified') return modified;
  if (cmd === 'read_file') return modified ? 'Revision ' + modified : '# Opened';
  if (cmd === 'load_theme') return load();
  if (cmd === 'list_themes') return [{ id: 'paper', builtin: true, theme: paper }];
});
await import('./main');

afterAll(() => {
  EditorView.findFromDOM(document.querySelector('.cm-editor')!)?.destroy();
  clearMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function press(key: string, ctrlKey = true): void {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true }));
}

test('Markdown highlighting waits for text and follows documents of the same format', async () => {
  const view = EditorView.findFromDOM(document.querySelector('.cm-editor')!)!;
  expect(loadMarkdown).not.toHaveBeenCalled();
  expect(view.state.facet(language)).toBeNull();

  await openFile('note.md');
  await vi.dynamicImportSettled();
  expect(loadMarkdown).toHaveBeenCalledTimes(1);
  expect(view.state.facet(language)?.name).toBe('markdown');

  setSetting('defaultFormat', 'text');
  await newFile();
  expect(view.state.facet(language)).toBeNull();
  setSetting('defaultFormat', 'markdown');
  expect(loadMarkdown).toHaveBeenCalledTimes(1);

  view.dispatch(view.state.replaceSelection('# Heading'));
  view.dispatch(view.state.replaceSelection(' and more'));
  expect(view.state.doc.toString()).toBe('# Heading and more');
  await vi.dynamicImportSettled();
  expect(loadMarkdown).toHaveBeenCalledTimes(2);
  expect(view.state.facet(language)?.name).toBe('markdown');

  view.dispatch({ changes: { from: 0, to: view.state.doc.length } });
  view.dispatch(view.state.replaceSelection('# Again'));
  expect(loadMarkdown).toHaveBeenCalledTimes(2);
  setSetting('defaultFormat', 'text');
  expect(view.state.facet(language)).toBeNull();
  view.dispatch({ changes: { from: 0, to: view.state.doc.length } });
});

test('older theme choices cannot repaint the window or report stale errors', async () => {
  let finish!: (value: unknown) => void;
  let fail!: (reason: string) => void;
  load.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
    .mockResolvedValueOnce(meadow);
  for (const id of ['sepia', 'mist', 'meadow']) setSetting('lightTheme', id);
  const background = () => document.documentElement.style.getPropertyValue('--background');
  await vi.waitFor(() => expect(background()).toBe(meadow.colors.background));
  finish(sepia);
  fail('out of date');
  await vi.dynamicImportSettled();
  expect(background()).toBe(meadow.colors.background);
  expect(document.querySelector('.notice')).toBeNull();
});

test('Replace cancels pending settings and Find dismisses open settings', async () => {
  press(',');
  press('h');
  await vi.dynamicImportSettled();
  expect(document.querySelector('[role=dialog]')).toBeNull();
  expect(document.activeElement?.getAttribute('name')).toBe('replace');
  press(',');
  await vi.dynamicImportSettled();
  expect(document.activeElement?.closest('.settings')).not.toBeNull();
  press('f');
  await vi.dynamicImportSettled();
  expect(document.querySelector('[role=dialog]')).toBeNull();
  const search = document.activeElement!;
  expect(search.getAttribute('name')).toBe('search');
  vi.spyOn(search, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
  press(',');
  await vi.dynamicImportSettled();
  press('Escape', false);
  expect(document.activeElement).toBe(search);
  press('Escape', false);
});

test('cancelling the first preview import returns focus immediately and respects a later dialog', async () => {
  const button = document.querySelector<HTMLButtonElement>('body > #mode')!;
  button.focus();
  button.click();
  button.click();
  expect(document.activeElement).toBe(document.querySelector('.cm-content'));
  press(',');
  await vi.dynamicImportSettled();
  expect(document.body.classList.contains('viewing')).toBe(false);
  expect(document.activeElement?.closest('.settings')).not.toBeNull();
  press('Escape', false);
});

test('the palette returns to settings on Escape and dismisses them for a view switch', async () => {
  press(',');
  await vi.dynamicImportSettled();
  const tab = document.querySelector<HTMLElement>('.settings nav button')!;
  // jsdom has no layout. The selected tab is visible.
  vi.spyOn(tab, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
  press('k');
  await vi.dynamicImportSettled();
  press('Escape', false);
  expect(document.activeElement).toBe(tab);
  press('k');
  await vi.dynamicImportSettled();
  const input = document.querySelector<HTMLInputElement>('.palette input')!;
  input.value = 'Switch Between';
  input.dispatchEvent(new Event('input'));
  press('Enter', false);
  await vi.dynamicImportSettled();
  expect(document.querySelector('[role=dialog]')).toBeNull();
  expect(document.activeElement?.id).toBe('preview');
  press('Escape', false);
});

test('wheeling on the mode button scrolls the active page and leaves zoom gestures alone', async () => {
  const button = document.querySelector<HTMLButtonElement>('body > #mode')!;
  for (const selector of ['body > #preview', '.cm-scroller']) {
    button.click();
    await vi.dynamicImportSettled();
    const pane = document.querySelector<HTMLElement>(selector)!;
    const scroll = vi.fn();
    pane.scrollBy = scroll;
    button.dispatchEvent(new WheelEvent('wheel', { deltaY: 200, ctrlKey: true }));
    button.dispatchEvent(new WheelEvent('wheel', { deltaY: 200, metaKey: true }));
    expect(scroll).not.toHaveBeenCalled();
    button.dispatchEvent(new WheelEvent('wheel', { deltaY: 200, deltaX: 10 }));
    expect(scroll).toHaveBeenCalledWith({ left: 10, top: 200, behavior: 'instant' });
  }
});

test('quick toggles cancel each other and pending search cannot steal focus', async () => {
  for (const key of [',', 'k', 'e']) {
    press(key);
    press(key);
    await vi.dynamicImportSettled();
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(document.body.classList.contains('viewing')).toBe(false);
  }
  press('h');
  press(',');
  await vi.dynamicImportSettled();
  expect(document.activeElement?.closest('.settings')).not.toBeNull();
  press('Escape', false);
});

test('Reload returns the keyboard to the document and leaves an active dialog alone', async () => {
  await openFile('note.txt');
  const reload = async (target: string, focusButton = true) => {
    modified++;
    await checkDisk();
    const button = document.querySelector<HTMLButtonElement>('.notice button')!;
    if (focusButton) button.focus();
    button.click();
    await vi.waitFor(() => expect(document.querySelector(target)?.textContent).toBe('Revision ' + modified));
  };
  await reload('.cm-content');
  expect(document.activeElement).toBe(document.querySelector('.cm-content'));
  press('e');
  await vi.dynamicImportSettled();
  await reload('#preview');
  expect(document.activeElement?.id).toBe('preview');
  press('Escape', false);
  expect(document.activeElement).toBe(document.querySelector('.cm-content'));

  press(',');
  await vi.dynamicImportSettled();
  const control = document.activeElement;
  expect(control?.closest('.settings')).not.toBeNull();
  await reload('.cm-content', false);
  expect(document.activeElement).toBe(control);
  press('Escape', false);
});

test.each([[8, 2], [2, 8], [5, 5]])('Escape from a number field restores selection %i → %i before typing', async (anchor, head) => {
  const view = EditorView.findFromDOM(document.querySelector('.cm-editor')!)!;
  setSetting('lineNumbers', true);
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'Window seat' }, selection: { anchor, head } });
  view.focus();
  press(',');
  await vi.dynamicImportSettled();
  const tabs = document.querySelectorAll<HTMLButtonElement>('.settings nav button');
  Array.from(tabs).find((tab) => tab.textContent === 'Writing')!.click();
  const gap = document.querySelector<HTMLInputElement>('#setting-lineNumberGap')!;
  const selection = document.getSelection()!;
  // CodeMirror still sees the editor range when the tab gains focus.
  document.dispatchEvent(new Event('selectionchange'));
  // Escape beats the number field's pending selectionchange.
  gap.focus();
  selection.removeAllRanges();
  gap.stepUp();
  gap.dispatchEvent(new Event('input', { bubbles: true }));
  // Model the browser placing the caret at the start on refocus.
  view.contentDOM.addEventListener('focus', () => selection.collapse(view.domAtPos(0).node, 0), { once: true });
  press('Escape', false);
  expect(view.hasFocus).toBe(true);
  expect([selection.anchorOffset, selection.focusOffset]).toEqual([anchor, head]);
  document.dispatchEvent(new Event('selectionchange'));
  expect(view.state.selection.main).toMatchObject({ anchor, head });
  view.dispatch(view.state.replaceSelection('x'));
  expect(view.state.doc.toString()).toBe(anchor === head ? 'Windoxw seat' : 'Wixeat');
});
