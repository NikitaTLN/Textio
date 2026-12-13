import { EditorState, type Extension, type Line, type Range, type Text, type TextIterator } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { reveal, searchMatches } from './editor';

const dim = Decoration.line({ class: 'cm-dim' });

// A CodeMirror document is immutable. Scrolling and selection changes can
// extend the same run of lines, but edits always start with a fresh lookup.
type Boundary = { line: Line; known: boolean; cursor?: TextIterator };
const paragraphs = new WeakMap<Text, { first: Boundary; last: Boundary }>();
const nonBlank = /\S/;

// Keep each iterator at the edge it reached. Skip the separator before each
// new line. An empty line yields another break or EOF.
function extend(doc: Text, boundary: Boundary, target: number, dir: 1 | -1): Line {
  let edge = dir > 0 ? boundary.line.to : boundary.line.from;
  if (boundary.known || (dir > 0 ? edge >= target : edge <= target)) return boundary.line;
  let skip = 1;
  if (!boundary.cursor) {
    boundary.cursor = doc.iter(dir);
    skip += dir > 0 ? edge : doc.length - edge;
  }
  do {
    const text = boundary.cursor.next(skip).value;
    if (!nonBlank.test(text)) {
      boundary.known = true;
      break;
    }
    edge += dir * (text.length + 1);
    skip = 1;
  } while (dir > 0 ? edge < target : edge > target);
  boundary.line = doc.lineAt(edge);
  return boundary.line;
}

/** Only follow the paragraph as far as the viewport. The cursor may be
    outside it, so check the lines between the cursor and the viewport too. */
export function paragraphAt(state: EditorState, pos: number, viewport = { from: 0, to: state.doc.length }): [from: number, to: number] {
  const doc = state.doc;
  let run = paragraphs.get(doc);
  if (!run || pos < run.first.line.from || pos > run.last.line.to) {
    const line = doc.lineAt(pos);
    const known = !nonBlank.test(line.text);
    run = { first: { line, known }, last: { line, known } };
    paragraphs.set(doc, run);
  }
  const first = extend(doc, run.first, viewport.from, -1);
  const last = extend(doc, run.last, viewport.to, 1);
  const from = Math.min(pos, viewport.from);
  const to = Math.max(pos, viewport.to);
  return [
    first.to < from ? doc.lineAt(from).from : first.from,
    last.from > to ? doc.lineAt(to).to : last.to,
  ];
}

function dimmed(view: EditorView): DecorationSet {
  const [from, to] = paragraphAt(view.state, view.state.selection.main.head, view.viewport);
  if (from <= view.viewport.from && to >= view.viewport.to) return Decoration.none;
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
  EditorState.transactionExtender.of((tr) => {
    // Repainting the same selection after a layout change needn't move the reader.
    const move = tr.selection && (tr.scrollIntoView || tr.selection !== tr.startState.selection);
    if ((!tr.docChanged && !move) || tr.isUserEvent('select.pointer')) return null;
    const { main } = tr.newSelection;
    return { effects: reveal(tr.startState, searchMatches.has(main) ? main : main.head, true) };
  }),
  // Room above the first line and below the last, so they can reach the middle too.
  EditorView.theme({ '.cm-content': { paddingTop: '45vh !important', paddingBottom: '50vh !important' } }),
];
