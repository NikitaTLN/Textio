// @vitest-environment jsdom
import { afterAll, afterEach, expect, test, vi } from 'vitest';
import { createEditor } from './editor';
import { formatFor, type Render } from './formats/registry';
import { refreshView, toggleView, viewing, type Source } from './preview';
import { defaults } from './settings';

// jsdom has no layout for CodeMirror's frame measurements.
vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {} }));
const editor = createEditor(document.body.appendChild(document.createElement('main')), defaults);
const render = vi.fn<Render>((text) => `<p>${text}</p>`);
const format = { ...formatFor(null), renderer: async () => ({ render }) };
const source: Source = {
  editor,
  format: () => format,
  options: () => ({ math: false, frontMatter: false }),
};
const toggle = () => toggleView(source);
const pane = () => document.querySelector<HTMLElement>('#preview')!;
HTMLElement.prototype.scrollTo = vi.fn();

afterEach(async () => {
  if (viewing()) await toggle();
  render.mockClear();
});
afterAll(() => {
  editor.view.destroy();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test('only an unchanged document, format and render options reuse the sanitized page', async () => {
  editor.setDoc('first<img src="x" onerror="bad()">');
  await toggle();
  const first = pane().querySelector('p');
  expect(pane().querySelector('img')?.hasAttribute('onerror')).toBe(false);
  await toggle();
  editor.view.dispatch({ selection: { anchor: 2 } });
  await toggle();
  expect(pane().querySelector('p')).toBe(first);
  expect(render).toHaveBeenCalledTimes(1);
  await toggle();
  editor.view.dispatch({ changes: { from: 0, to: 5, insert: 'second' } });
  await toggle();
  expect(pane().textContent).toBe('second');
  await toggle();
  await toggleView({ ...source, options: () => ({ math: true, frontMatter: false }) });
  expect(render).toHaveBeenCalledTimes(3);
  await toggle();
  await toggleView({ ...source, format: () => formatFor('note.txt') });
  expect(pane().querySelector('pre')?.textContent).toContain('second<img');
});

test('fragment links scroll to document anchors and tolerate malformed escapes', async () => {
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  editor.setDoc([
    '<h2 id="editor">Editor</h2>',
    '<a name="broken%zz">Literal anchor</a>',
    '<a href="#%65ditor">Editor link</a>',
    '<a href="#broken%zz">Literal link</a>',
    '<a href="#missing%zz">Missing anchor</a>',
    '<a href="#">Empty fragment</a>',
  ].join(''));
  await toggle();

  const heading = pane().querySelector<HTMLElement>('[id="editor"]')!;
  const named = pane().querySelector<HTMLElement>('[name="broken%zz"]')!;
  heading.scrollIntoView = vi.fn();
  named.scrollIntoView = vi.fn();
  for (const link of pane().querySelectorAll('a[href]')) {
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
  }
  expect(heading.scrollIntoView).toHaveBeenCalledOnce();
  expect(named.scrollIntoView).toHaveBeenCalledOnce();
});

test('a second toggle cancels a late renderer and restores focus', async () => {
  editor.setDoc('cancel');
  let finish!: (html: string) => void;
  render.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  const pending = toggle();
  await Promise.resolve();
  await toggle();
  finish('<p>obsolete</p>');
  await pending;
  expect(viewing()).toBe(false);
  expect(document.body.classList.contains('viewing')).toBe(false);
  expect(document.activeElement).toBe(editor.view.contentDOM);
  expect(pane().textContent).not.toContain('obsolete');
});

test('typing during a pending switch keeps the editor open', async () => {
  editor.setDoc('old');
  const pending = toggle();
  editor.view.dispatch(editor.view.state.replaceSelection('new '));
  await pending;
  expect(viewing()).toBe(false);
  await toggle();
  expect(pane().textContent).toBe('new old');
});

test('an older draw cannot overwrite or scroll a newer document', async () => {
  editor.setDoc('first');
  let finish!: (html: string) => void;
  render.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  const pending = toggle();
  await Promise.resolve();
  editor.setDoc('second');
  await refreshView();
  const scroll = vi.spyOn(pane(), 'scrollTo').mockClear();
  finish('<p>obsolete</p>');
  await pending;
  expect(pane().textContent).toBe('second');
  expect(scroll).not.toHaveBeenCalled();
});

test('a late preview leaves focus in a dialog opened during rendering', async () => {
  editor.setDoc('pending');
  const pending = toggle();
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  const button = dialog.appendChild(document.createElement('button'));
  document.body.append(dialog);
  button.focus();
  try {
    await pending;
    expect(document.body.classList.contains('viewing')).toBe(true);
    expect(document.activeElement).toBe(button);
  } finally {
    dialog.remove();
  }
});
