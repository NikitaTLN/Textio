// @vitest-environment jsdom
import { EditorView } from '@codemirror/view';
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { groups } from './buttons';
import { openFile } from './files';
import { relativePath } from './format-text';
import main from './main.ts?raw';
import { defaults, resetSettings, setSetting } from './settings';
import ink from './themes/ink.json';
import paper from './themes/paper.json';

// Every button loads its code on first use, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 30_000 });
const until = (check: () => void) => vi.waitFor(check, { timeout: 10_000 });

vi.useFakeTimers({ toFake: ['setInterval'] });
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
const pickImage = vi.fn((): string | null => '/home/me/pictures/my cat.png');
mockWindows('main');
mockIPC((cmd) => {
  if (cmd === 'plugin:dialog|message') return "Don't Save";
  if (cmd === 'plugin:dialog|open') return pickImage();
  if (cmd === 'list_themes') return [];
  if (cmd === 'file_modified') return 1;
  if (cmd === 'read_file') return 'one two';
});
await import('./main');
await until(() => expect(document.querySelector('#toolbar')).not.toBeNull());
const view = EditorView.findFromDOM(document.querySelector('.cm-editor')!)!;

afterAll(() => {
  view.destroy();
  clearMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const all = groups.flatMap(({ buttons }) => buttons);
const ids = () => Array.from(document.querySelectorAll<HTMLElement>('#toolbar [data-id]'), (button) => button.dataset.id);
const button = (id: string) => document.querySelector<HTMLButtonElement>(`#toolbar [data-id=${id}]`)!;
const text = () => view.state.doc.toString();
const menu = () => document.querySelector<HTMLElement>('.toolbar-menu');

function press(key: string, props: KeyboardEventInit = {}): void {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...props }));
}

beforeEach(async () => {
  resetSettings(['zen', 'hiddenButtons', 'math', 'vimKeys']);
  await openFile('/home/me/notes/note.md');
  view.dispatch({ selection: { anchor: 0, head: 3 } });
  view.focus();
});

test('every button runs an action that exists, and the ones hidden at first exist too', () => {
  const titles = new Set([...main.matchAll(/title: '([^']+)'/g)].map(([, title]) => title));
  for (const { id, action, opens } of all) expect(action ? titles.has(action) : !!opens, id).toBe(true);
  expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
  for (const id of defaults.hiddenButtons) expect(all.map((item) => item.id)).toContain(id);
});

test('the toolbar is there at first, before the text, without the rarer buttons', () => {
  expect(document.body.classList.contains('tools')).toBe(true);
  expect(document.body.firstElementChild?.id).toBe('toolbar');
  expect(ids()).toEqual(all.map(({ id }) => id).filter((id) => !defaults.hiddenButtons.includes(id)));
});

test('zen mode leaves nothing of it, and comes back the same', async () => {
  const before = ids();
  press('.', { ctrlKey: true });
  await until(() => expect(document.querySelector('#toolbar')).toBeNull());
  expect(document.body.classList.contains('tools')).toBe(false);
  expect(document.querySelector<HTMLElement>('#mode')!.hidden).toBe(false);
  expect(document.querySelector('.notice')?.textContent).toContain('Ctrl+.');
  press('.', { ctrlKey: true });
  await until(() => expect(ids()).toEqual(before));
  expect(document.body.classList.contains('tools')).toBe(true);
});

test('the settings, the format, and the math choice decide which buttons show', async () => {
  setSetting('hiddenButtons', ['bold', 'explorer']);
  expect(ids()).toEqual(all.map(({ id }) => id).filter((id) => id !== 'bold' && id !== 'explorer'));
  setSetting('math', 'off');
  expect(ids()).not.toContain('math');
  await openFile('/home/me/notes/note.textile');
  expect(ids()).toContain('italic');
  expect(ids()).not.toContain('highlight');
  await openFile('/home/me/notes/note.txt');
  expect(ids()).toEqual(['new', 'open', 'save', 'find', 'zen', 'settings']);
});

test('a click formats the selection and leaves the keyboard in the text', async () => {
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  button('highlight').dispatchEvent(down);
  expect(down.defaultPrevented).toBe(true);
  button('highlight').click();
  await until(() => expect(text()).toBe('==one== two'));
  expect(view.hasFocus).toBe(true);
  press('h', { ctrlKey: true, shiftKey: true });
  await until(() => expect(text()).toBe('one two'));
});

test('the heading menu works with the keyboard and closes on Escape and on blur', async () => {
  button('heading').click();
  expect(document.activeElement?.textContent).toBe('Heading 1');
  press('ArrowDown');
  (document.activeElement as HTMLElement).click();
  await until(() => expect(text()).toBe('## one two'));
  expect(menu()).toBeNull();

  button('heading').click();
  press('Escape');
  expect(menu()).toBeNull();
  expect(view.hasFocus).toBe(true);

  button('heading').click();
  view.focus();
  expect(menu()).toBeNull();
  expect(button('heading').getAttribute('aria-expanded')).toBe('false');
});

test('the table menu adds a table of the chosen size', async () => {
  await openFile('/home/me/notes/note.md');
  view.dispatch({ selection: { anchor: view.state.doc.length } });
  button('table').click();
  expect(menu()?.querySelector('output')?.textContent).toBe('3 × 3');
  press('ArrowLeft');
  press('ArrowUp');
  expect(menu()?.querySelector('output')?.textContent).toBe('2 × 2');
  (document.activeElement as HTMLElement).click();
  await until(() => expect(text()).toBe(
    'one two\n\n| Column 1 | Column 2 |\n|----------|----------|\n|          |          |'));
});

test('an image is written as a path from the document', async () => {
  view.dispatch({ selection: { anchor: 7 } });
  pickImage.mockReturnValueOnce(null);
  button('image').click();
  await until(() => expect(pickImage).toHaveBeenCalledTimes(1));
  button('image').click();
  await until(() => expect(text()).toBe('one two![my cat](../pictures/my%20cat.png)'));
});

test.each([
  ['/a/b/x.png', '/a/b/note.md', 'x.png'],
  ['/a/b/img/x.png', '/a/b/note.md', 'img/x.png'],
  ['/tmp/x.png', '/home/note.md', '/tmp/x.png'],
  ['/a/x.png', null, '/a/x.png'],
  ['C:\\notes\\img\\x.png', 'C:\\notes\\a\\note.md', '../img/x.png'],
  ['D:\\x.png', 'C:\\notes\\note.md', 'D:/x.png'],
])('from %s to %s', (path, document, expected) => {
  expect(relativePath(path, document)).toBe(expected);
});

test('formatting waits for the editor: not in the view, not under a dialog', async () => {
  button('bold').focus();
  press('e', { ctrlKey: true });
  await until(() => expect(document.body.classList.contains('viewing')).toBe(true));
  // The button that had the Tab stop is hidden now.
  expect(button('explorer').tabIndex).toBe(0);
  press('b', { ctrlKey: true });
  expect(document.querySelector('.notice')?.textContent).toContain('Switch to the editor');
  press('e', { ctrlKey: true });
  button('settings').click();
  await until(() => expect(document.querySelector('.settings')).not.toBeNull());
  press('b', { ctrlKey: true });
  await vi.dynamicImportSettled();
  expect(text()).toBe('one two');
  press('Escape');
});

test('in a field, the formatting shortcuts leave the text alone', async () => {
  press('h', { ctrlKey: true });
  await until(() => expect(document.activeElement).toBeInstanceOf(HTMLInputElement));
  for (const key of ['b', 'i', 'H']) press(key, { ctrlKey: true, shiftKey: key === 'H' });
  await vi.dynamicImportSettled();
  expect(text()).toBe('one two');
  press('Escape');
});

test('an image doesn\'t land in a document that was opened while it was picked', async () => {
  pickImage.mockImplementationOnce(() => {
    void openFile('/home/me/other.md');
    return '/home/me/pictures/my cat.png';
  });
  const before = pickImage.mock.calls.length;
  button('image').click();
  await until(() => expect(pickImage.mock.calls.length).toBe(before + 1));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(text()).toBe('one two');
});

test('Vim keeps its own Ctrl+B and Ctrl+I', async () => {
  setSetting('vimKeys', true);
  press('i', { ctrlKey: true });
  press('b', { ctrlKey: true });
  await vi.dynamicImportSettled();
  expect(text()).toBe('one two');
});

test('the arrow keys move along the toolbar, which is one stop for Tab', () => {
  button('explorer').focus();
  press('ArrowRight');
  expect(document.activeElement).toBe(button('new'));
  expect(document.querySelectorAll('#toolbar [data-id][tabindex="0"]')).toHaveLength(1);
  press('End');
  expect(document.activeElement).toBe(button('settings'));
  press('ArrowRight');
  expect(document.activeElement).toBe(button('explorer'));
  press('Escape');
  expect(view.hasFocus).toBe(true);
});

test('the Interface tab turns buttons on and off, and rests in zen mode', async () => {
  press(',', { ctrlKey: true });
  await until(() => expect(document.querySelector('.settings')).not.toBeNull());
  Array.from(document.querySelectorAll<HTMLElement>('.settings nav button')).find((tab) => tab.textContent === 'Interface')!.click();
  const chip = (label: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('.settings .chip')).find((el) => el.textContent === label)!;
  expect(document.querySelectorAll('.settings .chip')).toHaveLength(all.length);
  expect(chip('Callout').getAttribute('aria-pressed')).toBe('false');
  chip('Callout').click();
  chip('Bold').click();
  expect(chip('Callout').getAttribute('aria-pressed')).toBe('true');
  expect(ids()).toContain('callout');
  expect(ids()).not.toContain('bold');
  document.querySelector<HTMLInputElement>('#setting-zen')!.click();
  expect(chip('Bold').disabled).toBe(true);
  expect(document.querySelector('#toolbar')).toBeNull();
  document.querySelector<HTMLButtonElement>('.settings .reset')!.click();
  expect(chip('Bold').disabled).toBe(false);
  await until(() => expect(ids()).toContain('bold'));
  press('Escape');
});
