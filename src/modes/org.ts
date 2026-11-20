import { marker, markup } from './stream';

export default markup({
  name: 'org',
  blocks: [
    { start: /^\s*#\+begin_(?:src|example|export).*/i, end: /^\s*#\+end_(?:src|example|export)\s*$/i, token: 'monospace' },
    { start: /^\s*#\+begin_comment.*/i, end: /^\s*#\+end_comment\s*$/i, token: 'markupComment' },
    { start: /^\s*#\+begin_(?:quote|verse).*/i, end: /^\s*#\+end_(?:quote|verse)\s*$/i, token: 'quote' },
  ],
  lines: [
    [/^\*+ .*/, 'heading'],
    [/^\s*#\+\w+:.*/, marker],
    [/^\s*#(?: .*)?$/, 'markupComment'],
    [/^\s*:\w+:.*/, marker],
    [/^\s*(?:[-+]|\d+[.)]) (?:\[[ xX-]\] )?(?=\S)/, marker],
  ],
  inline: [
    [/^https?:\/\/\S+/, 'link'],
    [/^\[\[[^\]\n]+\](?:\[[^\]\n]+\])?\]/, 'link'],
    [/^\*[^\s*][^*\n]*\*/, 'strong'],
    [/^\/[^\s/][^/\n]*\/|^_[^\s_][^_\n]*_/, 'emphasis'],
    [/^[=~][^\s=~][^=~\n]*[=~]/, 'monospace'],
    [/^\+[^\s+][^+\n]*\+/, 'strikethrough'],
  ],
});
