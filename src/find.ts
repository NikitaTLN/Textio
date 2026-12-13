import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { keymap } from '@codemirror/view';
import { reveal, searchMatches, type Editor } from './editor';
import './find.css';

const added = new WeakSet<Editor>();

/** Opens the search bar, with the cursor in the replace field when asked. */
export function find(editor: Editor, replace = false): void {
  if (!added.has(editor)) {
    editor.addExtension([
      search({
        top: true,
        scrollToMatch(range, view) {
          searchMatches.add(range);
          return reveal(view.state, range);
        },
      }),
      keymap.of(searchKeymap),
    ]);
    added.add(editor);
  }
  openSearchPanel(editor.view);
  const bar = editor.view.dom.querySelector<HTMLElement>('.cm-search');
  if (!bar) return;
  // WebKit blurs the field before the close button can restore editor focus.
  bar.onmousedown = (e) => {
    if (e.target instanceof HTMLButtonElement) e.preventDefault();
  };
  if (replace) bar.querySelector<HTMLInputElement>('input[name=replace]')?.focus();
}
