import { marker, markup } from './stream';

export default markup({
  name: 'asciidoc',
  blocks: [
    { start: /^-{4,}\s*$/, end: /^-{4,}\s*$/, token: 'monospace' },
    { start: /^\.{4,}\s*$/, end: /^\.{4,}\s*$/, token: 'monospace' },
    { start: /^\+{4,}\s*$/, end: /^\+{4,}\s*$/, token: 'monospace' },
    { start: /^\/{4,}\s*$/, end: /^\/{4,}\s*$/, token: 'markupComment' },
    { start: /^_{4,}\s*$/, end: /^_{4,}\s*$/, token: 'quote' },
  ],
  lines: [
    [/^={1,6} .*/, 'heading'],
    [/^\/\/.*/, 'markupComment'],
    [/^(?:\*{1,5}|\.{1,5}|-|\d+\.) (?=\S)/, marker],
    [/^\[[^\]]*\]\s*$/, marker],
    [/^:[\w-]+:.*/, marker],
    [/^(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION):/, 'strong'],
    [/^\.[^\s.].*/, 'emphasis'],
  ],
  inline: [
    [/^(?:https?:\/\/|mailto:|link:|xref:|image::?)[^\s[]*(?:\[[^\]]*\])?/, 'link'],
    [/^<<[^>\n]+>>/, 'link'],
    [/^\*\*[^*\n]+\*\*|^\*[^\s*][^*\n]*\*/, 'strong'],
    [/^__[^_\n]+__|^_[^\s_][^_\n]*_/, 'emphasis'],
    [/^`[^`\n]+`/, 'monospace'],
  ],
});
