import { EditorSelection, type ChangeSpec, type EditorState, type SelectionRange } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

type Mark = 'bold' | 'italic' | 'strike' | 'highlight' | 'code' | 'comment';
type LineStart = 'heading1' | 'heading2' | 'heading3' | 'bullets' | 'numbers' | 'tasks' | 'quote';
export type Command = Mark | LineStart | 'heading0' | 'link' | 'image' | 'table' | 'codeblock' | 'math' | 'callout' | 'rule';

/** How one format writes things. What it leaves out, it can't write. */
interface Syntax {
  marks: Partial<Record<Mark, [open: string, close: string]>>;
  /** Commands that put something at the start of each line. `#` stands for the line's number. */
  starts: Partial<Record<LineStart, [pattern: RegExp, text: string]>>;
  heading: RegExp;
  item: RegExp;
  /** Commands that put a line above and a line below. */
  fences: Partial<Record<'quote' | 'codeblock', [above: string, below: string]>>;
  link?: (text: string, url: string) => string;
  /** `path` is the file as it is named on disk, and `alone` whether nothing else is on the line. */
  image?: (text: string, url: string, path: string, alone: boolean) => string;
  table?: (columns: string[], rows: number) => string;
  rule?: string;
}

const pipes = (columns: string[], rows: number, line: string): string => {
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const blank = row(columns.map((name) => ' '.repeat(name.length)));
  return [row(columns), line, ...Array<string>(rows).fill(blank)].join('\n');
};

const markdown: Syntax = {
  marks: { bold: ['**', '**'], italic: ['*', '*'], strike: ['~~', '~~'], highlight: ['==', '=='], code: ['`', '`'], comment: ['%%', '%%'] },
  starts: {
    heading1: [/^#\s+/, '# '], heading2: [/^##\s+/, '## '], heading3: [/^###\s+/, '### '],
    bullets: [/^[-*+]\s+(?!\[[ xX-]\]\s)/, '- '], numbers: [/^\d+[.)]\s+/, '#. '], tasks: [/^[-*+]\s+\[[ xX-]\]\s+/, '- [ ] '], quote: [/^>\s?/, '> '],
  },
  heading: /^#{1,6}\s+/,
  item: /^(?:[-*+]|\d+[.)])\s+(?:\[[ xX-]\]\s+)?/,
  fences: { codeblock: ['```', '```'] },
  link: (text, url) => `[${text}](${url})`,
  image: (text, url) => `![${text}](${url})`,
  // Djot needs the dashes to touch the bars.
  table: (columns, rows) => pipes(columns, rows, `|${columns.map((name) => '-'.repeat(name.length + 2)).join('|')}|`),
  rule: '---',
};

const syntaxes: Record<string, Syntax> = {
  markdown,
  djot: {
    ...markdown,
    marks: { bold: ['*', '*'], italic: ['_', '_'], strike: ['{-', '-}'], highlight: ['{=', '=}'], code: ['`', '`'], comment: ['{%', '%}'] },
  },
  asciidoc: {
    marks: { bold: ['*', '*'], italic: ['_', '_'], strike: ['[.line-through]#', '#'], highlight: ['#', '#'], code: ['`', '`'] },
    starts: {
      heading1: [/^==\s+/, '== '], heading2: [/^===\s+/, '=== '], heading3: [/^====\s+/, '==== '],
      bullets: [/^(?:\*+|-)\s+(?!\[[ xX-]\]\s)/, '* '], numbers: [/^\.+\s+/, '. '], tasks: [/^(?:\*+|-)\s+\[[ xX-]\]\s+/, '* [ ] '],
    },
    heading: /^={1,6}\s+/,
    item: /^(?:\*+|-|\.+)\s+(?:\[[ xX-]\]\s+)?/,
    fences: { quote: ['____', '____'], codeblock: ['----', '----'] },
    link: (text, url) => `link:${url}[${text}]`,
    image: (text, url, _, alone) => `image${alone ? '::' : ':'}${url}[${text}]`,
    table: (columns, rows) => ['|===', columns.map((name) => `|${name}`).join(' '), '',
      ...Array<string>(rows).fill(columns.map(() => '| ').join('')), '|==='].join('\n'),
    rule: "'''",
  },
  org: {
    marks: { bold: ['*', '*'], italic: ['/', '/'], strike: ['+', '+'], code: ['~', '~'] },
    starts: {
      heading1: [/^\*\s+/, '* '], heading2: [/^\*\*\s+/, '** '], heading3: [/^\*\*\*\s+/, '*** '],
      bullets: [/^[-+]\s+(?!\[[ xX-]\]\s)/, '- '], numbers: [/^\d+[.)]\s+/, '#. '], tasks: [/^[-+]\s+\[[ xX-]\]\s+/, '- [ ] '],
    },
    heading: /^\*+\s+/,
    item: /^(?:[-+]|\d+[.)])\s+(?:\[[ xX-]\]\s+)?/,
    fences: { quote: ['#+begin_quote', '#+end_quote'], codeblock: ['#+begin_src', '#+end_src'] },
    link: (text, url) => `[[${url}][${text}]]`,
    image: (_text, _url, path) => `[[file:${path}]]`,
    table: (columns, rows) => pipes(columns, rows, `|${columns.map((name) => '-'.repeat(name.length + 2)).join('+')}|`),
    rule: '-----',
  },
  textile: {
    marks: { bold: ['*', '*'], italic: ['_', '_'], strike: ['-', '-'], code: ['@', '@'] },
    starts: {
      heading1: [/^h1\.\s+/, 'h1. '], heading2: [/^h2\.\s+/, 'h2. '], heading3: [/^h3\.\s+/, 'h3. '],
      bullets: [/^\*+\s+/, '* '], numbers: [/^#+\s+/, '# '], quote: [/^bq\.\s+/, 'bq. '],
    },
    heading: /^h[1-6]\.\s+/,
    item: /^[*#]+\s+/,
    fences: {},
    link: (text, url) => `"${text}":${url}`,
    image: (_, url) => `!${url}!`,
    table: (columns, rows) => [`|${columns.map((name) => `_. ${name} |`).join('')}`,
      ...Array<string>(rows).fill(`|${columns.map(() => '  |').join('')}`)].join('\n'),
  },
};

/** Whether a format has a way to write this. */
export function canFormat(format: string, command: Command): boolean {
  const syntax = syntaxes[format];
  if (!syntax) return false;
  if (command === 'math' || command === 'callout') return format === 'markdown';
  if (command === 'heading0') return true;
  return command in syntax.marks || command in syntax.starts || command in syntax.fences || !!syntax[command as 'link'];
}

type Part = { from: number; to: number };

/** The selection, without the line break that a triple click adds to a line. */
function selection(state: EditorState): Part {
  const { from, to } = state.selection.main;
  return { from, to: to > from && state.doc.lineAt(to).from === to ? to - 1 : to };
}

/** How many of the marks around a part are its own: `**a**` is bold but not
    italic, and `***a***` is both. */
function marked(state: EditorState, { from, to }: Part, open: string, close: string): boolean {
  const sign = open[0]!;
  if (open !== close || open !== sign.repeat(open.length)) {
    return state.sliceDoc(from - open.length, from) === open && state.sliceDoc(to, to + close.length) === close;
  }
  let around = 0;
  while (from > around && state.sliceDoc(from - around - 1, from - around) === sign && state.sliceDoc(to + around, to + around + 1) === sign) around++;
  return open.length === 1 ? around === 1 || around > 2 : around >= open.length;
}

/** The text a mark goes around: the selection, or the word at the cursor.
    Every line gets its own, because a mark can't reach into another block. */
function parts(state: EditorState, syntax: Syntax, range: SelectionRange, [open, close]: [string, string]): Part[] {
  const word = range.empty ? state.wordAt(range.head) : null;
  const { from, to } = word ?? range;
  if (from === to) return [{ from, to }];
  const found: Part[] = [];
  for (let pos = from; pos <= to;) {
    const line = state.doc.lineAt(pos);
    let start = Math.max(from, line.from), end = Math.min(to, line.to);
    if (start === line.from) start += lead(line.text, syntax);
    const text = state.sliceDoc(start, Math.max(start, end));
    if (text.trim()) {
      start += text.length - text.trimStart().length;
      end -= text.length - text.trimEnd().length;
      // A selection can hold the marks themselves, or only one of them.
      while (end - start > open.length + close.length) {
        const opens = state.sliceDoc(start, start + open.length) === open;
        const closes = state.sliceDoc(end - close.length, end) === close;
        const opened = state.sliceDoc(start - open.length, start) === open;
        const closed = state.sliceDoc(end, end + close.length) === close;
        if (!(opens && (closes || closed)) && !(closes && opened)) break;
        if (opens) start += open.length;
        if (closes) end -= close.length;
      }
      found.push({ from: start, to: end });
    }
    pos = line.to + 1;
  }
  return found;
}

/** How much of a line comes before its text: indentation, quote marks, a heading or list mark. */
function lead(text: string, syntax: Syntax): number {
  const before = /^\s*(?:>\s?)*/.exec(text)![0].length;
  const rest = text.slice(before);
  return before + ((syntax.heading.exec(rest) ?? syntax.item.exec(rest))?.[0].length ?? 0);
}

function toggleMark(view: EditorView, syntax: Syntax, mark: [string, string]): void {
  const { state } = view;
  const [open, close] = mark;
  const all = state.selection.ranges.map((range) => parts(state, syntax, range, mark));
  const on = all.flat().every((part) => marked(state, part, open, close));
  const changes: ChangeSpec[] = [];
  for (const part of all.flat()) {
    if (on) changes.push({ from: part.from - open.length, to: part.from }, { from: part.to, to: part.to + close.length });
    else if (!marked(state, part, open, close)) changes.push({ from: part.from, insert: open }, { from: part.to, insert: close });
  }
  const set = state.changes(changes);
  const ranges = state.selection.ranges.map((range, i) => {
    const first = all[i]![0], last = all[i]!.at(-1);
    if (!first || !last) return range.map(set);
    // Stay between the marks, so typing goes on inside them.
    const inside = (pos: number) => {
      const at = Math.min(Math.max(pos, first.from), last.to);
      return first.from === last.to && !on ? set.mapPos(at, -1) + open.length : set.mapPos(at, at === first.from ? 1 : -1);
    };
    return range.empty ? EditorSelection.cursor(inside(range.head)) : EditorSelection.range(inside(range.anchor), inside(range.head));
  });
  view.dispatch({ changes: set, selection: EditorSelection.create(ranges, state.selection.mainIndex), scrollIntoView: true, userEvent: 'input.format' });
}

/** The lines a selection touches, without the empty ones between them. */
function lines(state: EditorState) {
  const { from, to } = selection(state);
  const found = [];
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) found.push(state.doc.line(n));
  return found.length > 1 ? found.filter((line) => line.text.trim()) : found;
}

function toggleStart(view: EditorView, syntax: Syntax, command: LineStart | 'heading0'): void {
  const { state } = view;
  const start = command === 'heading0' ? undefined : syntax.starts[command]!;
  const found = lines(state).map((line) => {
    // Everything but a quote goes after the quote mark.
    const before = command === 'quote' ? 0 : /^\s*(?:>\s?)*/.exec(line.text)![0].length;
    return { from: line.from + before, text: line.text.slice(before) };
  });
  const on = !start || found.every(({ text }) => start[0].test(text));
  const changes = found.map(({ from, text }, i) => {
    const old = command === 'quote'
      ? (on ? start![0].exec(text) : null)
      : syntax.heading.exec(text) ?? (command === 'heading0' ? null : syntax.item.exec(text));
    return { from, to: from + (old?.[0].length ?? 0), insert: on ? '' : start![1].replace(/#(?=\. )/, String(i + 1)) };
  });
  const set = state.changes(changes);
  view.dispatch({ changes: set, selection: state.selection.map(set, 1), scrollIntoView: true, userEvent: 'input.format' });
}

/** Puts text in place of the selection and selects the part to fill in. */
function insert(view: EditorView, text: string, fill = ''): void {
  const { from, to } = selection(view.state);
  const at = fill ? text.indexOf(fill) : text.length;
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + at, head: from + at + fill.length },
    scrollIntoView: true,
    userEvent: 'input.format',
  });
}

/** Puts a block on lines of its own, with an empty line before and after.
    `fill` is selected, or `cursor` signs into the block. It takes the place
    of the selected lines when `replace` is set. */
function insertBlock(view: EditorView, block: string, { fill = '', cursor = block.length, replace = false } = {}): void {
  const { doc } = view.state;
  const main = selection(view.state);
  const first = doc.lineAt(main.from), last = doc.lineAt(main.to);
  const from = replace || !last.text.trim() ? (replace ? first : last).from : last.to;
  const above = from === last.to && last.text.trim() && !replace ? last.number : (replace ? first : last).number - 1;
  const before = above > 0 && doc.line(above).text.trim()
    ? (from === last.to && last.text.trim() && !replace ? '\n\n' : '\n')
    : '';
  const after = last.number < doc.lines && doc.line(last.number + 1).text.trim() ? '\n' : '';
  const at = from + before.length + (fill ? block.indexOf(fill) : cursor);
  view.dispatch({
    changes: { from, to: last.to, insert: before + block + after },
    selection: { anchor: at, head: at + fill.length },
    scrollIntoView: true,
    userEvent: 'input.format',
  });
}

const selected = ({ state }: EditorView) => state.sliceDoc(selection(state).from, selection(state).to);

/** Adds a table with a row of headings and `rows` empty rows under it. */
export function insertTable(view: EditorView, format: string, columns: number, rows: number): void {
  const names = Array.from({ length: columns }, (_, i) => `Column ${i + 1}`);
  const table = syntaxes[format]?.table?.(names, rows);
  if (table) insertBlock(view, table, { fill: names[0] });
}

/** Adds an image. `path` has `/` between its folders. */
export function insertImage(view: EditorView, format: string, path: string): void {
  const { doc } = view.state;
  const main = selection(view.state);
  const text = selected(view) || path.replace(/^.*\/|\.[^./]*$|[[\]]/g, '');
  // Spaces and brackets would end the link early.
  const url = encodeURI(path).replace(/[()?#!']/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`);
  const alone = doc.sliceString(doc.lineAt(main.from).from, main.from) + doc.sliceString(main.to, doc.lineAt(main.to).to) === '';
  const image = syntaxes[format]?.image?.(text, /^[a-z]:\//i.test(url) ? `file:///${url}` : url, path, alone);
  if (image) insert(view, image);
}

/** Does what a formatting button says, in the syntax of the format. Says false
    when the format has no way to write it. */
export function applyFormat(view: EditorView, format: string, command: Command, math: 'typst' | 'latex' | 'off' = 'typst'): boolean {
  if (!canFormat(format, command)) return false;
  const syntax = syntaxes[format]!;
  const { state } = view;
  const text = selected(view);
  const { from, to } = selection(state);
  const line = state.doc.lineAt(from);
  const whole = text && state.sliceDoc(line.from, state.doc.lineAt(to).to);

  if (command in syntax.marks) toggleMark(view, syntax, syntax.marks[command as Mark]!);
  else if (command in syntax.starts || command === 'heading0') toggleStart(view, syntax, command as LineStart);
  else if (command in syntax.fences) {
    const [above, below] = syntax.fences[command as 'quote']!;
    insertBlock(view, `${above}\n${whole}\n${below}`, { cursor: above.length + 1 + whole.length, replace: !!text });
  } else if (command === 'link') {
    if (/^(?:https?:\/\/|www\.)\S+$/.test(text)) insert(view, syntax.link!('link text', text), 'link text');
    else insert(view, syntax.link!(text || 'link text', 'https://'), text ? 'https://' : 'link text');
  } else if (command === 'table') insertTable(view, format, 3, 2);
  else if (command === 'rule') insertBlock(view, syntax.rule!);
  else if (command === 'callout') {
    const body = text ? whole.split('\n').map((each) => (each ? `\n> ${each}` : '\n>')).join('') : '\n> ';
    insertBlock(view, `> [!note] Title${body}`, { fill: 'Title', replace: !!text });
  } else if (command === 'math') {
    if (text || line.text.trim()) toggleMark(view, syntax, ['$', '$']);
    else if (math === 'latex') insertBlock(view, '$$\n\n$$', { cursor: 3 });
    else insertBlock(view, '$  $', { cursor: 2 });
  } else return false;
  return true;
}
