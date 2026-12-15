// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { formats } from './formats/registry';
import { linkTarget } from './links';
import { sanitize } from './sanitize';

const doc = '/Users/x/notes/readme.md';
const win = 'C:\\Users\\x\\notes\\readme.md';
const file = (path: string, id = '') => ({ to: 'file', path, id });

describe('linkTarget', () => {
  test.each([
    ['a.md', '/Users/x/notes/a.md'],
    ['./a.md', '/Users/x/notes/a.md'],
    ['../docs/a.md', '/Users/x/docs/a.md'],
    ['references/desktop-cli.md', '/Users/x/notes/references/desktop-cli.md'],
    ['../../../../../a.md', '/a.md'],
    ['/Users/y/a.md', '/Users/y/a.md'],
    ['/Users/y/./b/../a.md', '/Users/y/a.md'],
    ['file:///Users/y/a.md', '/Users/y/a.md'],
    ['file://localhost/Users/y/a.md', '/Users/y/a.md'],
    ['file:../a.org', '/Users/x/a.org'],
    ['my%20notes.md', '/Users/x/notes/my notes.md'],
    ['a.md?plain=1', '/Users/x/notes/a.md'],
    ['A.MD', '/Users/x/notes/A.MD'],
  ])('%s from a POSIX document opens %s', (href, path) => {
    expect(linkTarget(href, doc)).toEqual(file(path));
  });

  test.each([
    ['a.md', 'C:\\Users\\x\\notes\\a.md'],
    ['..\\docs\\a.md', 'C:\\Users\\x\\docs\\a.md'],
    ['../docs/a.md', 'C:\\Users\\x\\docs\\a.md'],
    ['D:\\y\\a.md', 'D:\\y\\a.md'],
    ['D:%5Cy%5Ca.md', 'D:\\y\\a.md'],
    ['D:/y/a.md', 'D:\\y\\a.md'],
    ['file:///D:/y/my%20a.md', 'D:\\y\\my a.md'],
    ['\\\\server\\share\\a.md', '\\\\server\\share\\a.md'],
  ])('%s from a Windows document opens %s', (href, path) => {
    expect(linkTarget(href, win)).toEqual(file(path));
  });

  test('a link can name a place in another document', () => {
    expect(linkTarget('a.md#usage', doc)).toEqual(file('/Users/x/notes/a.md', 'usage'));
    expect(linkTarget('a.md?plain=1#Part%20two', doc)).toEqual(file('/Users/x/notes/a.md', 'Part two'));
  });

  test('a link to the document itself scrolls instead', () => {
    expect(linkTarget('./readme.md#usage', doc)).toEqual({ to: 'here', id: 'usage' });
    expect(linkTarget('readme.md', doc)).toEqual({ to: 'here', id: '' });
    expect(linkTarget('README.md#a', win)).toEqual({ to: 'here', id: 'a' });
    expect(linkTarget('#my%20part', doc)).toEqual({ to: 'here', id: 'my part' });
    expect(linkTarget('#bad%zz', doc)).toEqual({ to: 'here', id: 'bad%zz' });
  });

  test('an unsaved document only follows absolute local links', () => {
    expect(linkTarget('a.md', null)).toMatchObject({ to: 'none', why: expect.stringContaining('Save') });
    expect(linkTarget('/Users/y/a.md', null)).toEqual(file('/Users/y/a.md'));
    expect(linkTarget('C:/y/a.md', null)).toEqual(file('C:\\y\\a.md'));
    expect(linkTarget('file:///Users/y/a.md', null)).toEqual(file('/Users/y/a.md'));
  });

  test('only formats Textio knows open', () => {
    for (const ext of formats.flatMap((f) => f.extensions)) expect(linkTarget(`a.${ext}`, doc).to).toBe('file');
    for (const href of ['photo.png', 'app.exe', 'run.sh', 'Makefile', 'folder/', 'a.md.app']) {
      expect(linkTarget(href, doc)).toMatchObject({ to: 'none', why: expect.stringContaining("doesn't open") });
    }
  });

  test('web links go to the browser; other schemes do nothing', () => {
    expect(linkTarget('https://example.com/a.md', doc)).toEqual({ to: 'web', url: 'https://example.com/a.md' });
    expect(linkTarget('mailto:a@b.c', doc)).toEqual({ to: 'web', url: 'mailto:a@b.c' });
    for (const href of ['javascript:alert(1)', 'ftp://host/a.md', 'data:text/plain,hi', '//host/a.md', 'vscode://file/a.md']) {
      expect(linkTarget(href, doc)).toEqual({ to: 'none' });
    }
    expect(linkTarget('file://server/share/a.md', doc)).toMatchObject({ to: 'none', why: expect.any(String) });
  });
});

describe('the sanitizer', () => {
  test('keeps local links written as file:// URLs or Windows paths', () => {
    const html = sanitize('<a href="file:///a.md">x</a><a href="C:%5Ca.md">y</a><a href="C:/a.md">z</a>');
    expect(html).toBe('<a href="file:///a.md">x</a><a href="C:%5Ca.md">y</a><a href="C:/a.md">z</a>');
  });

  test('markdown renders file:// links', async () => {
    const { render } = await import('./formats/markdown');
    const html = await render('[x](file:///a.md) [y](javascript:alert(1))', { math: 'off', frontMatter: false });
    expect(sanitize(html)).toBe('<p><a href="file:///a.md">x</a> [y](javascript:alert(1))</p>\n');
  });

  test('keeps them only on links', () => {
    expect(sanitize('<img src="file:///a.png"><a href="javascript:alert(1)">x</a>')).toBe('<img><a>x</a>');
  });
});
