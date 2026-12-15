// @vitest-environment jsdom
import { expect, test, vi } from 'vitest';
import { formatFor } from './formats/registry';
import { localImagePath, previewContent } from './preview-images';

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
}));

test.each([
  ['pic.png', '/notes/book.md', '/notes/pic.png'],
  ['./images/../pic.png', '/notes/book.md', '/notes/pic.png'],
  ['../pic.png', '/notes/drafts/book.md', '/notes/pic.png'],
  ['../../../pic.png', '/notes/book.md', '/pic.png'],
  ['/tmp/pic.png', null, '/tmp/pic.png'],
  ['pic.png', '/notes#2026/book.md', '/notes#2026/pic.png'],
  ['caf%C3%A9%20%231%3F.png?v=2#logo', '/notes/book.md', '/notes/café #1?.png'],
  ['100%.png', '/notes/book.md', '/notes/100%.png'],
  ['file:///tmp/caf%C3%A9.png?x=3#logo', null, '/tmp/café.png'],
  ['file://localhost/tmp/pic.png', null, '/tmp/pic.png'],
  ['file:pic.png', '/notes/book.org', '/notes/pic.png'],
  ['file:///C:/images/pic.png', null, 'C:/images/pic.png'],
  ['..\\images/pic.png', 'C:\\notes/drafts\\book.md', 'C:/notes/images/pic.png'],
  ['./images/pic.png', 'C:/notes/book.md', 'C:/notes/images/pic.png'],
  ['\\images\\pic.png', 'C:/notes/book.md', 'C:/images/pic.png'],
  ['D:\\images\\pic.png', 'C:/notes/book.md', 'D:/images/pic.png'],
  ['../pic.png', '\\\\server\\share\\notes\\book.md', '//server/share/pic.png'],
])('resolves %s beside %s', (src, documentPath, expected) => {
  expect(localImagePath(src, documentPath)).toBe(expected);
});

test.each([
  'https://example.com/pic.png', 'http://example.com/pic.png', '//example.com/pic.png',
  'data:image/png;base64,abc', 'blob:https://example.com/id', 'file://example.com/pic.png',
  'javascript:example', '#fragment', '?query', '',
])('does not resolve %s as a file', (src) => {
  expect(localImagePath(src, '/notes/book.md')).toBeNull();
});

test('an untitled document has no base for a relative image', () => {
  expect(localImagePath('pic.png', null)).toBeNull();
});

test('the sanitized view rewrites local images and preserves remote and data sources', () => {
  const page = previewContent(`
    <img id="local" src="./pic.png" onerror="bad()">
    <img id="file" src="file:///tmp/pic.png">
    <img id="remote" src="https://example.com/pic.png">
    <img id="relative-host" src="//example.com/pic.png">
    <img id="data" src="data:image/png;base64,abc">
    <img id="drive" src="C:/images/pic.png">
    <img id="unsafe" src="javascript:bad()">
    <a id="link" href="file:///tmp/pic.png">File</a>
  `, '/notes/book.md');
  const src = (id: string) => page.querySelector(`#${id}`)?.getAttribute('src');
  expect(src('local')).toBe('asset://localhost/%2Fnotes%2Fpic.png');
  expect(src('file')).toBe('asset://localhost/%2Ftmp%2Fpic.png');
  expect(src('remote')).toBe('https://example.com/pic.png');
  expect(src('relative-host')).toBe('//example.com/pic.png');
  expect(src('data')).toBe('data:image/png;base64,abc');
  expect(src('drive')).toBeNull();
  expect(src('unsafe')).toBeNull();
  expect(page.querySelector('[onerror]')).toBeNull();
  // Links keep file URLs: a click opens them in a new Textio window.
  expect(page.querySelector('#link')?.getAttribute('href')).toBe('file:///tmp/pic.png');
});

test.each([
  ['md', '![Sample](sample-image.svg)'],
  ['md', '![Sample](file:///samples/sample-image.svg)'],
  ['adoc', 'image::sample-image.svg[Sample]'],
  ['org', '[[file:sample-image.svg]]'],
  ['org', '[[./sample-image.svg]]'],
  ['dj', '![Sample](sample-image.svg)'],
  ['textile', '!sample-image.svg!'],
])('renders a local image in .%s from %s', async (ext, source) => {
  const path = `/samples/sample.${ext}`;
  const { render } = await formatFor(path).renderer();
  const page = previewContent(await render(source, { math: 'off', frontMatter: false }), path);
  expect(page.querySelector('img')?.getAttribute('src')).toBe('asset://localhost/%2Fsamples%2Fsample-image.svg');
});

test('plain text shows image syntax as text', async () => {
  const { render } = await formatFor('/samples/sample.txt').renderer();
  const page = previewContent(await render('![Sample](sample-image.svg)', { math: 'off', frontMatter: false }), '/samples/sample.txt');
  expect(page.querySelector('img')).toBeNull();
  expect(page.textContent).toBe('![Sample](sample-image.svg)');
});
