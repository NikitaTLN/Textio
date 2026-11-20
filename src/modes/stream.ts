import { StreamLanguage } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { highlighting, markupComment } from '../syntax';

/** A line-based description of a markup language. Tokens are highlight tag
    names (`heading`, `strong`, `monospace`, …) or `markupComment`. Every
    pattern must start with `^`. */
export interface Markup {
  name: string;
  /** Blocks that run from a start line to an end line, such as code blocks. */
  blocks: { start: RegExp; end: RegExp; token: string }[];
  /** Tried at the start of each line. */
  lines: [RegExp, string][];
  /** Tried at the start of each word and at each symbol. */
  inline: [RegExp, string][];
}

export const marker = 'processingInstruction';

export function markup(spec: Markup): Extension {
  const language = StreamLanguage.define<{ block: number }>({
    name: spec.name,
    startState: () => ({ block: -1 }),
    token(stream, state) {
      const open = spec.blocks[state.block];
      if (open) {
        if (stream.sol() && stream.match(open.end)) {
          state.block = -1;
          return marker;
        }
        stream.skipToEnd();
        return open.token;
      }
      if (stream.sol()) {
        state.block = spec.blocks.findIndex((block) => stream.match(block.start));
        if (state.block >= 0) return marker;
        for (const [pattern, token] of spec.lines) if (stream.match(pattern)) return token;
      }
      for (const [pattern, token] of spec.inline) if (stream.match(pattern)) return token;
      // Plain text: take a whole word, so `snake_case` isn't read as emphasis.
      if (/\w/.test(stream.next() ?? '')) stream.eatWhile(/\w/);
      return null;
    },
    tokenTable: { markupComment },
  });
  return [language, highlighting];
}
