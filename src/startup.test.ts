// @vitest-environment jsdom
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import ink from './themes/ink.json';
import paper from './themes/paper.json';

afterEach(async () => {
  const { EditorView } = await import('@codemirror/view');
  EditorView.findFromDOM(document.querySelector('.cm-editor')!)?.destroy();
  clearMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.doUnmock('./preview');
  vi.resetModules();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setInterval'] });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {} }));
  Range.prototype.getClientRects = vi.fn(() => [] as unknown as DOMRectList);
  HTMLElement.prototype.scrollTo = vi.fn();
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  document.body.className = '';
  document.body.innerHTML = '<main id="editor"></main>';
  window.__TEXTIO__ = {
    settings: { modeButton: false },
    themes: { light: { ...paper, type: 'light' }, dark: { ...ink, type: 'dark' } },
    session: null, restore: false, open: null, notices: [], measure: false,
  };
  mockWindows('main');
});

test('a folder opens its tree and keeps keyboard focus without reading a document', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  window.__TEXTIO__.session = { lastFile: '/old/note.md', folder: '/old' };
  window.__TEXTIO__.open = { path: '/My notes', folder: true };
  const reads: unknown[] = [];
  const pending = vi.fn();
  mockIPC((cmd, args) => {
    if (cmd === 'read_file') reads.push(args);
    if (cmd === 'explorer_list' && args && 'folder' in args && args.folder === '/My notes') {
      return [{ name: 'example.md', path: '/My notes/example.md', directory: false }];
    }
    if (cmd === 'take_open_request') pending();
  });
  await import('./main');
  await vi.waitFor(() => expect(pending).toHaveBeenCalled());
  expect(reads).toEqual([]);
  expect(document.querySelector('[role=treeitem]')?.getAttribute('title')).toBe('/My notes/example.md');
  expect(document.activeElement).toBe(document.querySelector('#explorer > input'));
});

test('--view finishes evaluating the entry before preview needs it, scrolls, then handles queued files', async () => {
  const scrolled = vi.fn();
  HTMLElement.prototype.scrollIntoView = function (how) { scrolled(this.textContent, how); };
  window.__TEXTIO__.open = { path: 'note.md', view: true, id: 'Part two' };
  window.__TEXTIO__.notices = ['Startup notice'];
  window.__TEXTIO__.measure = true;
  const events: string[] = [];
  const ready = vi.fn();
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
