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
  options: () => ({ math: 'off', frontMatter: false }),
};
const toggle = () => toggleView(source);
const pane = () => document.querySelector<HTMLElement>('#preview')!;
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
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
  await toggleView({ ...source, options: () => ({ math: 'latex', frontMatter: false }) });
  expect(render).toHaveBeenCalledTimes(3);
  await toggle();
  await toggleView({ ...source, format: () => formatFor('note.txt') });
  expect(pane().querySelector('pre')?.textContent).toContain('second<img');
});

test.each(['edit', 'new file'])('a hidden preview is released outside the editor update after %s', async (change) => {
  editor.setDoc('old document');
  await toggle();
  await toggle();
  await nextTask();
  expect(pane().textContent).toBe('old document');
  if (change === 'edit') editor.view.dispatch(editor.view.state.replaceSelection('modified '));
  else {
    editor.setDoc('');
    await refreshView();
  }
  expect(pane().textContent).toBe('old document');
  await nextTask();
  expect(pane().firstElementChild!.hasChildNodes()).toBe(false);
  expect(document.activeElement).toBe(editor.view.contentDOM);
});

test('deferred cleanup leaves a newly rendered and hidden page reusable', async () => {
  editor.setDoc('draft');
  await toggle();
  await toggle();
  editor.view.dispatch(editor.view.state.replaceSelection('new '));
  await toggle();
  const paragraph = pane().querySelector('p');
  await toggle();
  await nextTask();
  await toggle();
  expect(pane().textContent).toBe('new draft');
  expect(pane().querySelector('p')).toBe(paragraph);
  expect(render).toHaveBeenCalledTimes(2);
});

test('leaving during a pending reload releases the stale page and cancels its replacement', async () => {
  editor.setDoc('first');
  await toggle();
  editor.setDoc('second');
  let finish!: (html: string) => void;
  render.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  const pending = refreshView();
  await Promise.resolve();
  await toggle();
  finish('<p>late</p>');
  await pending;
  await nextTask();
  expect(pane().textContent).toBe('');
  expect(document.activeElement).toBe(editor.view.contentDOM);
});

test('reloading a focused link keeps Escape working in the preview', async () => {
  editor.setDoc('<a href="#end">End</a>');
  await toggle();
  pane().querySelector('a')!.focus();
  editor.setDoc('new version');
  await refreshView();
  expect(document.activeElement).toBe(pane());
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(viewing()).toBe(false);
  expect(document.activeElement).toBe(editor.view.contentDOM);
});

test('a reload leaves focus with a control selected while rendering', async () => {
  editor.setDoc('<a href="#end">End</a>');
  await toggle();
  pane().querySelector('a')!.focus();
  editor.setDoc('new version');
  const pending = refreshView();
  const button = document.body.appendChild(document.createElement('button'));
  button.focus();
  try {
    await pending;
    expect(document.activeElement).toBe(button);
  } finally {
    button.remove();
  }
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

test.each(['resize', 'typing', 'scroll', 'toggle'])('returning to the editor uses the measured height unless interrupted (%s)', async (action) => {
  editor.setDoc('first line\nmore text');
  await toggle();
  const { view } = editor;
  const el = pane();
  const height = vi.spyOn(el, 'scrollHeight', 'get').mockReturnValue(2000);
  const measured = vi.spyOn(view, 'contentHeight', 'get').mockReturnValue(1200);
  el.scrollTop = 1000;
  let measureTarget!: () => void;
  const measure = vi.spyOn(view, 'requestMeasure').mockImplementation((request) => {
    if (request?.write) measureTarget = () => request.write!(request.read(view), view);
  });
  const scroll = vi.spyOn(view.scrollDOM, 'scrollTo');
  try {
    await toggle();
    const finish = measureTarget;
    if (action === 'typing') view.dispatch(view.state.replaceSelection('x'));
    if (action === 'scroll') view.scrollDOM.scrollTop = 100;
    if (action === 'toggle') await toggle();
    scroll.mockClear();
    finish();
    if (action === 'resize') expect(scroll).toHaveBeenCalledWith({ top: 600, behavior: 'instant' });
    else expect(scroll).not.toHaveBeenCalled();
  } finally {
    el.scrollTop = 0;
    view.scrollDOM.scrollTop = 0;
    height.mockRestore();
    measured.mockRestore();
    measure.mockRestore();
    scroll.mockRestore();
  }
});

test('reflow keeps the visible text through clamping, then follows explicit scrolling and the end', async () => {
  // jsdom has no layout. Move the same text independently of the page's total height.
  let resize = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect = disconnect;
  });
  editor.setDoc('one long paragraph');
  await toggle();
  const el = pane();
  let height = 4000;
  let textY = 2506;
  const caret = document.createRange();
  caret.setStart(el.querySelector('p')!.firstChild!, 4);
  caret.getBoundingClientRect = () => new DOMRect(0, textY - el.scrollTop, 1, 16);
  document.caretRangeFromPoint = vi.fn(() => caret);
  Object.defineProperties(el, {
    scrollHeight: { configurable: true, get: () => height },
    clientHeight: { configurable: true, value: 500 },
  });
  const scroll = vi.spyOn(el, 'scrollTo').mockImplementation((options: ScrollToOptions | number) => {
    if (typeof options === 'object') el.scrollTop = options.top ?? 0;
  });
  const move = (top: number) => {
    el.scrollTop = top;
    el.dispatchEvent(new Event('scroll'));
  };
  try {
    resize();
    expect(el.scrollTop).toBe(0);
    move(2500);
    height = 2200;
    textY = 1156;
    move(1700); // The browser clamps the old scroll position before reporting the resize.
    resize();
    expect(el.scrollTop).toBe(1150);

    textY = 1308;
    move(1300);
    textY = 1948;
    height = 3500;
    resize();
    expect(el.scrollTop).toBe(1940);
    move(3000);
    height = 4800;
    resize();
    expect(el.scrollTop).toBe(4300);
    move(0);
    height = 5000;
    resize();
    expect(el.scrollTop).toBe(0);
    expect(document.activeElement).toBe(el);
    expect(render).toHaveBeenCalledOnce();
    await toggle();
    expect(disconnect).toHaveBeenCalled();
  } finally {
    scroll.mockRestore();
    el.scrollTop = 0;
    Reflect.deleteProperty(el, 'scrollHeight');
    Reflect.deleteProperty(el, 'clientHeight');
    Reflect.deleteProperty(document, 'caretRangeFromPoint');
    vi.stubGlobal('ResizeObserver', undefined);
  }
});

test.for([false, true])('late highlighting keeps the same code line through reflow (split text = %s)', async (split, { onTestFinished }) => {
  let resize = () => {};
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  const text = 'one🌊\nsecond';
  editor.setDoc(text);
  render.mockReturnValueOnce('<pre><code>' + text + '</code></pre>');
  await toggle();
  const el = pane();
  const code = el.querySelector('code')!;
  const caret = document.createRange();
  const first = code.firstChild as Text;
  // WebKit can split a long block into adjacent text nodes before highlighting.
  if (split) caret.setStart(first.splitText(3).splitText(3), 1);
  else caret.setStart(first, 7);
  let blockTop = 480;
  caret.getBoundingClientRect = () => {
    const secondLine = caret.startContainer === code.firstChild ? caret.startOffset >= 6 : caret.startContainer.textContent === 'second';
    return new DOMRect(0, blockTop + (secondLine ? 20 : 0) - el.scrollTop, 1, 20);
  };
  document.caretRangeFromPoint = vi.fn(() => caret);
  Object.defineProperties(el, {
    scrollHeight: { configurable: true, value: 2000 },
    clientHeight: { configurable: true, value: 400 },
  });
  const scroll = vi.spyOn(el, 'scrollTo').mockImplementation((options: ScrollToOptions | number) => {
    if (typeof options === 'object') el.scrollTop = options.top ?? 0;
  });
  onTestFinished(() => {
    scroll.mockRestore();
    el.scrollTop = 0;
    Reflect.deleteProperty(el, 'scrollHeight');
    Reflect.deleteProperty(el, 'clientHeight');
    Reflect.deleteProperty(document, 'caretRangeFromPoint');
    vi.stubGlobal('ResizeObserver', undefined);
  });
  el.scrollTop = 500;
  el.dispatchEvent(new Event('scroll'));
  code.innerHTML = '<span>one🌊\n<span>second</span></span>';
  code.classList.add('hljs');
  expect(caret.startContainer).toBe(code);
  blockTop += 60;
  resize();
  expect(el.scrollTop).toBe(560);
  expect(caret.startContainer.textContent).toBe('second');
  expect(caret.startOffset).toBe(1);
  resize();
  expect(el.scrollTop).toBe(560);
});
