// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { expect, test, vi } from 'vitest';
import { formats } from './formats/registry';
import { applyFormat, canFormat, insertImage, insertTable, type Command } from './formatting';

// jsdom has no layout.
Range.prototype.getClientRects = vi.fn(() => [] as unknown as DOMRectList);

/** An editor with the text between ‹ and › selected, or the cursor at |. */
function open(marked: string): EditorView {
  const plain = marked.replace(/[‹›|]/g, '');
  const anchor = marked.search(/[‹|]/);
  const head = marked.includes('›') ? marked.indexOf('›') - 1 : anchor;
  return new EditorView({ state: EditorState.create({ doc: plain, selection: { anchor, head } }) });
}

function show(view: EditorView): string {
  const { from, to } = view.state.selection.main;
  const doc = view.state.doc.toString();
  return from === to ? `${doc.slice(0, from)}|${doc.slice(from)}` : `${doc.slice(0, from)}‹${doc.slice(from, to)}›${doc.slice(to)}`;
}

function run(marked: string, command: Command, format = 'markdown'): string {
  const view = open(marked);
  expect(applyFormat(view, format, command)).toBe(true);
  return show(view);
}

test.each<[Command, string, string]>([
  ['bold', 'a ‹word› here', 'a **‹word›** here'],
  ['bold', 'a wo|rd here', 'a **wo|rd** here'],
  ['bold', 'a **wo|rd** here', 'a wo|rd here'],
  ['bold', 'a ‹**word**› here', 'a ‹word› here'],
  ['bold', 'a | here', 'a **|** here'],
  ['bold', 'a **|** here', 'a | here'],
  ['bold', 'a‹ word › here', 'a **‹word›**  here'],
  ['bold', 'a *wo|rd* here', 'a ***wo|rd*** here'],
  ['italic', 'a **wo|rd** here', 'a ***wo|rd*** here'],
  ['italic', 'a ***wo|rd*** here', 'a **wo|rd** here'],
  ['italic', 'a *wo|rd* here', 'a wo|rd here'],
  ['highlight', 'a ‹word› here', 'a ==‹word›== here'],
  ['highlight', 'a ==wo|rd== here', 'a wo|rd here'],
  ['strike', '‹word›', '~~‹word›~~'],
  ['code', '‹word›', '`‹word›`'],
  ['comment', '‹word›', '%%‹word›%%'],
])('%s turns %j into %j', (command, before, after) => {
  expect(run(before, command)).toBe(after);
});

test('a mark goes around the text of each line, not across lines or list marks', () => {
  expect(run('‹- one\n- two\n\n# three›', 'bold')).toBe('- **‹one**\n- **two**\n\n# **three›**');
  expect(run('‹- one›', 'bold')).toBe('- **‹one›**');
  expect(run('‹> # one›', 'italic')).toBe('> # *‹one›*');
  expect(run('- **‹one**\n- **two›**', 'bold')).toBe('- ‹one\n- two›');
  // One line without it: the others keep theirs.
  expect(run('‹**one**\ntwo›', 'bold')).toBe('**‹one**\n**two›**');
});

test.each<[Command, string, string]>([
  ['heading1', 'Ti|tle', '# Ti|tle'],
  ['heading1', '# Ti|tle', 'Ti|tle'],
  ['heading2', '# Ti|tle', '## Ti|tle'],
  ['heading0', '### Ti|tle', 'Ti|tle'],
  ['heading0', '- it|em', '- it|em'],
  ['bullets', '|', '- |'],
  ['bullets', '‹one\ntwo›', '- ‹one\n- two›'],
  ['bullets', '‹- one\n- two›', '‹one\ntwo›'],
  ['bullets', '- [ ] on|e', '- on|e'],
  ['numbers', '‹- one\n- two\n\n- three›', '‹1. one\n2. two\n\n3. three›'],
  ['tasks', '- on|e', '- [ ] on|e'],
  ['tasks', '- [x] on|e', 'on|e'],
  ['bullets', '- [a] on|e', '[a] on|e'],
  ['bullets', '‹one\n›two', '- ‹one\n›two'],
  ['tasks', '  - on|e', '  - [ ] on|e'],
  ['quote', '‹one\ntwo›', '> ‹one\n> two›'],
  ['quote', '> on|e', 'on|e'],
  ['heading2', '> on|e', '> ## on|e'],
])('%s turns %j into %j', (command, before, after) => {
  expect(run(before, command)).toBe(after);
});

test.each<[Command, string, string]>([
  ['rule', 'text|', 'text\n\n---|'],
  ['rule', 'text\n|\nmore', 'text\n\n---|\n\nmore'],
  ['rule', '|', '---|'],
  ['codeblock', '|', '```\n|\n```'],
  ['codeblock', 'a\n\n‹one\ntwo›', 'a\n\n```\none\ntwo|\n```'],
  ['callout', '|', '> [!note] ‹Title›\n> '],
  ['callout', '‹one\ntwo›', '> [!note] ‹Title›\n> one\n> two'],
  ['codeblock', '‹one\n›two', '```\none|\n```\n\ntwo'],
  ['callout', '‹one\n\ntwo›', '> [!note] ‹Title›\n> one\n>\n> two'],
  ['callout', '‹one\n›two', '> [!note] ‹Title›\n> one\n\ntwo'],
  ['link', '‹one\n›two', '[one](‹https://›)\ntwo'],
  ['math', '|', '$ | $'],
  ['math', 'let ‹x› be', 'let $‹x›$ be'],
  ['link', 'see ‹this›', 'see [this](‹https://›)'],
  ['link', 'see |', 'see [‹link text›](https://)'],
  ['link', '‹https://a.b/c›', '[‹link text›](https://a.b/c)'],
  ['image', 'see ‹this›', 'see ![this](|)'],
])('%s turns %j into %j', (command, before, after) => {
  if (command !== 'image') return expect(run(before, command)).toBe(after);
  // The button asks for a file first, so the command alone does nothing.
  const view = open(before);
  expect(applyFormat(view, 'markdown', command)).toBe(false);
  expect(show(view)).toBe(before);
});

test('a table starts on its own lines with the first heading ready to type over', () => {
  const view = open('text|\nmore');
  insertTable(view, 'markdown', 2, 2);
  expect(show(view)).toBe(
    'text\n\n| ‹Column 1› | Column 2 |\n|----------|----------|\n|          |          |\n|          |          |\n\nmore',
  );
});

test.each(['markdown', 'djot', 'asciidoc', 'org', 'textile'])('%s shows its table with headings', async (format) => {
  const view = open('|');
  insertTable(view, format, 2, 1);
  const { render } = await formats.find(({ id }) => id === format)!.renderer();
  const page = document.createElement('div');
  page.innerHTML = await render(view.state.doc.toString(), { math: 'off', frontMatter: false });
  expect(Array.from(page.querySelectorAll('th'), (cell) => cell.textContent.trim())).toEqual(['Column 1', 'Column 2']);
});

test('an image path works with spaces, brackets, and Windows drives', () => {
  for (const [path, url] of [
    ['images/a (1) b.png', 'images/a%20%281%29%20b.png'],
    ['C:/Pictures/cat.png', 'file:///C:/Pictures/cat.png'],
    ['a [b.png', 'a%20%5Bb.png'],
  ] as const) {
    const view = open('|');
    insertImage(view, 'markdown', path);
    expect(view.state.doc.toString()).toBe(`![${path.replace(/^.*\/|\.png$|\[/g, '')}](${url})`);
  }
});

test('AsciiDoc writes an image in a sentence differently, and Org keeps the name from disk', () => {
  const run = (marked: string, format: string) => {
    const view = open(marked);
    insertImage(view, format, 'a b.png');
    return view.state.doc.toString();
  };
  expect(run('|', 'asciidoc')).toBe('image::a%20b.png[a b]');
  expect(run('see |', 'asciidoc')).toBe('see image:a%20b.png[a b]');
  expect(run('|', 'org')).toBe('[[file:a b.png]]');
});

const everything: Command[] = ['bold', 'italic', 'strike', 'highlight', 'code', 'comment', 'heading0', 'heading1', 'heading2', 'heading3',
  'bullets', 'numbers', 'tasks', 'quote', 'link', 'table', 'codeblock', 'math', 'callout', 'rule'];

test.each(['markdown', 'asciidoc', 'org', 'djot', 'textile', 'text', 'nonsense'])('%s writes what it can and refuses the rest', (format) => {
  for (const command of everything) {
    const view = open('a ‹word› here');
    const able = canFormat(format, command);
    expect(applyFormat(view, format, command), command).toBe(able);
    if (!able) expect(show(view), command).toBe('a ‹word› here');
    // What a mark or a line start adds, the same button takes away.
    else if (['bold', 'italic', 'strike', 'highlight', 'code', 'comment', 'heading1', 'bullets', 'numbers', 'tasks'].includes(command)) {
      expect(view.state.doc.toString(), command).not.toBe('a word here');
      applyFormat(view, format, command);
      expect(view.state.doc.toString(), command).toBe('a word here');
    }
  }
});

test.each<[string, Command, string]>([
  ['asciidoc', 'heading1', '== a ‹word› here'],
  ['asciidoc', 'highlight', 'a #‹word›# here'],
  ['org', 'italic', 'a /‹word›/ here'],
  ['org', 'link', 'a [[‹https://›][word]] here'],
  ['djot', 'highlight', 'a {=‹word›=} here'],
  ['djot', 'bold', 'a *‹word›* here'],
  ['textile', 'heading2', 'h2. a ‹word› here'],
  ['textile', 'quote', 'bq. a ‹word› here'],
])('%s %s', (format, command, after) => {
  expect(run('a ‹word› here', command, format)).toBe(after);
});
