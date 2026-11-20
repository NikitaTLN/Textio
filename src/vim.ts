import type { Extension } from '@codemirror/state';
import { Vim, vim } from '@replit/codemirror-vim';

/** Vim keys for the editor. `:w`, `:q`, and `:wq` do what a Vim user expects. */
export function vimKeys(app: { save: () => Promise<boolean>; close: () => unknown }): Extension {
  Vim.defineEx('write', 'w', () => void app.save());
  Vim.defineEx('quit', 'q', () => void app.close());
  Vim.defineEx('wq', 'wq', async () => {
    if (await app.save()) void app.close();
  });
  return vim();
}
