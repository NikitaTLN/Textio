import type { Text } from '@codemirror/state';
import type { Editor } from './editor';
import type { Format } from './formats/registry';

let bar: HTMLElement | undefined;
let source: { editor: Editor; format: () => Format };
let total = '';
let timer: number | undefined;

// CodeMirror shares unchanged chunks across edits. Each contains whole lines,
// so the word count of a branch is the sum of its children's counts.
const counts = new WeakMap<Text, number>();
export function wordCount(doc: Text): number {
  const cached = counts.get(doc);
  if (cached !== undefined) return cached;
  let words = 0;
  if (doc.children) {
    for (const child of doc.children) words += wordCount(child);
  } else {
    const word = /\S+/g;
    for (const line of doc) while (word.test(line)) words++;
  }
  counts.set(doc, words);
  return words;
}

function write(): void {
  if (!bar || bar.hidden) return;
  const { doc, selection } = source.editor.view.state;
  const line = doc.lineAt(selection.main.head);
  const column = selection.main.head - line.from + 1;
  const text = `${source.format().name}  ·  ${total}  ·  ${line.number}:${column}`;
  if (bar.textContent !== text) bar.textContent = text;
}

/** Updates the status line after the document or its format changed. */
export function refreshStatus(): void {
  clearTimeout(timer);
  if (!bar || bar.hidden) return;
  const words = wordCount(source.editor.view.state.doc);
  total = `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`;
  write();
}

/** Shows or hides the small line at the bottom: format, word count, cursor position. */
export function setStatus(from: typeof source, on: boolean): void {
  source = from;
  if (!bar) {
    bar = document.createElement('footer');
    bar.id = 'status';
    document.body.append(bar);
    source.editor.onUpdate((update) => {
      if (bar!.hidden) return;
      write();
      if (update.docChanged) {
        clearTimeout(timer);
        timer = window.setTimeout(refreshStatus, 250);
      }
    });
  }
  bar.hidden = !on;
  refreshStatus();
}
