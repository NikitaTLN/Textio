import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { keymap } from '@codemirror/view';
import type { Editor } from './editor';

let added = false;

/** Opens the search bar, with the cursor in the replace field when asked. */
export function find(editor: Editor, replace = false): void {
  if (!added) editor.addExtension([search({ top: true }), keymap.of(searchKeymap)]);
  added = true;
  openSearchPanel(editor.view);
  if (replace) editor.view.dom.querySelector<HTMLInputElement>('.cm-search [name=replace]')?.focus();
}
