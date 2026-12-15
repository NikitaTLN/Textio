import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Tag, tags as t } from '@lezer/highlight';

/** A comment in the markup itself, as opposed to one inside a code block. */
export const markupComment = Tag.define();

/** Text marked with a highlighter, as `==this==` is. */
export const highlighted = Tag.define();

/** The editor's colors, all from the theme. The same code colors are used for
    code blocks in the view (see preview.css). */
export const highlighting = syntaxHighlighting(
  HighlightStyle.define([
    { tag: t.heading, color: 'var(--syntax-heading)', fontWeight: '600' },
    { tag: t.emphasis, color: 'var(--syntax-emphasis)', fontStyle: 'italic' },
    { tag: t.strong, color: 'var(--syntax-strong)', fontWeight: '700' },
    { tag: t.strikethrough, textDecoration: 'line-through' },
    { tag: [t.link, t.url], color: 'var(--syntax-link)' },
    { tag: t.monospace, color: 'var(--syntax-code)' },
    { tag: t.quote, color: 'var(--syntax-quote)' },
    { tag: [t.processingInstruction, t.contentSeparator, t.labelName, t.meta], color: 'var(--syntax-list-marker)' },
    { tag: markupComment, color: 'var(--syntax-comment)' },
    { tag: highlighted, backgroundColor: 'color-mix(in srgb, #ffd000 30%, transparent)', borderRadius: '2px' },

    { tag: t.comment, color: 'var(--code-comment)' },
    { tag: [t.keyword, t.modifier, t.tagName], color: 'var(--code-keyword)' },
    { tag: [t.string, t.regexp, t.attributeValue], color: 'var(--code-string)' },
    { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--code-number)' },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName, t.attributeName], color: 'var(--code-function)' },
    { tag: [t.typeName, t.className, t.namespace], color: 'var(--code-type)' },
    { tag: [t.punctuation, t.operator], color: 'var(--code-punctuation)' },
  ]),
);
