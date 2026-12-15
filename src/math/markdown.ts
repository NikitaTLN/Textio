import type { MarkdownIt } from 'markdown-it';
import { escapeHtml } from '../formats/registry';

export type Syntax = 'typst' | 'latex';

/** Turns a formula into MathML, or throws with the reason it can't. */
type Draw = (source: string, block: boolean) => string;

const engines: Record<Syntax, () => Promise<Draw>> = {
  async typst() {
    const { renderTypst } = await import('./typst');
    return (source, block) => {
      // Typst reads \pi as the letters p and i, so this would be drawn as nonsense.
      if (/\\[a-z]{2}/i.test(source.replace(/"(?:\\[^]|[^"\\])*"/g, ''))) {
        throw new Error('this looks like LaTeX. Write it in Typst, or choose LaTeX for math in the settings');
      }
      return renderTypst(source, block);
    };
  },
  // MathML alone, which needs none of KaTeX's fonts or styles.
  async latex() {
    const { default: katex } = await import('katex');
    return (source, displayMode) => katex.renderToString(source, { displayMode, output: 'mathml' });
  },
};

/** Where the formula opened by `mark` ends. An escaped dollar doesn't end it,
    and in Typst neither does one in quotes. -1 when it has no end. */
function closing(text: string, from: number, mark: string, syntax: Syntax): number {
  const tokens = syntax === 'typst' ? /\\[^]|"(?:\\[^]|[^"\\])*"|\$+/g : /\\[^]|\$+/g;
  tokens.lastIndex = from;
  for (let found; (found = tokens.exec(text));) {
    if (found[0][0] === '$') return found[0].startsWith(mark) ? found.index : -1;
  }
  return -1;
}

/** Math in Markdown: `$x$` in a line, and `$$ x $$` as a block. Typst's own
    block form, `$ x $` with spaces inside, is a block too when Typst is used. */
export async function math(syntax: Syntax): Promise<(md: MarkdownIt) => void> {
  const draw = await engines[syntax]();

  const show = (source: string, mark: string, block: boolean): string => {
    try {
      return draw(source, block);
    } catch (error) {
      const reason = `Math: ${(error as Error).message}`;
      return `<span class="math-error" title="${escapeHtml(reason)}">${escapeHtml(mark + source + mark)}</span>`;
    }
  };
  const draws = (source: string): boolean => {
    try {
      return !!draw(source, true);
    } catch {
      return false;
    }
  };

  return (md) => {
    md.inline.ruler.after('escape', 'math', (state, silent) => {
      const { src, pos } = state;
      if (src[pos] !== '$') return false;
      const mark = src[pos + 1] === '$' ? '$$' : '$';
      const start = pos + mark.length;
      const end = closing(src, start, mark, syntax);
      const source = src.slice(start, end);
      if (end < 0 || !source.trim() || src[end + mark.length] === '$') return false;
      const before = src.slice(0, pos), after = src.slice(end + mark.length);
      const open = /^\s/.test(source), close = /\s$/.test(source);
      const block = mark === '$$' || (syntax === 'typst' && open && close);
      if (mark === '$') {
        // Dollars in prose: "$5 or $6", "5 $ and 6 $".
        // And a price before a formula: "$5 million ($x$ in the model)".
        if (/^\d/.test(after) || /^\d[\d.,]*(?:\s+\p{L}+)*\s+[([{]$/u.test(source) || (block ? /\d\s?$/.test(before) || /^\s\d/.test(after) : open || close)) return false;
      }
      // Dollars that could be prose count as math only when they read as math.
      const unsure = syntax === 'typst' && (mark === '$$'
        ? /^\s[\p{L}\s,.'’-]*$/u.test(source)
        : /^[\s{]/.test(source) || source.includes('`') || /^\p{L}/u.test(after));
      if (unsure && !draws(source)) return false;
      if (!silent) {
        const html = show(source, mark, block);
        state.push('math', '', 0).content = block ? `<span class="math">${html}</span>` : html;
      }
      state.pos = end + mark.length;
      return true;
    });

    md.block.ruler.before('fence', 'math_block', (state, startLine, endLine, silent) => {
      const line = (n: number) => state.src.slice(state.bMarks[n]! + state.tShift[n]!, state.eMarks[n]);
      const first = line(startLine);
      const mark = first.startsWith('$$') ? '$$' : '$';
      if (mark === '$' && !(syntax === 'typst' && /^\$(?:\s|$)/.test(first))) return false;
      let text = '', end = -1, next = startLine;
      for (; end < 0; next++) {
        if (next >= endLine) return false;
        // Out of the list item or quote, or past the paragraph.
        if (next > startLine && !state.isEmpty(next) && state.sCount[next]! < state.blkIndent) return false;
        if (mark === '$' && state.isEmpty(next)) return false;
        text += `${line(next)}\n`;
        if (line(next).includes('$')) end = closing(text, mark.length, mark, syntax);
      }
      const source = text.slice(mark.length, end);
      if (!source.trim() || text.slice(end + mark.length).trim()) return false;
      // "$ 5$" is no block in Typst either.
      if (mark === '$' && !/\s$/.test(source)) return false;
      if (silent) return true;
      state.push('math_block', '', 0).content = `<p class="math">${show(source, mark, true)}</p>\n`;
      state.line = next;
      return true;
    }, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });

    md.renderer.rules.math = md.renderer.rules.math_block = (tokens, i) => tokens[i]!.content;
  };
}
