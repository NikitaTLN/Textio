import type { Editor } from './editor';
import type { Format } from './formats/registry';

let bar: HTMLElement | undefined;
let source: { editor: Editor; format: () => Format };
let words = 0;
let timer: number | undefined;

function count(): void {
  words = source.editor.view.state.doc.toString().match(/\S+/g)?.length ?? 0;
  write();
}

function write(): void {
  if (!bar || bar.hidden) return;
  const { doc, selection } = source.editor.view.state;
  const line = doc.lineAt(selection.main.head);
  const column = selection.main.head - line.from + 1;
  const total = `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`;
  bar.textContent = `${source.format().name}  ·  ${total}  ·  ${line.number}:${column}`;
}

/** Updates the status line after the document or its format changed. */
export function refreshStatus(): void {
  if (bar && !bar.hidden) count();
}

/** Shows or hides the small line at the bottom: format, word count, cursor position. */
export function toggleStatus(from: typeof source): void {
  source = from;
  if (!bar) {
    bar = document.createElement('footer');
    bar.id = 'status';
    bar.hidden = true;
    document.body.append(bar);
    source.editor.onUpdate((update) => {
      write();
      // Counting words reads the whole document, so it waits for a pause in typing.
      if (update.docChanged && !bar!.hidden) {
        clearTimeout(timer);
        timer = window.setTimeout(count, 250);
      }
    });
  }
  bar.hidden = !bar.hidden;
  count();
}
