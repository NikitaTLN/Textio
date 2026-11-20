import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, drawSelection, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';

const look = EditorView.theme({
  '&': { height: '100%', color: 'var(--text)', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--editor-font)',
    fontSize: 'var(--editor-size)',
    lineHeight: 'var(--editor-line-height)',
  },
  '.cm-content': {
    maxWidth: 'calc(var(--column-width) + 48px)',
    margin: '0 auto',
    padding: '12vh 0 40vh',
    caretColor: 'var(--cursor)',
  },
  // The side margin is on the lines, not the content, so a selection stays inside the column.
  '.cm-line': { padding: '0 24px' },
  '.cm-cursor': { borderLeft: '2px solid var(--cursor)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
    { backgroundColor: 'var(--selection)' },
});

function state(doc: string, wrap: boolean, onChange: () => void): EditorState {
  const extensions: Extension[] = [
    history(),
    drawSelection(),
    keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) onChange();
    }),
    look,
  ];
  if (wrap) extensions.push(EditorView.lineWrapping);
  return EditorState.create({ doc, extensions });
}

export interface Editor {
  view: EditorView;
  /** Replaces the whole document and clears the undo history. */
  setDoc(doc: string, cursor?: number): void;
}

export function createEditor(parent: HTMLElement, wrap: boolean, onChange: () => void): Editor {
  const view = new EditorView({ state: state('', wrap, onChange), parent });
  return {
    view,
    setDoc(doc, cursor = 0) {
      view.setState(state(doc, wrap, onChange));
      // Clamp here, not before: the document is shorter than `doc` when it had CRLF line ends.
      const anchor = Math.min(cursor, view.state.doc.length);
      view.dispatch({
        selection: { anchor },
        effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
      });
    },
  };
}
