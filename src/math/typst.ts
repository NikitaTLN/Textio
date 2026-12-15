import { escapeHtml } from '../formats/registry';
import { classOf, type MathClass } from './classes';
import { variable, word, type Look } from './letters';
import symbolList from './symbols.txt?raw';

// Typst's math, read and laid out by Typst's own rules and written as MathML.
// The Typst compiler itself is 20 MB, so this covers the math language and
// leaves out the scripting around it. `reference.txt` holds what the compiler
// makes of the same formulas, for the test.

/** Sizes, as in TeX: a block formula, one in a line, a script, a script's script. */
const BLOCK = 0, INLINE = 1, SCRIPT = 2, TINY = 3;

interface Style extends Look {
  size: number;
}

/** One thing on the line, with what its neighbors need to know about it. */
interface Item {
  type: MathClass | 'space' | 'gap' | 'align' | 'break';
  /** How it looks from each side, when that isn't `type`: `(x)` opens and closes. */
  left?: MathClass;
  right?: MathClass;
  html: string;
  /** Set on an operator, which takes the space around it as attributes. */
  operator?: string;
  /** Space before and after it, in em. A gap has only `before`. */
  before: number;
  after: number;
  /** In a script, where most space is left out. */
  small?: boolean;
  /** Quoted text: spaces typed next to it are kept. */
  worded?: boolean;
  /** Whether scripts go above and below it. */
  limits?: 'always' | 'block';
  /** A gap that gives way at the ends of a line and to a wider one. */
  weak?: boolean;
  /** Grows with the brackets around it. */
  mid?: boolean;
}

interface Scripts {
  t?: Node;
  b?: Node;
  tl?: Node;
  bl?: Node;
  tr?: Node;
  br?: Node;
  primes?: Node;
}

/** A piece of a formula. It is drawn late, because `bold(…)` around it decides how. */
interface Node {
  draw: (style: Style) => Item[];
  /** The plain value, for arguments such as `delim: "["` and `#true`. */
  value?: Value;
  /** What is inside the brackets of `(…)`. */
  inside?: { open: string; body: Node; close: string };
  scripts?: { base: Node; parts: Scripts };
}

type Value = string | number | boolean | null | Value[] | { [name: string]: Value };

interface Args {
  /** Arguments split by `;`, then by `,`. */
  rows: Node[][];
  all: Node[];
  named: Record<string, Node>;
}

const THIN = 1 / 6, MEDIUM = 2 / 9, THICK = 5 / 18, SPACE = 2 / 9;

const em = (size: number) => (size ? `${+size.toFixed(4)}em` : '0');

// ——— Laying out a line ———

const operator = (text: string, type: MathClass, style: Style, attributes = ''): Item =>
  ({ type, html: escapeHtml(text), operator: attributes, before: 0, after: 0, small: style.size >= SCRIPT });

const box = (html: string, style: Style, type: MathClass = 'normal'): Item =>
  ({ type, html, before: 0, after: 0, small: style.size >= SCRIPT });

const gap = (before: number, weak = false): Item => ({ type: 'gap', html: '', before, after: 0, weak });

/** Sets the space between two neighbors. True when a typed space counts instead. */
function setSpace(a: Item, b: Item): boolean {
  const left = a.right ?? a.type, right = b.left ?? b.type;
  if (right === 'punctuation') return false;
  if (left === 'punctuation' && !a.small) a.after = THIN;
  else if (left === 'opening' || right === 'closing') return false;
  else if (left === 'relation' && right === 'relation') return false;
  else if (left === 'relation' && !a.small) a.after = THICK;
  else if (right === 'relation' && !b.small) b.before = THICK;
  else if (left === 'binary' && !a.small) a.after = MEDIUM;
  else if (right === 'binary' && !b.small) b.before = MEDIUM;
  else if (left === 'large') a.after = right === 'opening' || right === 'fence' ? 0 : THIN;
  else if (right === 'large') b.before = THIN;
  else return a.type === 'fence' || b.type === 'fence' || !!a.worded || !!b.worded;
  return false;
}

/** Puts the right space between the items. `closed` means a bracket follows. */
function arrange(items: Item[], closed: boolean): Item[] {
  const out: Item[] = [];
  let last: Item | undefined;
  let typed = false;
  for (const item of items) {
    if (item.type === 'space') {
      typed = true;
    } else if (item.type === 'align') {
      out.push(item);
    } else if (item.type === 'break' || item.type === 'gap') {
      last = undefined;
      const before = out.at(-1);
      if (item.weak && before?.weak) before.before = Math.max(before.before, item.before);
      else if (!item.weak || before) out.push(item);
    } else {
      if (item.type === 'vary' && last && ['normal', 'closing', 'fence'].includes(last.type)) item.type = 'binary';
      if (last && setSpace(last, item) && typed) out.splice(out.lastIndexOf(last) + 1, 0, gap(SPACE));
      out.push(item);
      last = item;
      typed = false;
    }
  }
  if (closed && last && (last.right ?? last.type) === 'punctuation' && !last.small) last.after = THIN;
  while (out.at(-1)?.weak || out.at(-1)?.type === 'break') out.pop();
  return out;
}

const space = (width: number) => (width ? `<mspace width="${em(width)}"></mspace>` : '');

const write = (item: Item): string[] =>
  item.operator !== undefined
    ? [`<mo lspace="${em(item.before)}" rspace="${em(item.after)}"${item.operator}>${item.html}</mo>`]
    : [space(item.before), item.html, space(item.after)].filter(Boolean);

/** Splits a line at its `&`s. The columns align right, left, right, left, …, so
    an operator that starts a left column needs its space on both sides. */
function columns(line: Item[]): string[][] {
  const cells: Item[][] = [[]];
  for (const item of line) {
    if (item.type === 'align') cells.push([]);
    else cells.at(-1)!.push(item);
  }
  cells.forEach((cell, i) => {
    const first = cell[0];
    if (i % 2 && first && !first.small) {
      if (first.type === 'relation') first.before = THICK;
      if (first.type === 'binary') first.before = MEDIUM;
    }
  });
  return cells.map((cell) => cell.flatMap(write));
}

const row = (cells: string[]) => `<mtr>${cells.join('')}</mtr>`;

/** The elements for a run of items: one line, or a table when it has line breaks. */
function layout(items: Item[], style: Style, closed = false): string[] {
  const all = arrange(items, closed);
  if (!all.some((item) => item.type === 'break')) return all.filter((item) => item.type !== 'align').flatMap(write);
  const lines: Item[][] = [[]];
  for (const item of all) {
    if (item.type === 'break') lines.push([]);
    else lines.at(-1)!.push(item);
  }
  const cells = lines.map(columns);
  // A table shrinks what is in it, so each cell asks for its size back.
  const cell = (parts: string[]) =>
    `<mtd><mstyle displaystyle="${style.size === BLOCK}" scriptlevel="${Math.max(0, style.size - INLINE)}">${parts.join('')}</mstyle></mtd>`;
  return [`<mtable class="math-lines${cells.some((line) => line.length > 1) ? ' math-aligned' : ''}">${
    cells.map((line) => row(line.map(cell))).join('')}</mtable>`];
}

const group = (parts: string[]) => (parts.length === 1 ? parts[0]! : `<mrow>${parts.join('')}</mrow>`);

/** One element with everything in the node. */
const element = (node: Node, style: Style) => group(layout(node.draw(style), style));

/** One item with everything in the node, so it can carry scripts or an accent. */
function single(node: Node, style: Style): Item {
  const all = node.draw(style);
  const items = all.filter((item) => item.type !== 'space');
  return items.length === 1 ? items[0]! : box(group(layout(all, style)), style);
}

const bare = (item: Item) => group(write({ ...item, before: 0, after: 0 }));

// ——— The pieces of a formula ———

const arrow = /[\u2190-\u21ff\u27f0-\u27ff\u2900-\u297f\u2b00-\u2b4f]/;
const integral = /[\u222b-\u2233\u2a0b-\u2a1c]/;
const isBracket = (item: Item | undefined): item is Item =>
  item?.operator !== undefined && ['opening', 'closing', 'fence'].includes(item.type);

const nothing: Node = { draw: () => [] };
const typedSpace: Node = { draw: () => [{ type: 'space', html: '', before: 0, after: 0 }] };
const blank = (width: number, weak = false): Node => ({ draw: () => [gap(width, weak)] });

const sequence = (nodes: Node[]): Node =>
  nodes.length === 1 ? nodes[0]! : { draw: (style) => nodes.flatMap((node) => node.draw(style)) };

const glyph = (text: string): Node => ({
  value: text,
  draw(style) {
    const type = classOf(text);
    if (type === 'normal' || type === 'unary') {
      const look = variable(text, style);
      return [box(`<mi${look.upright ? ' mathvariant="normal"' : ''}>${escapeHtml(look.text)}</mi>`, style, type)];
    }
    const item = operator(style.alphabet === 'double' ? word(text, style) : text, type, style);
    if (type === 'large') {
      item.operator = ' largeop="true" movablelimits="false"';
      if (!integral.test(text)) item.limits = 'block';
    } else if (type === 'relation') {
      item.limits = 'always';
      if (arrow.test(text)) item.operator = ' stretchy="false"';
    } else if (isBracket(item)) {
      item.operator = ' stretchy="false"';
    }
    return [item];
  },
});

const number = (text: string): Node => ({
  value: Number(text),
  draw: (style) => [box(`<mn>${word(text, style)}</mn>`, style)],
});

const quoted = (text: string): Node => ({
  value: text,
  draw(style) {
    // MathML drops the spaces at the ends of a text.
    const shown = word(text, style).replace(/^ +| +$/g, (spaces) => '\u00a0'.repeat(spaces.length));
    return text ? [{ ...box(`<mtext>${escapeHtml(shown)}</mtext>`, style), worded: text.length > 1 }] : [];
  },
});

const named = (text: string, limits: boolean): Node => ({
  value: text,
  draw: (style) => [{
    ...box(`<mi${text.length === 1 ? ' mathvariant="normal"' : ''}>${escapeHtml(word(text, style))}</mi>`, style, 'large'),
    limits: limits ? 'block' : undefined,
  }],
});

const stretched = (text: string) => `<mo lspace="0" rspace="0" stretchy="true">${escapeHtml(text)}</mo>`;

const fenced = (open: string, inside: string, close: string, style: Style): Item => ({
  ...box(`<mrow>${open && stretched(open)}${inside}${close && stretched(close)}</mrow>`, style),
  left: open ? 'opening' : undefined,
  right: close ? 'closing' : undefined,
});

/** Grows the brackets at both ends of the body to its height, and any `mid(…)` in it. */
const leftRight = (body: Node): Node => ({
  draw(style) {
    const items = body.draw(style);
    while (items[0]?.type === 'space') items.shift();
    while (items.at(-1)?.type === 'space') items.pop();
    const open = isBracket(items[0]) ? items.shift() : undefined;
    const close = isBracket(items.at(-1)) ? items.pop() : undefined;
    // Chromium leaves room for the widest bracket next to one that can stretch,
    // so brackets around plain letters don't.
    const flat = items.every((item) => !/<m(?:frac|su|under|over|root|sqrt|table|multi|style)/.test(item.html) && !item.operator?.includes('largeop'));
    // Math fonts have no bar between one letter's height and this, and WebKit takes the shorter one.
    const tall = style.size === BLOCK && items.some((item) => item.html.startsWith('<mfrac'));
    for (const item of [open, close, ...items]) {
      if (!item || !(item.mid || item === open || item === close)) continue;
      item.operator = ` stretchy="${!flat}"${tall && /[|‖]/.test(item.html) ? ' minsize="2.4em"' : ''}`;
    }
    // Brackets around a line break are split over the lines, not around them.
    if (items.some((item) => item.type === 'break' || item.type === 'align')) {
      return [...(open ? [{ ...open, type: 'opening' as const }] : []), ...items, ...(close ? [{ ...close, type: 'closing' as const }] : [])];
    }
    const grow = (item: Item | undefined) => (item ? bare(item) : '');
    return [{
      ...box(`<mrow>${grow(open)}${layout(items, style, !!close).join('')}${grow(close)}</mrow>`, style),
      left: open && 'opening',
      right: close && 'closing',
    }];
  },
});

const bracketed = (open: string, body: Node, close: string): Node => ({
  ...leftRight(sequence([glyph(open), body, glyph(close)])),
  inside: { open, body, close },
});

/** Takes the parentheses off `(a + b)/2` and `x_(i + 1)`. Other brackets stay. */
const unwrapped = (node: Node) => (node.inside?.open === '(' && node.inside.close === ')' ? node.inside.body : node);

const smaller = (style: Style): Style => ({ ...style, size: style.size < SCRIPT ? SCRIPT : TINY });
const inFraction = (style: Style): Style => ({ ...style, size: Math.min(TINY, style.size + 1) });

function attach(base: Node, parts: Scripts): Node {
  // More scripts on something with scripts fill its empty corners first.
  if (base.scripts) {
    const inner = { ...base.scripts.parts }, left: Scripts = {};
    for (const key of Object.keys(parts) as (keyof Scripts)[]) (inner[key] ? left : inner)[key] = parts[key];
    const filled = attach(base.scripts.base, inner);
    if (!Object.keys(left).length) return filled;
    base = { draw: filled.draw };
  }
  return {
    scripts: { base, parts },
    draw(style) {
      const item = single(base, style);
      const limits = item.limits === 'always' || (item.limits === 'block' && style.size === BLOCK);
      const script = (...nodes: (Node | undefined)[]) => {
        const used = nodes.filter((node) => node !== undefined);
        return used.length ? element(sequence(used), smaller(style)) : undefined;
      };
      // Without limits, a script meant for above or below goes to the right
      // corner, unless that one is taken.
      const over = limits || !!parts.tr, under = limits || !!parts.br;
      const top = over ? script(parts.t) : undefined;
      const bottom = under ? script(parts.b) : undefined;
      const upper = script(parts.primes, over ? parts.tr : parts.t);
      const lower = script(under ? parts.br : parts.b);
      const before = [script(parts.bl), script(parts.tl)];
      const none = '<mrow></mrow>';

      let html = bare(item);
      if (before[0] || before[1]) {
        html = `<mmultiscripts>${html}${lower ?? none}${upper ?? none}<mprescripts></mprescripts>${before[0] ?? none}${before[1] ?? none}</mmultiscripts>`;
      } else if (upper || lower) {
        const tag = upper && lower ? 'msubsup' : upper ? 'msup' : 'msub';
        html = `<${tag}>${html}${lower ?? ''}${upper ?? ''}</${tag}>`;
      }
      if (top || bottom) {
        const tag = top && bottom ? 'munderover' : top ? 'mover' : 'munder';
        html = `<${tag}>${html}${bottom ?? ''}${top ?? ''}</${tag}>`;
      }
      return [box(html, style, item.type as MathClass)];
    },
  };
}

const primes = (count: number): Node => glyph(['′', '″', '‴', '⁗'][count - 1] ?? '′'.repeat(count));

const fraction = (top: Node, bottom: Node, attributes = ''): Node => ({
  draw(style) {
    const inner = inFraction(style);
    return [box(`<mfrac${attributes}>${element(top, inner)}${element(bottom, inner)}</mfrac>`, style)];
  },
});

const root = (body: Node, index?: Node): Node => ({
  draw: (style) => [box(index
    ? `<mroot>${element(body, style)}${element(index, { ...style, size: TINY })}</mroot>`
    : `<msqrt>${layout(body.draw(style), style).join('')}</msqrt>`, style)],
});

/** A mark above or below the body, as wide as the body, and a note past it. */
const mark = (body: Node, char: string, above: boolean, note?: Node): Node => ({
  draw(style) {
    const tag = above ? 'mover' : 'munder';
    const html = `<${tag} accent${above ? '' : 'under'}="true">${element(body, style)}${stretched(char)}</${tag}>`;
    return [box(note ? `<${tag}>${html}${element(note, smaller(style))}</${tag}>` : html, style)];
  },
});

function table(kind: string, rows: Node[][], open: string, close: string, lines: { vline: number[]; hline: number[] } = { vline: [], hline: [] }): Node {
  return {
    draw(style) {
      const inner = inFraction(style);
      const width = Math.max(0, ...rows.map((cells) => cells.length));
      const cells = rows.map((nodes) => nodes.map((node) => columns(arrange(node.draw(inner), false).filter((item) => item.type !== 'break'))));
      // `&` inside a cell makes columns of its own, as many in every row.
      const parts = Array.from({ length: width }, (_, i) => Math.max(...cells.map((line) => line[i]?.length ?? 1)));
      // A few signs can ask for millions of empty cells.
      if (rows.length * parts.reduce((sum, n) => sum + n, 0) > 10_000) throw new Error('the matrix is too large');
      const at = (offsets: number[], count: number, i: number) => offsets.some((n) => (n < 0 ? n + count : n) === i);
      const html = cells.map((line, r) => row(parts.flatMap((count, c) => Array.from({ length: count }, (_, i) => {
        const names = [
          count > 1 && (i % 2 ? 'math-left' : 'math-right'),
          i > 0 && 'math-joined',
          i === 0 && c > 0 && at(lines.vline, width, c) && 'math-vline',
          r > 0 && at(lines.hline, rows.length, r) && 'math-hline',
        ].filter(Boolean).join(' ');
        return `<mtd${names && ` class="${names}"`}>${line[c]?.[i]?.join('') ?? ''}</mtd>`;
      }))));
      return [fenced(open, `<mtable class="${kind}">${html.join('')}</mtable>`, close, style)];
    },
  };
}

/** Draws a node with some of the style changed. */
const restyled = (change: Partial<Style>) => (args: Args): Node => {
  const body = argument(args);
  return { draw: (style) => body.draw({ ...style, ...change }) };
};

const resized = (size: number) => (args: Args): Node => {
  const body = argument(args);
  return {
    draw(style) {
      const item = single(body, { ...style, size });
      return [{ ...box(`<mstyle displaystyle="${size === BLOCK}" scriptlevel="${Math.max(0, size - INLINE)}">${bare(item)}</mstyle>`, style, item.type as MathClass), limits: item.limits }];
    },
  };
};

const relimited = (limits: Item['limits']) => (args: Args): Node => {
  const body = argument(args);
  const kind = limits && args.named.inline?.value === false ? 'block' : limits;
  return { draw: (style) => [{ ...single(body, style), limits: kind }] };
};

/** The argument at `index`, when the function takes no more than `most`. */
function argument({ all }: Args, what = 'body', index = 0, most = index + 1): Node {
  if (all.length > most) throw new Error('unexpected argument');
  if (!all[index]) throw new Error(`missing argument: ${what}`);
  return all[index];
}

const joined = (nodes: Node[]) => sequence(nodes.flatMap((node, i) => (i ? [glyph(','), node] : [node])));

const pairs = new Map(Array.from(['()', '⟮⟯', '⦇⦈', '⦅⦆', '⦓⦔', '⦕⦖', '{}', '⦃⦄', '[]', '⦍⦐', '⦏⦎', '⟦⟧', '⦋⦌', '❲❳', '⟬⟭',
  '⦗⦘', '⟅⟆', '⎰⎱', '⎱⎰', '⧘⧙', '⧚⧛', '⟨⟩', '⧼⧽', '⦑⦒', '⦉⦊', '⟪⟫', '⌜⌝', '⌞⌟', '⌈⌉', '⌊⌋', '||', '‖‖', '⦀⦀', '⦙⦙', '⦚⦚'],
([open, close]) => [open!, close!]));

/** The brackets for `delim: …`: one names its own partner, `#none` leaves them out. */
function delimiters(value: Value | undefined, usual: string): [string, string] {
  if (value === undefined) return [usual, pairs.get(usual)!];
  if (value === null || value === '') return ['', ''];
  if (Array.isArray(value)) return [String(value[0] ?? ''), String(value[1] ?? '')];
  const open = String(value);
  const partner = pairs.get(open) ?? Array.from(pairs).find(([, close]) => close === open)?.[0];
  if (!partner) throw new Error(`invalid delimiter: "${open}"`);
  return [open, partner];
}

// What an accent is written as, and the mark browsers draw for it.
const accents = new Map(Object.entries({
  '`': '`', '´': '´', '^': '^', 'ˆ': '^', '~': '~', '∼': '~', '˜': '~', '¯': '¯', '-': '¯', '–': '¯', '‾': '¯', '−': '¯',
  '˘': '˘', '.': '˙', '˙': '˙', '⋅': '˙', '¨': '¨', '\u20db': '\u20db', '\u20dc': '\u20dc', '∘': '˚', '○': '˚', '˝': '˝', 'ˇ': 'ˇ',
  '←': '←', '→': '→', '⟶': '→', '↔': '↔', '⟷': '↔', '↼': '↼', '⇀': '⇀',
}));

/** The one character a node stands for, without the mark that picks its form. */
const plain = (node: Node): string => (typeof node.value === 'string' ? node.value.replace(/[\ufe00-\ufe0f]$/, '') : '');

// The characters browsers place best over one letter, and stretch best over more.
const narrow: Record<string, string> = { '^': 'ˆ', '~': '˜' };
const wide: Record<string, string> = { '^': '\u0302' };

const accented = (body: Node, char: string, dotless = true): Node => ({
  draw(style) {
    const item = single(body, style);
    let under = bare(item);
    if (dotless) under = under.replace(/^(<mi[^>]*>)([ij])(?=<\/mi>$)/, (_, open: string, letter: string) => open + (letter === 'i' ? 'ı' : 'ȷ'));
    const mark = /^<mi[^>]*>[^][\ufe00-\ufe0f]?<\/mi>$/u.test(under) ? `<mo lspace="0" rspace="0" stretchy="false">${narrow[char] ?? char}</mo>` : stretched(wide[char] ?? char);
    return [box(`<mover accent="true">${under}${mark}</mover>`, style, item.type as MathClass)];
  },
});

/** A formula with lines drawn around or through it by the stylesheet. */
const lined = (body: Node, classes: string): Node => ({
  draw: (style) => [box(`<mrow class="${classes}">${layout(body.draw(style), style).join('')}</mrow>`, style)],
});

const aligned = (kind: string, align: Node | undefined): string =>
  align?.value === 'left' || align?.value === 'right' ? `${kind} math-${align.value}` : kind;

const numbers = (value: Value | undefined): number[] =>
  (Array.isArray(value) ? value : [value]).filter((n) => typeof n === 'number');

const brace = (char: string, above: boolean) => (args: Args): Node => mark(argument(args, 'body', 0, 2), char, above, args.all[1]);

const around = (open: string, close: string) => (args: Args): Node => bracketed(open, argument(args), close);

const functions: Record<string, (args: Args) => Node> = {
  frac(args) {
    const top = argument(args, 'num', 0, 2), bottom = argument(args, 'denom', 1);
    const style = args.named.style?.value ?? 'vertical';
    return style === 'vertical' ? fraction(top, bottom) : sequence([top, glyph('/'), bottom]);
  },
  binom(args) {
    const top = argument(args, 'upper', 0, Infinity);
    argument(args, 'lower', 1, Infinity);
    const body = fraction(top, joined(args.all.slice(1)), ' linethickness="0"');
    return { draw: (style) => [fenced('(', element(body, style), ')', style)] };
  },
  sqrt: (args) => root(argument(args, 'radicand')),
  root: (args) => root(argument(args, 'radicand', 1), args.all[0]),
  vec: ({ all, named }) =>
    table(aligned('math-cells', named.align), all.map((cell) => [cell]), ...delimiters(named.delim?.value, '(')),
  mat({ rows, named }) {
    const augment = named.augment?.value;
    const lines = augment && typeof augment === 'object' && !Array.isArray(augment)
      ? { vline: numbers(augment.vline), hline: numbers(augment.hline) }
      : { vline: numbers(augment), hline: [] };
    return table(aligned('math-cells', named.align), rows, ...delimiters(named.delim?.value, '('), lines);
  },
  cases({ all, named }) {
    const [open, close] = delimiters(named.delim?.value, '{');
    const reverse = named.reverse?.value === true;
    return table('math-cells math-left', all.map((cell) => [cell]), reverse ? '' : open, reverse ? close : '');
  },
  attach(args) {
    const { t, b, tl, bl, tr, br } = args.named;
    return attach(argument(args, 'base'), Object.fromEntries(Object.entries({ t, b, tl, bl, tr, br }).filter(([, node]) => node)));
  },
  scripts: relimited(undefined),
  limits: relimited('always'),
  primes: (args) => primes(Math.min(100, Number(argument(args, 'count').value) || 1)),
  stretch(args) {
    const body = argument(args);
    return {
      draw(style) {
        const item = single(body, style);
        return [item.operator === undefined ? item : { ...item, operator: ' stretchy="true"' }];
      },
    };
  },
  lr(args) {
    argument(args, 'body', 0, Infinity);
    const body = joined(args.all);
    return body.inside ? body : leftRight(body);
  },
  mid(args) {
    const body = argument(args);
    return { draw: (style) => body.draw(style).map((item) => ({ ...item, type: 'relation', mid: item.operator !== undefined })) };
  },
  abs: around('|', '|'),
  norm: around('‖', '‖'),
  round: around('⌊', '⌉'),
  accent(args) {
    const body = argument(args, 'base', 0, 2), char = argument(args, 'accent', 1);
    const found = accents.get(plain(char));
    if (!found) throw new Error('unknown accent');
    return accented(body, found, args.named.dotless?.value !== false);
  },
  overline: (args) => lined(argument(args), 'math-over'),
  underline: (args) => lined(argument(args), 'math-under'),
  overbrace: brace('⏞', true),
  underbrace: brace('⏟', false),
  overbracket: brace('⎴', true),
  underbracket: brace('⎵', false),
  overparen: brace('⏜', true),
  underparen: brace('⏝', false),
  overshell: brace('⏠', true),
  undershell: brace('⏡', false),
  cancel(args) {
    const body = argument(args), { named } = args;
    return lined(body, named.cross?.value === true ? 'math-strike-up math-strike-down' : `math-strike-${named.inverted?.value === true ? 'down' : 'up'}`);
  },
  op(args) {
    const body = argument(args, 'text'), { limits } = args.named;
    if (typeof body.value === 'string') return named(body.value, limits?.value === true);
    return { draw: (style) => [{ ...single(body, { ...style, italic: false }), type: 'large', limits: limits?.value === true ? 'block' : undefined }] };
  },
  class(args) {
    const type = argument(args, 'class', 0, 2).value as MathClass, body = argument(args, 'body', 1);
    const limits = type === 'large' ? 'block' : type === 'relation' ? 'always' : undefined;
    return { draw: (style) => [{ ...single(body, style), type, left: undefined, right: undefined, limits }] };
  },
  text: (args) => argument(args),
  h: (args) => blank(Number(argument(args, 'amount').value) || 0),
  bold: restyled({ bold: true }),
  italic: restyled({ italic: true }),
  upright: restyled({ italic: false }),
  serif: restyled({ alphabet: undefined }),
  sans: restyled({ alphabet: 'sans' }),
  cal: restyled({ alphabet: 'script' }),
  scr: restyled({ alphabet: 'round-script' }),
  frak: restyled({ alphabet: 'fraktur' }),
  mono: restyled({ alphabet: 'mono' }),
  bb: restyled({ alphabet: 'double' }),
  display: resized(BLOCK),
  inline: resized(INLINE),
  script: resized(SCRIPT),
  sscript: resized(TINY),
};

const operators = new Set(('arccos arcsin arctan arg cos cosh cot coth csc csch ctg deg det dim exp gcd lcm hom id im inf ker lg lim liminf ' +
  'limsup ln log max min mod Pr sec sech sin sinc sinh sup tan tanh tg tr').split(' '));
const withLimits = new Set(['det', 'gcd', 'lcm', 'inf', 'lim', 'liminf', 'limsup', 'max', 'min', 'Pr', 'sup']);
const gaps: Record<string, number> = { thin: THIN, med: MEDIUM, thick: THICK, quad: 1, wide: 2 };

const differential = (letter: string): Node =>
  sequence([blank(THIN, true), { draw: (style) => [{ ...glyph(letter).draw({ ...style, italic: false })[0]!, type: 'unary' }] }]);

// ——— Names ———

let symbols: Map<string, [modifiers: string[], char: string][]> | undefined;

function readSymbols(): NonNullable<typeof symbols> {
  const all: typeof symbols = new Map();
  for (const line of symbolList.split('\n')) {
    if (!line || line.startsWith('//')) continue;
    const [name, ...parts] = line.split(' ');
    const variants: [string[], string][] = [];
    for (let i = 0; i < parts.length; i++) {
      const modifiers = /^\.[a-z]/i.test(parts[i]!) ? parts[i++]!.slice(1).split('.') : [];
      const char = parts[i]!
        .replace(/\\u\{(\w+)\}/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
        .replace('\\vs{text}', '\ufe0e')
        .replace('\\vs{1}', '\ufe00');
      variants.push([modifiers, char]);
    }
    all.set(name!, variants);
  }
  return all;
}

/** The symbol for `arrow.r.long`. The order of the modifiers doesn't matter, and
    a name with missing ones means its simplest variant that has the rest. */
function findSymbol([name, ...modifiers]: string[]): string {
  const variants = (symbols ??= readSymbols()).get(name!);
  if (!variants) throw new Error(`unknown variable: ${name}`);
  const fitting = variants.filter(([has]) => modifiers.every((modifier) => has.includes(modifier)));
  if (!fitting.length) throw new Error(`unknown symbol modifier: ${modifiers.join('.')}`);
  return fitting.reduce((best, next) => (next[0].length < best[0].length ? next : best))[1];
}

function nameNode(path: string[]): Node {
  const name = path[0]!;
  if (path.length === 1) {
    if (operators.has(name)) return named(name.replace(/^lim(?=inf|sup)/, 'lim\u2009'), withLimits.has(name));
    if (name in gaps) return blank(gaps[name]!);
    if (name === 'dif' || name === 'Dif') return differential(name[0]!);
    if (Object.hasOwn(functions, name)) throw new Error(`${name} needs arguments: ${name}(…)`);
  }
  return glyph(findSymbol(path));
}

/** Calls a function, an accent such as `hat`, or a bracket such as `floor`.
    Anything else with parentheses after it is just shown that way. */
function callNode(path: string[], args: Args): Node {
  if (path.length === 1 && Object.hasOwn(functions, path[0]!)) return functions[path[0]!]!(args);
  const callee = nameNode(path);
  const char = plain(callee);
  if (!operators.has(path[0]!)) {
    if (accents.has(char)) return accented(argument(args, 'base'), accents.get(char)!, args.named.dotless?.value !== false);
    if (pairs.has(char)) return bracketed(char, argument(args), pairs.get(char)!);
  }
  const body = sequence(args.rows.flatMap((cells, i) => (i ? [glyph(';'), joined(cells)] : [joined(cells)])));
  return sequence([callee, bracketed('(', body, ')')]);
}

// ——— Reading ———

type Kind = 'end' | 'code' | 'name' | 'text' | 'number' | 'sign' | 'string' | 'primes' | 'root' | 'break' | 'align'
  | 'slash' | 'sub' | 'sup' | 'bang' | 'comma' | 'semicolon' | 'open' | 'close';

interface Token {
  kind: Kind;
  text: string;
  start: number;
  /** Whether a space or a comment comes before it. */
  spaced: boolean;
}

const shorthands: Record<string, string> = {
  '...': '…', '-': '−', '*': '∗', '~': '∼', '!=': '≠', ':=': '≔', '::=': '⩴', '=:': '≕', '<<': '≪', '<<<': '⋘', '>>': '≫', '>>>': '⋙',
  '<=': '≤', '>=': '≥', '->': '→', '-->': '⟶', '|->': '↦', '>->': '↣', '->>': '↠', '<-': '←', '<--': '⟵', '<-<': '↢', '<<-': '↞',
  '<->': '↔', '<-->': '⟷', '~>': '⇝', '~~>': '⟿', '<~': '⇜', '<~~': '⬳', '=>': '⇒', '|=>': '⤇', '==>': '⟹', '<==': '⟸', '<=>': '⇔',
  '<==>': '⟺', '||': '‖',
};
const longestFirst = Object.keys(shorthands).sort((a, b) => b.length - a.length)
  .map((text) => text.replace(/[.*|]/g, '\\$&')).join('|');

const marks: Record<string, Kind> = {
  '&': 'align', '/': 'slash', '_': 'sub', '^': 'sup', '!': 'bang', ',': 'comma', ';': 'semicolon', '#': 'code', '√': 'root', '∛': 'root', '∜': 'root',
};

// What can come next, tried in this order.
const lexer = new RegExp([
  '(?<skip>\\s+|//[^\\n]*|/\\*[^]*?(?:\\*/|$))',
  '(?<unicode>\\\\u\\{(?<hex>[0-9a-fA-F]+)\\})',
  '(?<break>\\\\(?=\\s|$))',
  '\\\\(?<escape>[^])',
  '"(?<string>(?:\\\\[^]|[^"\\\\])*)"',
  "(?<primes>'+)",
  '(?<open>\\[\\|)|(?<close>\\|\\])',
  `(?<shorthand>${longestFirst})`,
  '(?<number>\\p{N}+(?:\\.\\p{N}+)?)',
  '(?<name>(?!_)\\p{ID_Start}(?:(?!_)\\p{ID_Continue})+(?:\\.(?!_)\\p{ID_Start}(?:(?!_)\\p{ID_Continue})*)*)',
].join('|'), 'uy');

const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const unescaped = (text: string) =>
  text.replace(/\\(?:u\{([0-9a-fA-F]+)\}|([^]))/g, (_, hex: string | undefined, char: string) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : ({ n: '\n', t: '\t', r: '\r' })[char] ?? char);

class Reader {
  private at = 0;
  private token!: Token;

  constructor(private readonly source: string) {}

  read(): Node {
    this.next();
    return this.run('end');
  }

  private next(): void {
    let spaced = false;
    for (;;) {
      const start = this.at;
      const token = (kind: Kind, text: string, length: number) => {
        this.at = start + length;
        this.token = { kind, text, start, spaced };
      };
      if (start >= this.source.length) return token('end', '', 0);
      lexer.lastIndex = start;
      const match = lexer.exec(this.source);
      const length = match?.[0].length ?? 0;
      const found = match?.groups;
      if (found?.skip) {
        this.at += length;
        spaced = true;
        continue;
      }
      if (found?.hex) return token('string', String.fromCodePoint(parseInt(found.hex, 16)), length);
      if (found?.break) return token('break', '\\', length);
      if (found?.escape) return token('text', found.escape, length);
      if (found?.string !== undefined) return token('string', unescaped(found.string), length);
      if (found?.primes) return token('primes', found.primes, length);
      if (found?.open) return token('open', '⟦', length);
      if (found?.close) return token('close', '⟧', length);
      if (found?.shorthand) return token('sign', shorthands[found.shorthand]!, length);
      if (found?.number) return token('number', found.number, length);
      // A letter with combining marks is one letter, not a name.
      const { segment } = letters.segment(this.source.slice(start, start + 40))[Symbol.iterator]().next().value!;
      if (found?.name && segment.length < length) return token('name', found.name, length);
      if (segment === '"') throw new Error('unclosed string');
      const type = classOf(segment);
      return token(marks[segment] ?? (type === 'opening' ? 'open' : type === 'closing' ? 'close' : 'text'), segment, segment.length);
    }
  }

  /** Everything up to one of the given kinds. Only a `)` ends arguments. */
  private run(...ends: Kind[]): Node {
    const inArguments = ends.includes('comma');
    const nodes: Node[] = [];
    while (this.token.kind !== 'end' && !(ends.includes(this.token.kind) && (!inArguments || this.token.kind !== 'close' || this.token.text === ')'))) {
      if (this.token.spaced && nodes.length) nodes.push(typedSpace);
      nodes.push(this.expression());
    }
    return sequence(nodes);
  }

  /** One thing with its scripts and fractions. `least` is how tightly an
      operator must bind to belong to it, and `ends` are scripts that don't. */
  private expression(least = 0, ends: Kind[] = []): Node {
    const { kind, text } = this.token;
    const opens = () => this.token.kind === 'open' && !this.token.spaced && least <= 2;
    let node: Node;
    // `f(x)` stays together, so that f(x)/2 is all of it over two.
    let holds = false;
    if (kind === 'code') {
      node = this.code();
    } else if (kind === 'open') {
      node = this.brackets();
    } else if (kind === 'root') {
      this.next();
      node = root(unwrapped(this.expression(2)), text === '√' ? undefined : number(text === '∛' ? '3' : '4'));
    } else if (kind === 'name') {
      this.next();
      const path = text.split('.');
      if (opens() && this.token.text === '(') {
        node = callNode(path, this.arguments());
      } else {
        node = nameNode(path);
        holds = true;
      }
    } else if (kind === 'end' || kind === 'slash' || kind === 'sub' || kind === 'sup') {
      throw new Error(kind === 'end' ? 'expected expression' : `unexpected ${text}`);
    } else {
      this.next();
      holds = kind === 'string' || kind === 'primes' || (kind === 'text' && /^\p{L}/u.test(text));
      if (kind === 'string') node = quoted(text);
      else if (kind === 'number') node = number(text);
      else if (kind === 'primes') node = primes(text.length);
      else if (kind === 'align' || kind === 'break') node = { draw: () => [{ type: kind, html: '', before: 0, after: 0 }] };
      else node = glyph(text);
    }
    if (holds && opens()) node = sequence([node, this.brackets()]);

    for (;;) {
      const { kind, text, spaced } = this.token;
      if (ends.includes(kind)) return node;
      if (kind === 'slash' && least <= 1) {
        this.next();
        node = fraction(unwrapped(node), unwrapped(this.expression(2)));
      } else if (kind === 'bang' && !spaced) {
        this.next();
        node = sequence([node, glyph('!')]);
      } else if (kind === 'sub' || kind === 'sup' || (kind === 'primes' && !spaced)) {
        if (least > 2) return node;
        // One of each can follow: x_1^2 has both on the x.
        let more: Kind[] = (['sub', 'sup'] as const).filter((other) => other !== kind);
        const parts: Scripts = {};
        this.next();
        if (kind === 'primes') parts.primes = primes(text.length);
        else parts[kind === 'sub' ? 'b' : 't'] = unwrapped(this.expression(2, more));
        while (more.includes(this.token.kind) && !(kind === 'primes' && ends.includes(this.token.kind))) {
          const next = this.token.kind;
          more = more.filter((other) => other !== next);
          this.next();
          parts[next === 'sub' ? 'b' : 't'] = unwrapped(this.expression(2, more));
        }
        node = attach(node, parts);
      } else {
        return node;
      }
    }
  }

  /** `(…)`, `[…)` and so on. Without a closing bracket it is an ordinary sign. */
  private brackets(): Node {
    const open = this.token.text;
    this.next();
    const body = this.run('close');
    if (this.token.kind !== 'close') return sequence([glyph(open), body]);
    const close = this.token.text;
    this.next();
    return bracketed(open, body, close);
  }

  private arguments(): Args {
    const args: Args = { rows: [[]], all: [], named: {} };
    this.next();
    while (!(this.token.kind === 'close' && this.token.text === ')')) {
      if (this.token.kind === 'end') throw new Error('unclosed delimiter');
      const name = /^[\p{ID_Start}_][\p{ID_Continue}-]*(?=:(?!=|:=))/u.exec(this.source.slice(this.token.start))?.[0];
      if (name) {
        this.at = this.token.start + name.length + 1;
        this.next();
      }
      const value = this.run('comma', 'semicolon', 'close');
      if (name) {
        args.named[name] = value;
      } else {
        args.rows.at(-1)!.push(value);
        args.all.push(value);
      }
      const { kind } = this.token;
      if (kind === 'comma' || kind === 'semicolon') this.next();
      if (kind === 'semicolon') args.rows.push([]);
    }
    this.next();
    while (args.rows.length > 1 && !args.rows.at(-1)!.length) args.rows.pop();
    return args;
  }

  /** The little of Typst's code that options need: `#true`, `#2`, `#("[", "]")`, `#h(1em)`. */
  private code(): Node {
    const node = this.codeValue();
    this.next();
    return node;
  }

  private take(pattern: RegExp): string | undefined {
    const found = new RegExp(pattern.source, 'uy');
    found.lastIndex = this.at;
    const text = found.exec(this.source)?.[0];
    if (text !== undefined) this.at += text.length;
    return text;
  }

  private codeValue(): Node {
    const size = this.take(/-?(?:\d+\.?\d*|\.\d+)(?:em|pt|mm|cm|in|%|deg|fr)?/);
    if (size) {
      const value = parseFloat(size);
      // Lengths become em, at Typst's usual 11pt.
      const scale = { pt: 1 / 11, mm: 72 / 25.4 / 11, cm: 72 / 2.54 / 11, in: 72 / 11 }[/[a-z]+$/.exec(size)?.[0] ?? ''] ?? 1;
      return { ...number(size), value: value * scale };
    }
    const text = this.take(/"(?:\\[^]|[^"\\])*"/);
    if (text) return quoted(unescaped(text.slice(1, -1)));
    if (this.take(/\(\s*/)) return this.codeList();
    const path = this.take(/[\p{ID_Start}_][\p{ID_Continue}-]*(?:\.[\p{ID_Start}_][\p{ID_Continue}-]*)*/u)?.split('.');
    if (!path) throw new Error('only math works here, not Typst code');
    const name = path.join('.');
    if (name === 'true' || name === 'false') return { ...nothing, value: name === 'true' };
    if (name === 'none' || name === 'auto') return { ...nothing, value: name === 'none' ? null : undefined };
    if (['left', 'center', 'right'].includes(name)) return { ...nothing, value: name };
    if (path[0] === 'sym' || path[0] === 'math') return nameNode(path.slice(1));
    if (name === 'h' && this.take(/\(\s*/)) return blank(numbers((this.codeList().value as Value[] | number))[0] ?? 0);
    throw new Error(`only math works here, not Typst code: #${name}`);
  }

  /** The rest of `(1, 2)`, `(vline: 1)`, or a value in plain parentheses. */
  private codeList(): Node {
    const list: Value[] = [], fields: Record<string, Value> = {};
    let only: Node | undefined, commas = 0;
    while (!this.take(/\)/)) {
      const name = this.take(/[\p{ID_Start}_][\p{ID_Continue}-]*\s*:\s*/u);
      const node = this.codeValue();
      if (name) fields[name.replace(/\s*:\s*$/, '')] = node.value ?? null;
      else list.push(node.value ?? null);
      only ??= node;
      this.take(/\s+/);
      if (this.take(/,\s*/)) commas++;
      else if (!/^\)/.test(this.source.slice(this.at))) throw new Error('unclosed delimiter');
    }
    if (only && !commas && list.length) return only;
    return { ...nothing, value: Object.keys(fields).length ? fields : list };
  }
}

/** Typst math as MathML. Throws with the reason when Typst wouldn't take it either. */
export function renderTypst(source: string, block: boolean): string {
  const style: Style = { size: block ? BLOCK : INLINE };
  const html = layout(new Reader(source).read().draw(style), style).join('');
  return `<math${block ? ' display="block"' : ''}>${html}</math>`;
}
