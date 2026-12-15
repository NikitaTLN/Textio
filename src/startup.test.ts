// @vitest-environment jsdom
import { EditorView } from '@codemirror/view';
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { afterAll, expect, test, vi } from 'vitest';
import ink from './themes/ink.json';
import paper from './themes/paper.json';

afterAll(() => {
  EditorView.findFromDOM(document.querySelector('.cm-editor')!)?.destroy();
  clearMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test('--view finishes evaluating the entry before preview needs it, scrolls, then handles queued files', async () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setInterval'] });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {} }));
  Range.prototype.getClientRects = vi.fn(() => [] as unknown as DOMRectList);
  HTMLElement.prototype.scrollTo = vi.fn();
  const scrolled = vi.fn();
  HTMLElement.prototype.scrollIntoView = function (how) { scrolled(this.textContent, how); };
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  document.body.innerHTML = '<main id="editor"></main>';
  window.__TEXTIO__ = {
    settings: { modeButton: false },
    themes: { light: { ...paper, type: 'light' }, dark: { ...ink, type: 'dark' } },
    session: null, restore: false, open: { path: 'note.md', view: true, id: 'Part two' }, notices: ['Startup notice'], measure: true,
  };
  const events: string[] = [];
  const ready = vi.fn();
  mockWindows('main');
  mockIPC((cmd, args) => {
    if (cmd === 'startup_done') ready(document.activeElement?.id);
    if (cmd === 'read_file') return '# Opened\n\n## Part two';
    if (cmd === 'plugin:event|listen' && args && 'event' in args) events.push(String(args.event));
    if (cmd === 'take_open_request') events.push(`pending on ${document.activeElement?.id}`);
  });

  // In production the lazy preview imports shared code from the entry chunk.
  vi.doMock(import('./preview'), async (load) => {
    await entry;
    return load();
  });
  const entry = import('./main');
  await entry;
  await vi.waitFor(() => expect(events.at(-1)).toBe('pending on preview'));
  expect(events.slice(-4)).toEqual(['settings-saved', 'theme-saved', 'open-request', 'pending on preview']);
  await vi.waitFor(() => expect(ready).toHaveBeenCalledWith('preview'));
  expect(document.querySelector('#preview h1')?.textContent).toBe('Opened');
  expect(scrolled.mock.calls).toEqual([['Part two', { behavior: 'instant' }]]);
  expect(document.querySelector('.notice')?.textContent).toBe('Startup notice');
  expect(document.querySelector<HTMLButtonElement>('#mode')?.hidden).toBe(true);
});
