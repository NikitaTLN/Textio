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

// Built on @lezer/markdown directly. @codemirror/lang-markdown would also pull
// in the HTML, CSS, and JavaScript modes for every Markdown file.
const markdown = parser.configure([
  GFM,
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
