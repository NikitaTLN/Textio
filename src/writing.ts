import { EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';

const dim = Decoration.line({ class: 'cm-dim' });

/** The lines of the paragraph around `pos`: the run of non-blank lines it is
    in. On a blank line, that line alone. */
export function paragraphAt(state: EditorState, pos: number): [from: number, to: number] {
  const doc = state.doc;
  const blank = (n: number) => /^\s*$/.test(doc.line(n).text);
  let first = doc.lineAt(pos).number;
  let last = first;
  if (!blank(first)) {
    while (first > 1 && !blank(first - 1)) first--;
    while (last < doc.lines && !blank(last + 1)) last++;
  }
  return [doc.line(first).from, doc.line(last).to];
}

function dimmed(view: EditorView): DecorationSet {
  const [from, to] = paragraphAt(view.state, view.state.selection.main.head);
  const lines: Range<Decoration>[] = [];
  for (const range of view.visibleRanges) {
    for (let pos = range.from; pos <= range.to; ) {
      const line = view.state.doc.lineAt(pos);
      if (line.to < from || line.from > to) lines.push(dim.range(line.from));
      pos = line.to + 1;
    }
  }
  return Decoration.set(lines);
}

/** Focus mode: every paragraph but the one with the cursor is dimmed. */
export const focusMode: Extension = [
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = dimmed(view);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) this.decorations = dimmed(update.view);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  ),
  EditorView.theme({
    '.cm-line': { transition: 'opacity 0.15s' },
    '.cm-dim': { opacity: '0.3' },
  }),
];

/** Typewriter scrolling: the line with the cursor stays in the middle of the
    window while typing and moving with the keyboard. A click doesn't jump. */
export const typewriter: Extension = [
  EditorState.transactionExtender.of((tr) =>
    (tr.docChanged || tr.selection) && !tr.isUserEvent('select.pointer')
      ? { effects: EditorView.scrollIntoView(tr.newSelection.main.head, { y: 'center' }) }
      : null,
  ),
  // Room above the first line and below the last, so they can reach the middle too.
  EditorView.theme({ '.cm-content': { paddingTop: '45vh !important', paddingBottom: '50vh !important' } }),
];
