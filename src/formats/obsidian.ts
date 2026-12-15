import type { MarkdownIt } from 'markdown-it';

type Rule = Parameters<MarkdownIt['inline']['ruler']['before']>[2];

const picture = /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i;
const named = /\.[a-z\d]{1,8}$/i;

/** `==text==`, with other marks allowed inside. */
const highlight: Rule = (state, silent) => {
  const found = /^==(?=[^\s=])((?:(?!\n\n)[^])*?[^\s=])==(?!=)/.exec(state.src.slice(state.pos, state.posMax));
  if (!found) return false;
  if (!silent) {
    const end = state.posMax;
    state.push('mark_open', 'mark', 1);
    state.pos += 2;
    state.posMax = state.pos + found[1]!.length;
    state.md.inline.tokenize(state);
    state.push('mark_close', 'mark', -1);
    state.pos = state.posMax + 2;
    state.posMax = end;
  } else state.pos += found[0].length;
  return true;
};

/** `%%a note to yourself%%` is left out of the view. */
const comment: Rule = (state) => {
  const found = /^%%[^]+?%%/.exec(state.src.slice(state.pos, state.posMax));
  if (!found) return false;
  state.pos += found[0].length;
  return true;
};

/** `[[Note]]`, `[[Note#Heading|shown text]]`, and `![[image.png|300]]`. The
    name goes along in `data-vault`, for when the file is elsewhere in the vault. */
const link: Rule = (state, silent) => {
  const found = /^(!?)\[\[([^\[\]|#\n]*)(#[^\[\]|\n]*)?(?:\|([^\[\]\n]*))?\]\]/.exec(state.src.slice(state.pos, state.posMax));
  if (!found) return false;
  const [all, embed, target, heading = '', label] = found;
  const name = target!.trim();
  if (!name && !heading) return false;
  if (!silent) {
    if (embed && picture.test(name)) {
      const token = state.push('image', 'img', 0);
      token.attrs = [['src', encodeURI(name)], ['alt', ''], ['data-vault', name]];
      const size = /^(\d+)(?:x(\d+))?$/.exec(label?.trim() ?? '');
      if (size) token.attrs.push(['width', size[1]!], ...(size[2] ? [['height', size[2]] as [string, string]] : []));
      const alt = new state.Token('text', '', 0);
      alt.content = size || !label ? name : label;
      token.children = [alt];
    } else {
      const file = name && (named.test(name) ? name : `${name}.md`);
      const token = state.push('link_open', 'a', 1);
      token.attrs = [['href', encodeURI(file).replace(/[?#]/g, encodeURIComponent) + encodeURI(heading)]];
      if (file) token.attrs.push(['data-vault', file]);
      state.push('text', '', 0).content = label?.trim() || (name + heading.replace(/#\^?/g, name ? ' › ' : '')).trim();
      state.push('link_close', 'a', -1);
    }
  }
  state.pos += all.length;
  return true;
};

/** The marks Obsidian adds to Markdown. */
export function obsidian(md: MarkdownIt): void {
  md.inline.ruler.before('link', 'vault_link', link);
  md.inline.ruler.before('emphasis', 'highlight', highlight);
  md.inline.ruler.before('emphasis', 'comment', comment);

  // A comment of whole lines, which can hold anything, blank lines included.
  md.block.ruler.before('fence', 'comment_block', (state, startLine, endLine, silent) => {
    const line = (n: number) => state.src.slice(state.bMarks[n]! + state.tShift[n]!, state.eMarks[n]).trimEnd();
    const first = line(startLine);
    if (!first.startsWith('%%')) return false;
    let last = startLine;
    if (first.length < 4 || first.indexOf('%%', 2) < 0) {
      do last++;
      while (last < endLine && !line(last).includes('%%'));
      if (last >= endLine) return false;
    }
    // With text after it on its last line, it is a comment in a paragraph.
    if (line(last).indexOf('%%', last === startLine ? 2 : 0) !== line(last).length - 2) return false;
    if (!silent) state.line = last + 1;
    return true;
  }, { alt: ['paragraph'] });

  // Callouts are quotes that start with their kind: `> [!tip] Title`. A minus
  // after the kind folds them, a plus makes them foldable.
  md.core.ruler.after('block', 'callouts', (state) => {
    const { tokens } = state;
    for (let i = 0; i < tokens.length - 2; i++) {
      const quote = tokens[i]!, inline = tokens[i + 2]!;
      if (quote.type !== 'blockquote_open' || inline.type !== 'inline') continue;
      const found = /^\[!([\w-]+)(?:\|[^\]\n]*)?\]([+-]?)[ \t]*([^\n]*)(?:\n|$)/.exec(inline.content);
      if (!found) continue;
      const kind = found[1]!.toLowerCase();
      const [box, head] = found[2] ? ['details', 'summary'] : ['div', 'p'];
      quote.tag = box!;
      quote.attrs = [['class', 'callout'], ['data-kind', kind]];
      if (found[2] === '+') quote.attrs.push(['open', '']);
      tokens.find((token, at) => at > i && token.type === 'blockquote_close' && token.level === quote.level)!.tag = box!;

      const title = [new state.Token('callout_title_open', head!, 1), new state.Token('inline', '', 0), new state.Token('callout_title_close', head!, -1)];
      title[0]!.attrs = [['class', 'callout-title']];
      title[0]!.block = title[2]!.block = true;
      title[1]!.content = found[3]!.trim() || kind[0]!.toUpperCase() + kind.slice(1).replace(/-/g, ' ');
      title[1]!.children = [];
      title[1]!.level = quote.level + 2;
      inline.content = inline.content.slice(found[0].length);
      // With nothing under the title, its paragraph goes.
      tokens.splice(i + 1, inline.content.trim() ? 0 : 3, ...title);
    }
  });

  // `^name` at the end of a block is a target for links, not text. It has a
  // letter and more than one sign, so "x ^2" and "x ^n" stay.
  md.core.ruler.after('callouts', 'block_ids', (state) => {
    for (const [i, token] of state.tokens.entries()) {
      const found = token.type === 'inline' && /(?:^|\s)\^((?=[\d-]*[a-z])[a-z\d-]{2,})$/i.exec(token.content);
      if (!found) continue;
      token.content = token.content.slice(0, found.index);
      state.tokens[i - 1]!.attrSet('id', `^${found[1]}`);
    }
  });
}
