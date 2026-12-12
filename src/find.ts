import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import type { Editor } from './editor';
import './find.css';

const labels = EditorState.phrases.of({
  next: 'Next', previous: 'Previous', all: 'All',
  'match case': 'Match case', regexp: 'Regex', 'by word': 'Whole word',
  replace: 'Replace', 'replace all': 'Replace all', close: 'Close Find',
});

const added = new WeakSet<Editor>();

/** Opens the search bar, with the cursor in the replace field when asked. */
export function find(editor: Editor, replace = false): void {
  if (!added.has(editor)) {
    editor.addExtension([search({ top: true }), keymap.of(searchKeymap), labels]);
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
