import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, drawSelection, highlightActiveLine, keymap, lineNumbers, type ViewUpdate } from '@codemirror/view';
import { indentUnit } from '@codemirror/language';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { onSettingChange, settings, type Settings } from './settings';

const look = EditorView.theme({
  '&': { height: '100%', color: 'var(--text)', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--editor-font)',
    fontSize: 'var(--editor-size)',
    lineHeight: 'var(--editor-line-height)',
    letterSpacing: 'var(--editor-letter-spacing)',
    fontVariantLigatures: 'var(--editor-ligatures)',
  },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--selection) 40%, transparent)' },
  '.cm-gutters': { border: 'none', backgroundColor: 'var(--background)', color: 'var(--text-muted)' },
  '.cm-lineNumbers .cm-gutterElement': {
    padding: '0 12px 0 4px',
    fontSize: '0.875em',
    fontVariantNumeric: 'tabular-nums',
    lineHeight: 'calc(var(--editor-size) * var(--editor-line-height))',
  },
  '.cm-activeLineGutter': { backgroundColor: 'transparent' },
  '.cm-content': {
    maxWidth: 'var(--column-width)',
    margin: '0 auto',
    padding: 'min(var(--pad-y), 50vh) 0 40vh',
    caretColor: 'var(--cursor)',
  },
  '.cm-content:not(.cm-lineWrapping)': { minWidth: 'max-content' },
  '.cm-line': { padding: '0' },
  '.cm-content:not(.cm-lineWrapping) .cm-line': { paddingRight: '8px' },
  '.cm-cursor': { borderLeft: '2px solid var(--cursor)', marginLeft: '0' },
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
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
    { backgroundColor: 'var(--selection)' },
});

// CodeMirror writes its cursor coordinates during the measure cycle. Read
// only those inline values before and after the write, never force layout.
function motion(): Extension {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let animation: Animation | undefined;
  const stop = () => {
    animation?.cancel();
    animation = undefined;
  };
  const glide = {
    read(view: EditorView) {
      const caret = view.scrollDOM.querySelector<HTMLElement>('.cm-cursor.cm-cursor-primary');
      return caret && { caret, x: parseFloat(caret.style.left), y: parseFloat(caret.style.top) };
    },
    write(previous: { caret: HTMLElement; x: number; y: number } | null) {
      if (!previous || !previous.caret.isConnected) return;
      const { caret, x, y } = previous;
      const dx = x - parseFloat(caret.style.left);
      const dy = y - parseFloat(caret.style.top);
      if ((!dx && !dy) || Math.abs(dx) > 48 || Math.abs(dy) > 40) return;
      animation = caret.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
        { duration: 48, easing: 'ease-out' },
      );
    },
  };
  return [
    EditorView.updateListener.of((update) => {
      if (!update.selectionSet && !update.docChanged) return;
      stop();
      const { view, startState, state } = update;
      const distance = Math.abs(state.selection.main.head - startState.selection.main.head);
      // CodeMirror must be able to scroll and remeasure a virtualized
      // destination synchronously. Smooth only nearby, rendered moves.
      const nearby = !update.viewportMoved && distance > 0 && distance <= 256;
      const behavior = nearby ? 'var(--scroll-behavior)' : 'auto';
      if (view.scrollDOM.style.scrollBehavior !== behavior) view.scrollDOM.style.scrollBehavior = behavior;
      if (!nearby || !settings().smoothCursor || reduced.matches || !view.hasFocus ||
          !state.selection.main.empty || !startState.selection.main.empty ||
          update.transactions.some((tr) => tr.isUserEvent('select.pointer'))) return;
      view.requestMeasure(glide);
    }),
    EditorView.domEventObservers({ scroll: stop, blur: stop }),
  ];
}

/** The settings the editor itself acts on. */
export interface EditorOptions {
  wordWrap: boolean;
  lineNumbers: boolean;
  highlightLine: boolean;
  tabSize: number;
  indentWithTabs: boolean;
  spellCheck: boolean;
}

// Include the left inset in the sticky gutter so horizontal scrolling
// can't expose text beside the numbers.
const numbers = [
  lineNumbers(),
  EditorView.theme({
    '.cm-scroller': { '--scroll-start': '0px' },
    '.cm-gutters': { marginLeft: 'auto', paddingLeft: 'var(--inset)' },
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

const layoutKeys: readonly (keyof Settings)[] = [
  'paddingX', 'paddingY', 'modeButton', 'columnWidth', 'wordWrap', 'lineNumbers', 'zoom',
  'editorFont', 'editorFontSize', 'editorLineHeight', 'editorLetterSpacing', 'ligatures',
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
  const movement = motion();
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
        movement,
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
  // Redraw both layers when glyphs move without resizing the editor. A
  // measure request alone misses e.g. letter spacing and a fixed column.
  onSettingChange((key) => {
    if (!layoutKeys.includes(key)) return;
    const { selection } = view.state;
    const { from, to } = view.viewport;
    view.dispatch({ selection, scrollIntoView: selection.main.head >= from && selection.main.head <= to });
  });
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
      view.scrollDOM.style.scrollBehavior = 'auto';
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
