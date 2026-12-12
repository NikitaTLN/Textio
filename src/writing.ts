import { EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';

const dim = Decoration.line({ class: 'cm-dim' });

/** Only follow the paragraph as far as the viewport. The cursor may be
    outside it, so check the lines between the cursor and the viewport too. */
export function paragraphAt(state: EditorState, pos: number, viewport = { from: 0, to: state.doc.length }): [from: number, to: number] {
  const doc = state.doc;
  let first = doc.lineAt(pos);
  let last = first;
  if (/\S/.test(first.text)) {
    while (first.from > viewport.from) {
      const prev = doc.line(first.number - 1);
      if (!/\S/.test(prev.text)) break;
      first = prev;
    }
    while (last.to < viewport.to) {
      const next = doc.line(last.number + 1);
      if (!/\S/.test(next.text)) break;
      last = next;
    }
  }
  return [first.from, last.to];
}

function dimmed(view: EditorView): DecorationSet {
  const [from, to] = paragraphAt(view.state, view.state.selection.main.head, view.viewport);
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
        if (!update.docChanged && !update.viewportChanged) {
          if (!update.selectionSet) return;
          const prev = update.startState.selection.main.head;
          const line = update.state.doc.lineAt(update.state.selection.main.head);
          if (prev >= line.from && prev <= line.to) return;
        }
        this.decorations = dimmed(update.view);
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
