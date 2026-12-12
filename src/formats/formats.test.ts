// @vitest-environment jsdom
import DOMPurify from 'dompurify';
import { describe, expect, test, vi } from 'vitest';
import { highlightCode, isLoaded } from '../highlight';
import { sanitize } from '../sanitize';
import { formatFor, formats, type RenderOptions } from './registry';

const off: RenderOptions = { math: false, frontMatter: false };
const samples = import.meta.glob<string>('../../samples/*', { query: '?raw', import: 'default', eager: true });
const sample = (ext: string) => samples[`../../samples/sample.${ext}`]!;

async function render(id: string, source: string, opts = off): Promise<string> {
  const { render } = await formats.find((f) => f.id === id)!.renderer();
  return sanitize(await render(source, opts));
}

// How each format writes raw HTML, or its nearest way to smuggle some in.
const attacks: Record<string, string> = {
  markdown: 'Hello <script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">\n\n[x](javascript:alert(1))\n',
  asciidoc: 'Hello\n\n++++\n<script>alert(1)</script>\n<img src="x" onerror="alert(1)">\n++++\n\nlink:javascript:alert(1)[x]\n',
  org: 'Hello\n\n#+begin_export html\n<script>alert(1)</script>\n<img src="x" onerror="alert(1)">\n#+end_export\n\n[[javascript:alert(1)][x]]\n',
  djot: 'Hello\n\n```=html\n<script>alert(1)</script>\n<img src="x" onerror="alert(1)">\n```\n\n[x](javascript:alert(1))\n',
  textile: 'Hello\n\n<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">\n\n"x":javascript:alert(1)\n',
  text: 'Hello <script>alert(1)</script> <img src="x" onerror="alert(1)">\n',
};

describe.each(formats)('$name', ({ id, extensions }) => {
  test('renders its sample', async () => {
    expect(await render(id, sample(extensions[0]!))).toMatchSnapshot();
  });

  test('scripts, event handlers, and script links are stripped', async () => {
    const html = await render(id, attacks[id]!);
    const page = document.createElement('div');
    page.innerHTML = html;
    expect(page.textContent).toContain('Hello');
    expect(page.querySelector('script')).toBeNull();
    expect(page.querySelector('[onerror]')).toBeNull();
    expect(page.querySelector('a[href^="javascript:" i]')).toBeNull();
  });
});

test('the format follows the extension; unknown ones are plain text', () => {
  expect(formatFor('/a/notes.md').id).toBe('markdown');
  expect(formatFor('C:\\a\\NOTES.MARKDOWN').id).toBe('markdown');
  expect(formatFor('/a/book.adoc').id).toBe('asciidoc');
  expect(formatFor('/a/todo.org').id).toBe('org');
  expect(formatFor('/a/x.djot').id).toBe('djot');
  expect(formatFor('/a/x.textile').id).toBe('textile');
  expect(formatFor('/a/x.txt').id).toBe('text');
  expect(formatFor('/a/x.rs').id).toBe('text');
  expect(formatFor('/a.b/Makefile').id).toBe('text');
  expect(formatFor(null).id).toBe('markdown');
});

describe('Markdown', () => {
  test('GFM: tables, task lists, strikethrough, autolinks, footnotes', async () => {
    const page = document.createElement('div');
    page.innerHTML = await render('markdown', sample('md'));
    expect(page.querySelectorAll('table td').length).toBe(6);
    expect(page.querySelectorAll('li.task input[type=checkbox][disabled]').length).toBe(2);
    expect(page.querySelectorAll('li.task input[checked]').length).toBe(1);
    expect(page.querySelector('s')?.textContent).toBe('strikethrough');
    expect(page.querySelector('a[href="https://example.com"]')).not.toBeNull();
    expect(page.querySelector('.footnotes')?.textContent).toContain('here is the source');
  });

  test('front matter is hidden unless asked for', async () => {
    expect(await render('markdown', sample('md'))).not.toContain('Textio sample');
    const shown = await render('markdown', sample('md'), { math: false, frontMatter: true });
    expect(shown).toContain('<pre class="front-matter">---\ntitle: Textio sample');
  });

  test('math is rendered only when it is turned on', async () => {
    const source = 'Euler: $e^{i\\pi} + 1 = 0$, and it costs $5 or $6.\n\n$$\n\\int_0^1 x\\,dx\n$$\n';
    expect(await render('markdown', source)).not.toContain('<math');
    const page = document.createElement('div');
    page.innerHTML = await render('markdown', source, { math: true, frontMatter: false });
    expect(page.querySelectorAll('math').length).toBe(2);
    expect(page.querySelector('p.math math')).not.toBeNull();
    expect(page.textContent).toContain('it costs $5 or $6.');
  });
});

describe('code in the view', () => {
  const page = (html: string) => {
    const el = document.createElement('div');
    el.innerHTML = html;
    document.body.append(el);
    return el;
  };

  test('a block is highlighted, and its language loads on first use', async () => {
    const el = page(await render('markdown', '```python\ndef f():\n    return 42  # why\n```\n'));
    expect(isLoaded('python')).toBe(false);
    await highlightCode(el);
    expect(isLoaded('python')).toBe(true);
    expect(el.querySelector('.hljs-keyword')?.textContent).toBe('def');
    expect(el.querySelector('.hljs-number')?.textContent).toBe('42');
    expect(el.querySelector('.hljs-comment')?.textContent).toBe('# why');
    expect(isLoaded('rust')).toBe(false);
  });

  test('an unknown or missing language stays plain code', async () => {
    const el = page(await render('markdown', '```nosuchlang\nlet x = 1;\n```\n\n```\nlet y = 2;\n```\n'));
    await highlightCode(el);
    expect(el.querySelector('[class^="hljs-"]')).toBeNull();
    expect(el.textContent).toContain('let x = 1;');
  });

  test('small mixed-language blocks share sanitizer passes and keep their own text', async () => {
    const el = page((
      '<pre><code class="language-js">let x = "&lt;/span&gt;&lt;img onerror=bad()&gt;";</code></pre>' +
      '<pre><code class="language-unknown">plain</code></pre>' +
      '<pre><code data-lang="py">def f(): pass</code></pre>' +
      '<pre class="src src-js"></pre>'
    ).repeat(12));
    const text = Array.from(el.querySelectorAll('pre'), (pre) => pre.textContent);
    const purify = vi.spyOn(DOMPurify, 'sanitize');
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      await highlightCode(el);
      expect(purify.mock.calls.length).toBeGreaterThan(0);
      expect(purify.mock.calls.length).toBeLessThan(36);
    } finally {
      purify.mockRestore();
      clock.mockRestore();
    }
    expect(Array.from(el.querySelectorAll('pre'), (pre) => pre.textContent)).toEqual(text);
    expect(el.querySelectorAll('.hljs')).toHaveLength(36);
    expect(el.querySelectorAll('.hljs-keyword')).toHaveLength(36);
    expect(el.querySelector('img, [onerror], .language-unknown.hljs')).toBeNull();
  });

  test('large code blocks move as a unit without extracting thousands of sibling tokens', async () => {
    const el = page('<pre><code class="language-js"></code></pre>'.repeat(3));
    const blocks = Array.from(el.querySelectorAll('code'));
    const lines = 'const text = "</span><img onerror=bad()>&";\n'.repeat(500);
    const text = ['let a = 1;', lines, 'let b = 2;'];
    blocks.forEach((code, i) => { code.textContent = text[i]!; });
    const extract = vi.spyOn(Range.prototype, 'extractContents');
    try {
      await highlightCode(el);
      expect(extract).not.toHaveBeenCalled();
    } finally {
      extract.mockRestore();
    }
    expect(blocks.map((code) => code.textContent)).toEqual(text);
    expect(el.querySelectorAll('code.hljs')).toHaveLength(3);
    expect(blocks[1]!.querySelectorAll('.hljs-string')).toHaveLength(500);
    expect(el.querySelector('code :not(span), [onerror]')).toBeNull();
  });

  test('a failed sanitizer parse leaves the original code untouched and retryable', async () => {
    const el = page('<pre><code class="language-js">let n = 1;</code></pre>');
    const sanitizer: { sanitize(html: string, options: { RETURN_DOM: true }): Element | null } = DOMPurify;
    const purify = vi.spyOn(sanitizer, 'sanitize').mockReturnValueOnce(null);
    try {
      await highlightCode(el);
      expect(el.querySelector('.hljs')).toBeNull();
      expect(el.textContent).toBe('let n = 1;');
    } finally {
      purify.mockRestore();
    }
    await highlightCode(el);
    expect(el.querySelector('.hljs-keyword')?.textContent).toBe('let');
  });

  test('a cancelled highlight can resume without replacing finished blocks', async () => {
    const el = page('<pre><code class="hljs language-js">let n = 1;</code></pre>'.repeat(3));
    await highlightCode(el, () => !el.querySelector('.hljs-keyword'));
    const first = el.querySelector('.hljs-keyword');
    expect(first?.textContent).toBe('let');
    expect(el.querySelectorAll('.hljs-keyword')).toHaveLength(1);
    await highlightCode(el);
    expect(el.querySelectorAll('.hljs-keyword')).toHaveLength(3);
    expect(el.querySelector('.hljs-keyword')).toBe(first);
  });

  test('detached export pages await all blocks and display markup in code as text', async () => {
    const el = document.createElement('div');
    const block = '&lt;img src=x onerror=bad()&gt;';
    el.innerHTML = `<pre><code class="language-html">${block}</code></pre>`.repeat(50);
    await highlightCode(el);
    expect(el.querySelectorAll('.hljs')).toHaveLength(50);
    expect(el.querySelector('img, [onerror]')).toBeNull();
    expect(el.querySelector('code')!.textContent).toBe('<img src=x onerror=bad()>');
  });

  test.each(['adoc', 'org', 'dj'])('the code block in sample.%s is highlighted', async (ext) => {
    const el = page(await render(formatFor(`x.${ext}`).id, sample(ext)));
    await highlightCode(el);
    expect(el.querySelector('.hljs-keyword')?.textContent).toBe('function');
  });
});
