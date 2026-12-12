import { expect, test, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({}));
vi.mock('./preview.css?inline', () => ({ default: '#preview h1 { color: var(--preview-heading); }' }));
vi.mock('./highlight', () => ({ highlightCode: vi.fn() }));
vi.mock('./sanitize', () => ({ sanitize: (html: string) => html }));
const { buildHtml } = await import('./export');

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
