import { marker, markup } from './stream';

export default markup({
  name: 'djot',
  blocks: [{ start: /^\s*`{3,}.*/, end: /^\s*`{3,}\s*$/, token: 'monospace' }],
  lines: [
    [/^#{1,6} .*/, 'heading'],
    [/^\s*>.*/, 'quote'],
    [/^\s*(?:[-*+]|\d+[.)]) (?:\[[ xX]\] )?(?=\S)/, marker],
    [/^\s*:{3,}.*/, marker],
    [/^\s*\{[^%}\n][^}\n]*\}\s*$/, marker],
  ],
  inline: [
    [/^\{%[^%\n]*%\}/, 'markupComment'],
    [/^<(?:https?:\/\/|mailto:)[^>\s]+>|^https?:\/\/\S+/, 'link'],
    [/^\[[^\]\n]+\](?:\([^)\n]*\)|\[[^\]\n]*\])/, 'link'],
    [/^\*[^\s*][^*\n]*\*/, 'strong'],
    [/^_[^\s_][^_\n]*_/, 'emphasis'],
    [/^`+[^`\n]+`+/, 'monospace'],
  ],
});
