import createMarkdownIt, { type MarkdownIt } from 'markdown-it';
import footnote from 'markdown-it-footnote';
import { obsidian } from './obsidian';
import { escapeHtml, type Render, type RenderOptions } from './registry';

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

function create(): MarkdownIt {
  const md = new createMarkdownIt({ html: true, linkify: true }).use(footnote).use(taskLists).use(obsidian);
  // markdown-it refuses file:// links; the view opens them in Textio.
  const valid = md.validateLink;
  md.validateLink = (url) => /^file:/i.test(url) || valid(url);
  return md;
}

/** One parser for each way to read math, made the first time it is needed. */
const parsers: Partial<Record<RenderOptions['math'], MarkdownIt>> = {};

async function parser(syntax: RenderOptions['math']): Promise<MarkdownIt> {
  if (syntax === 'off') return (parsers.off ??= create());
  const { math } = await import('../math/markdown');
  const plugin = await math(syntax);
  return (parsers[syntax] ??= create().use(plugin));
}

export const render: Render = async (source, opts) => {
  let front = '';
  const matter = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(source);
  if (matter) {
    source = source.slice(matter[0].length);
    if (opts.frontMatter) front = `<pre class="front-matter">${escapeHtml(matter[0].trimEnd())}</pre>\n`;
  }
  // Without a dollar there is no math, so its renderer needn't load.
  return front + (await parser(source.includes('$') ? opts.math : 'off')).render(source);
};
