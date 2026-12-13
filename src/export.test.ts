// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { expect, test, vi } from 'vitest';
import type { Editor } from './editor';
import { formatFor } from './formats/registry';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn() }));
vi.mock('./preview.css?inline', () => ({ default: '#preview h1 { color: var(--preview-heading); }' }));
vi.mock('./highlight', () => ({ highlightCode: vi.fn() }));
vi.mock('./notice', () => ({ notice: vi.fn() }));
const { buildHtml, exportHtml } = await import('./export');

const html = buildHtml({
  title: 'Notes <& more>',
  body: '<h1>Hello</h1>',
  variables: '--background: #faf8f3; --preview-heading: #1f1e1b;',
  scheme: 'light',
});

test('the export is one complete HTML file with the document in it', () => {
  expect(html.startsWith('<!doctype html>')).toBe(true);
  expect(html).toContain('<article id="preview"><div>\n<h1>Hello</h1>\n</div></article>');
  expect(html).toContain('<title>Notes &lt;&amp; more&gt;</title>');
});

test('the theme and the view stylesheet are inlined, with nothing loaded from elsewhere', () => {
  expect(html).toContain(':root { color-scheme: light; --background: #faf8f3; --preview-heading: #1f1e1b; }');
  expect(html).toContain('#preview h1 { color: var(--preview-heading); }');
  expect(html).not.toMatch(/<link|<script|@import|src=/);
});

test('the view is shown in full, not in a scrolling pane', () => {
  expect(html).toContain('<body class="viewing">');
  expect(html).toContain('body > #preview { height: auto; overflow: visible; }');
});

test('export preserves sanitized image URLs when saved beside the source document', async () => {
  const state = EditorState.create({
    doc: '![Local](./images/caf%C3%A9.png?v=2#logo)\n\n![Remote](https://example.com/image.png)',
  });
  const editor = { view: { state } } as Editor;
  vi.mocked(save).mockResolvedValue('/notes/book.html');
  await exportHtml({ editor, format: () => formatFor('/notes/book.md'), options: () => ({ math: false, frontMatter: false }) }, '/notes/book.md');
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: '/notes/book.html' }));
  expect(invoke).toHaveBeenCalledWith('write_file', {
    path: '/notes/book.html',
    text: expect.stringContaining('<img src="./images/caf%C3%A9.png?v=2#logo" alt="Local">'),
  });
  const written = vi.mocked(invoke).mock.lastCall?.[1] as { text: string };
  expect(written.text).toContain('<img src="https://example.com/image.png" alt="Remote">');
  expect(written.text).not.toMatch(/asset:|asset\.localhost/);
});
