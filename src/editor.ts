import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, drawSelection, keymap, type ViewUpdate } from '@codemirror/view';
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

export interface Editor {
  view: EditorView;
  /** Replaces the whole document and clears the undo history. */
  setDoc(doc: string, cursor?: number): void;
  /** Sets the highlighting for the open file's format. An empty array means none. */
  setLanguage(language: Extension): void;
  /** Calls `listener` after every change to the document or the selection. */
  onUpdate(listener: (update: ViewUpdate) => void): void;
}

export function createEditor(parent: HTMLElement, wrap: boolean): Editor {
  const listeners: ((update: ViewUpdate) => void)[] = [];
  const languageSlot = new Compartment();
  let language: Extension = [];

  const state = (doc: string) =>
    EditorState.create({
      doc,
      extensions: [
        history(),
        drawSelection(),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged || update.selectionSet) for (const listener of listeners) listener(update);
        }),
        look,
        wrap ? EditorView.lineWrapping : [],
        languageSlot.of(language),
      ],
    });

  const view = new EditorView({ state: state(''), parent });
  return {
    view,
    setDoc(doc, cursor = 0) {
      view.setState(state(doc));
      // Clamp here, not before: the document is shorter than `doc` when it had CRLF line ends.
      const anchor = Math.min(cursor, view.state.doc.length);
      view.dispatch({
        selection: { anchor },
        effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
      });
    },
    setLanguage(next) {
      language = next;
      view.dispatch({ effects: languageSlot.reconfigure(next) });
    },
    onUpdate(listener) {
      listeners.push(listener);
    },
  };
}
