import { ensureSyntaxTree, language as languageFacet } from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import { highlightTree, tagHighlighter, tags as t } from '@lezer/highlight';
import { GFM, parser } from '@lezer/markdown';
import { expect, test } from 'vitest';
import { formats } from '../formats/registry';
import { highlighted, markupComment } from '../syntax';

const names = tagHighlighter([
  { tag: t.heading, class: 'heading' },
  { tag: t.emphasis, class: 'emphasis' },
  { tag: t.strong, class: 'strong' },
  { tag: [t.link, t.url], class: 'link' },
  { tag: t.monospace, class: 'code' },
  { tag: t.quote, class: 'quote' },
  { tag: t.processingInstruction, class: 'marker' },
  { tag: markupComment, class: 'markup-comment' },
  { tag: highlighted, class: 'highlighted' },
  { tag: t.comment, class: 'code-comment' },
  { tag: t.keyword, class: 'keyword' },
  { tag: t.string, class: 'string' },
  { tag: t.number, class: 'number' },
  { tag: t.meta, class: 'meta' },
]);

/** Highlights `doc` and returns the text under each class. */
async function highlight(format: string, doc: string): Promise<Record<string, string[]>> {
  const mode = (await formats.find((f) => f.id === format)!.mode!()).default as Extension;
  const state = EditorState.create({ doc, extensions: mode });
  const found: Record<string, string[]> = {};
  highlightTree(ensureSyntaxTree(state, doc.length, 5000)!, names, (from, to, classes) => {
    for (const name of classes.split(' ')) (found[name] ??= []).push(doc.slice(from, to));
  });
  return found;
}

test('Markdown markup is highlighted', async () => {
  const found = await highlight('markdown', '# Title\n\nSome *soft* and **loud** text, `code`, [a link](https://x.y).\n\n> quoted\n\n- item\n\n<!-- note -->\n');
  expect(found.heading).toContain(' Title');
  expect(found.emphasis).toContain('soft');
  expect(found.strong).toContain('loud');
  expect(found.code).toContain('code');
  expect(found.link?.join('')).toContain('a link');
  expect(found.quote?.join('')).toContain('quoted');
  expect(found.marker).toContain('-');
  expect(found['markup-comment']).toEqual(['<!-- note -->']);
});

test('Obsidian marks are highlighted in Markdown', async () => {
  const found = await highlight('markdown', 'so ==very **much** more== here, %%a *note*%% and [[My note|shown]]\n\nif a == b and c == d\n');
  expect(found.highlighted?.join('')).toBe('==very **much** more==');
  expect(found.strong).toContain('much');
  expect(found['markup-comment']).toEqual(['%%a *note*%%']);
  expect(found.link).toEqual(['[[My note|shown]]']);
  expect(found.emphasis).toBeUndefined();
});

test('long runs of prose preserve the Markdown and GFM inline syntax tree', async () => {
  const mode = (await formats[0]!.mode!()).default;
  const prose = 'At 12:20 the ferry arrived!\n'.repeat(50);
  const markup = [
    '*emphasis\nacross lines* and **strong**',
    '_underline_',
    'user@example.org',
    'mailto:user@example.org',
    'xmpp:user@example.org/chat',
    'www.example.org',
    'http://example.org',
    'https://example.org',
    '<custom:address>',
    '~~old~~',
    '`code`',
    'a break    \nhere',
    'a break\\\nhere',
    '[link](page)',
    '![alt](pic.png)',
    '[caption][ref]',
    'escape \\! and \\:',
    '&amp;',
    '<em>HTML</em>',
    'A long line! '.repeat(100) + '**end**',
  ];
  const doc = '[ref]: /page\n\n' + prose + markup.join('\n' + prose);
  const state = EditorState.create({ doc, extensions: mode });
  const actual = ensureSyntaxTree(state, doc.length, 5000)!;
  const expected = parser.configure(GFM).parse(doc);
  const spans = (tree: typeof expected) => {
    const nodes: string[] = [];
    tree.iterate({ enter({ name, from, to }) { nodes.push(`${name}:${from}-${to}`); } });
    return nodes;
  };
  expect(actual.toString()).toBe(expected.toString());
  expect(spans(actual)).toEqual(spans(expected));
});

test('a fenced block is highlighted by its language, which loads on first use', async () => {
  const doc = '```js\nconst n = 42; // why\n```\n';
  const mode = (await formats[0]!.mode!()).default as Extension;
  const state = EditorState.create({ doc, extensions: mode });
  const classes = () => {
    const found: string[] = [];
    highlightTree(ensureSyntaxTree(state, doc.length, 5000)!, names, (from, to, name) => void found.push(`${name}:${doc.slice(from, to)}`));
    return found;
  };
  // First parse: JavaScript isn't loaded yet, so the block is plain code.
  expect(classes()).not.toContain('keyword:const');

  const { languages } = await import('@codemirror/language-data');
  const { LanguageDescription } = await import('@codemirror/language');
  await LanguageDescription.matchLanguageName(languages, 'js')!.load();
  const reparsed = EditorState.create({ doc, extensions: mode });
  const found: string[] = [];
  highlightTree(ensureSyntaxTree(reparsed, doc.length, 5000)!, names, (from, to, name) => void found.push(`${name}:${doc.slice(from, to)}`));
  expect(found).toContain('keyword:const');
  expect(found).toContain('number:42');
  expect(found).toContain('code-comment:// why');
});

test('front matter is one block, not a rule and a heading', async () => {
  const found = await highlight('markdown', '---\ntitle: Hello\n---\n\n# Real heading\n\n---\n');
  expect(found.meta).toEqual(['---\ntitle: Hello\n---']);
  expect(found.heading).toEqual(['#', ' Real heading']);
});

test('an unknown language leaves the block as plain code', async () => {
  const found = await highlight('markdown', '```nosuchlang\nconst n = 42;\n```\n');
  expect(found.keyword).toBeUndefined();
  expect(found.code).toContain('const n = 42;');
});

test.each([
  ['asciidoc', '= Title\n\nSome _soft_ and *loud* text, `code`, https://x.y[a link].\n\n// note\n\n* item\n\n----\nlet x\n----\n'],
  ['org', '* Title\n\nSome /soft/ and *loud* text, =code=, [[https://x.y][a link]].\n\n# note\n\n- item\n\n#+begin_src js\nlet x\n#+end_src\n'],
  ['djot', '# Title\n\nSome _soft_ and *loud* text, `code`, [a link](https://x.y).\n\n{% note %}\n\n- item\n\n```js\nlet x\n```\n'],
])('%s markup is highlighted', async (format, doc) => {
  const found = await highlight(format, doc);
  expect(found.heading?.join('')).toContain('Title');
  expect(found.emphasis?.join('')).toContain('soft');
  expect(found.strong?.join('')).toContain('loud');
  expect(found.code?.join('')).toContain('code');
  expect(found.code).toContain('let x');
  expect(found.link?.join('')).toContain('a link');
  expect(found['markup-comment']?.join('')).toContain('note');
  expect(found.marker?.join('')).toMatch(/[-*] /);
});

test('Textile markup is highlighted', async () => {
  const found = await highlight('textile', 'h1. Title\n\nSome _soft_ and *loud* text.\n');
  expect(found.heading?.join('')).toContain('Title');
  expect(found.emphasis?.join('')).toContain('soft');
  expect(found.strong?.join('')).toContain('loud');
});

test('every format but plain text has an editor mode', () => {
  expect(formats.filter((f) => !f.mode).map((f) => f.id)).toEqual(['text']);
  void languageFacet;
});
