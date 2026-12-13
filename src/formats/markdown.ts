import createMarkdownIt, { type MarkdownIt } from 'markdown-it';
import footnote from 'markdown-it-footnote';
import { escapeHtml, type Render } from './registry';

type Katex = typeof import('katex').default;

/** GFM task lists: `- [ ]` and `- [x]` become disabled checkboxes. */
function taskLists(md: MarkdownIt): void {
  md.core.ruler.after('inline', 'task-lists', (state) => {
    const tokens = state.tokens;
    for (let i = 2; i < tokens.length; i++) {
      const first = tokens[i]!.children?.[0];
      if (tokens[i - 1]!.type !== 'paragraph_open' || tokens[i - 2]!.type !== 'list_item_open') continue;
      const box = first?.type === 'text' ? /^\[([ xX])\] /.exec(first.content) : null;
      if (!first || !box) continue;
      first.content = first.content.slice(box[0].length);
      const input = new state.Token('html_inline', '', 0);
      input.content = `<input type="checkbox" disabled${box[1] === ' ' ? '' : ' checked'}> `;
      tokens[i]!.children!.unshift(input);
      tokens[i - 2]!.attrJoin('class', 'task');
    }
  });
}

/** `$…$` inline and `$$…$$` on lines of their own, rendered by KaTeX as MathML,
    which needs no fonts or stylesheet. */
function math(md: MarkdownIt, katex: Katex): void {
  const tex = (source: string, displayMode: boolean) =>
    katex.renderToString(source, { displayMode, output: 'mathml', throwOnError: false });

  md.inline.ruler.after('escape', 'math', (state, silent) => {
    const start = state.pos;
    if (state.src[start] !== '$' || /\s|\$/.test(state.src[start + 1] ?? ' ')) return false;
    let end = start;
    do end = state.src.indexOf('$', end + 1);
    while (end > 0 && state.src[end - 1] === '\\');
    if (end < 0 || /\s/.test(state.src[end - 1]!) || /\d/.test(state.src[end + 1] ?? '')) return false;
    if (!silent) state.push('math', '', 0).content = state.src.slice(start + 1, end);
    state.pos = end + 1;
    return true;
  });
  md.block.ruler.before('fence', 'math_block', (state, startLine, endLine, silent) => {
    const line = (n: number) => state.src.slice(state.bMarks[n]! + state.tShift[n]!, state.eMarks[n]);
    if (!line(startLine).startsWith('$$')) return false;
    let last = startLine;
    const oneLine = line(startLine).length > 4 && line(startLine).endsWith('$$');
    if (!oneLine) {
      do last++;
      while (last < endLine && !line(last).endsWith('$$'));
      if (last >= endLine) return false;
    }
    if (silent) return true;
    const lines = [];
    for (let n = startLine; n <= last; n++) lines.push(line(n));
    state.push('math_block', '', 0).content = lines.join('\n').slice(2, -2);
    state.line = last + 1;
    return true;
  });
  md.renderer.rules.math = (tokens, i) => tex(tokens[i]!.content, false);
  md.renderer.rules.math_block = (tokens, i) => `<p class="math">${tex(tokens[i]!.content, true)}</p>\n`;
}

function create(): MarkdownIt {
  const md = new createMarkdownIt({ html: true, linkify: true }).use(footnote).use(taskLists);
  const validateLink = md.validateLink;
  // The view can resolve file URLs after sanitization.
  md.validateLink = (url) => /^file:\/\//i.test(url) || validateLink(url);
  return md;
}
let plain: MarkdownIt | undefined;
let withMath: MarkdownIt | undefined;

export const render: Render = async (source, opts) => {
  let front = '';
  const matter = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(source);
  if (matter) {
    source = source.slice(matter[0].length);
    if (opts.frontMatter) front = `<pre class="front-matter">${escapeHtml(matter[0].trimEnd())}</pre>\n`;
  }
  if (opts.math) withMath ??= create().use(math, (await import('katex')).default);
  else plain ??= create();
  return front + (opts.math ? withMath! : plain!).render(source);
};
