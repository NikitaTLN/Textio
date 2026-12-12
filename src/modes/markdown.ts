import { Language, LanguageDescription, ParseContext, defineLanguageFacet } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { styleTags, tags } from '@lezer/highlight';
import { GFM, parseCode, parser, type MarkdownConfig } from '@lezer/markdown';
import { highlighting, markupComment } from '../syntax';

/** Front matter: a block between `---` lines at the very top. Without this it
    would be read as a horizontal rule and a heading. */
const frontMatter: MarkdownConfig = {
  defineNodes: [{ name: 'FrontMatter', block: true, style: tags.meta }],
  parseBlock: [
    {
      name: 'FrontMatter',
      before: 'HorizontalRule',
      parse(cx, line) {
        if (cx.lineStart !== 0 || !/^---\s*$/.test(line.text)) return false;
        while (cx.nextLine() && !/^(?:---|\.\.\.)\s*$/.test(line.text));
        cx.nextLine();
        cx.addElement(cx.elt('FrontMatter', 0, cx.prevLineEnd()));
        return true;
      },
    },
  ],
};

// Lezer parses a whole paragraph on every edit. For long stretches of prose
// without inline markup, avoid trying every inline rule on every character.
// Resume at the start of the line, so [ also catches images, @ catches
// mailto: and xmpp: addresses, and :// catches both HTTP schemes.
const inlineMarker = /[\\&`<*_~[\]@]|www\.|:\/\/|  \n/g;
const prose: MarkdownConfig = {
  parseInline: [{
    name: 'Prose',
    before: 'Escape',
    parse(cx, _next, pos) {
      if (cx.text.length < 1024 || (pos !== cx.offset && cx.char(pos - 1) !== 10)) return -1;
      inlineMarker.lastIndex = pos - cx.offset;
      const marker = inlineMarker.exec(cx.text);
      if (!marker) return cx.end;
      const end = cx.offset + cx.text.lastIndexOf('\n', marker.index) + 1;
      return end > pos ? end : -1;
    },
  }],
};

// Built on @lezer/markdown directly. @codemirror/lang-markdown would also pull
// in the HTML, CSS, and JavaScript modes for every Markdown file.
const markdown = parser.configure([
  GFM,
  prose,
  frontMatter,
  { props: [styleTags({ 'Comment CommentBlock': markupComment })] },
  parseCode({
    // The language of a fenced block loads the first time such a block appears.
    // Until it has, the block is skipped, so typing never waits for it.
    codeParser(info) {
      const found = LanguageDescription.matchLanguageName(languages, info.split(/[\s,{]/)[0] ?? '', true);
      if (!found) return null;
      return found.support ? found.support.language.parser : ParseContext.getSkippingParser(found.load());
    },
  }),
]);

const data = defineLanguageFacet({ commentTokens: { block: { open: '<!--', close: '-->' } } });

export default [new Language(data, markdown, [], 'markdown'), highlighting];
