import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, drawSelection, highlightActiveLine, keymap, lineNumbers, type ViewUpdate } from '@codemirror/view';
import { indentUnit } from '@codemirror/language';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';

const look = EditorView.theme({
  '&': { height: '100%', color: 'var(--text)', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--editor-font)',
    fontSize: 'var(--editor-size)',
    lineHeight: 'var(--editor-line-height)',
    letterSpacing: 'var(--editor-letter-spacing)',
    scrollBehavior: 'var(--scroll-behavior)',
    fontVariantLigatures: 'var(--editor-ligatures)',
  },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--selection) 40%, transparent)' },
  '.cm-gutters': { border: 'none', backgroundColor: 'transparent', color: 'var(--text-muted)', opacity: '0.7' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent' },
  '.cm-content': {
    maxWidth: 'calc(var(--column-width) + 2 * var(--pad-x))',
    margin: '0 auto',
    padding: 'var(--pad-y) 0 40vh',
    caretColor: 'var(--cursor)',
  },
  // The side margin is on the lines, not the content, so a selection stays inside the column.
  '.cm-line': { padding: '0 var(--pad-x)' },
  // With smooth motion on, the cursor glides to its new place and fades as it
  // blinks, and the text scrolls instead of jumping. The variables are zero,
  // `steps(1)`, and `auto` when it is off.
  '.cm-cursor': {
    borderLeft: '2px solid var(--cursor)',
    transition: 'left var(--cursor-move) ease-out, top var(--cursor-move) ease-out',
  },
  '&.cm-focused > .cm-scroller > .cm-cursorLayer': { animationTimingFunction: 'var(--cursor-blink) !important' },
  // The block cursor of Vim's normal mode.
  '.cm-fat-cursor': { background: 'var(--cursor) !important', color: 'var(--background) !important' },
  '&:not(.cm-focused) .cm-fat-cursor': { background: 'none !important', outline: '1px solid var(--cursor) !important', color: 'transparent !important' },
  // The search bar and Vim's command line.
  '.cm-panels': { backgroundColor: 'var(--surface)', color: 'var(--text)', fontFamily: 'var(--ui-font)', fontSize: '13px' },
  '.cm-panels-top': { borderBottom: '1px solid var(--border)' },
  '.cm-panels-bottom': { borderTop: '1px solid var(--border)' },
  '.cm-panel input, .cm-panel button': { font: 'inherit', color: 'inherit' },
  '.cm-textfield': { border: '1px solid var(--border)', borderRadius: '4px', backgroundColor: 'var(--background)' },
  '.cm-button': { border: '1px solid var(--border)', borderRadius: '4px', backgroundImage: 'none', backgroundColor: 'var(--background)' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--accent) 25%, transparent)' },
  '.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--accent) 55%, transparent)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
    { backgroundColor: 'var(--selection)' },
});

/** The settings the editor itself acts on. */
export interface EditorOptions {
  wordWrap: boolean;
  lineNumbers: boolean;
  highlightLine: boolean;
  tabSize: number;
  indentWithTabs: boolean;
  spellCheck: boolean;
}

// With line numbers, the numbers and the text are centered together.
const numbers = [
  lineNumbers(),
  EditorView.theme({
    '.cm-gutters': { marginLeft: 'auto' },
    '.cm-content': { marginLeft: '0 !important' },
  }),
];

const configure = (o: EditorOptions): Extension => [
  o.wordWrap ? EditorView.lineWrapping : [],
  o.lineNumbers ? numbers : [],
  o.highlightLine ? highlightActiveLine() : [],
  EditorState.tabSize.of(o.tabSize),
  indentUnit.of(o.indentWithTabs ? '\t' : ' '.repeat(o.tabSize)),
  EditorView.contentAttributes.of({ spellcheck: String(o.spellCheck) }),
];

export interface Editor {
  view: EditorView;
  /** Replaces the whole document and clears the undo history. */
  setDoc(doc: string, cursor?: number): void;
  /** Applies changed settings. */
  setOptions(options: EditorOptions): void;
  /** Sets the highlighting for the open file's format. An empty array means none. */
  setLanguage(language: Extension): void;
  /** Sets key handling that must win over the editor's own, such as Vim keys. */
  setKeys(keys: Extension): void;
  /** Sets the writing aids that are turned on: focus mode, typewriter scrolling. */
  setWriting(aids: Extension): void;
  /** Adds an extension that stays for the rest of the session, such as the search bar. */
  addExtension(extension: Extension): void;
  /** Calls `listener` after every change to the document or the selection. */
  onUpdate(listener: (update: ViewUpdate) => void): void;
}

export function createEditor(parent: HTMLElement, options: EditorOptions): Editor {
  const listeners: ((update: ViewUpdate) => void)[] = [];
  const languageSlot = new Compartment();
  const keysSlot = new Compartment();
  const extraSlot = new Compartment();
  const optionsSlot = new Compartment();
  const writingSlot = new Compartment();
  let writing: Extension = [];
  let language: Extension = [];
  let keys: Extension = [];
  const extra: Extension[] = [];

  const state = (doc: string) =>
    EditorState.create({
      doc,
      extensions: [
        keysSlot.of(keys),
        history(),
        drawSelection(),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged || update.selectionSet) for (const listener of listeners) listener(update);
        }),
        look,
        optionsSlot.of(configure(options)),
        languageSlot.of(language),
        extraSlot.of(extra),
        writingSlot.of(writing),
      ],
    });

  const view = new EditorView({ state: state(''), parent });
  return {
    view,
    setDoc(doc, cursor = 0) {
      view.setState(state(doc));
      // A newly opened document appears at its place; it doesn't scroll there.
      view.scrollDOM.style.scrollBehavior = 'auto';
      setTimeout(() => (view.scrollDOM.style.scrollBehavior = ''), 150);
      // Clamp here, not before: the document is shorter than `doc` when it had CRLF line ends.
      const anchor = Math.min(cursor, view.state.doc.length);
      view.dispatch({
        selection: { anchor },
        effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
      });
    },
    setOptions(next) {
      options = next;
      view.dispatch({ effects: optionsSlot.reconfigure(configure(next)) });
    },
    setLanguage(next) {
      language = next;
      view.dispatch({ effects: languageSlot.reconfigure(next) });
    },
    setKeys(next) {
      keys = next;
      view.dispatch({ effects: keysSlot.reconfigure(next) });
    },
    setWriting(next) {
      writing = next;
      view.dispatch({ effects: writingSlot.reconfigure(next) });
    },
    addExtension(extension) {
      extra.push(extension);
      view.dispatch({ effects: extraSlot.reconfigure([...extra]) });
    },
    onUpdate(listener) {
      listeners.push(listener);
    },
  };
}
