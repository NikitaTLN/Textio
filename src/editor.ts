import { Compartment, EditorState, StateEffect, type Extension, type SelectionRange } from '@codemirror/state';
import { EditorView, ViewPlugin, drawSelection, highlightActiveLine, keymap, lineNumbers, type ViewUpdate } from '@codemirror/view';
import { indentUnit } from '@codemirror/language';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { onSettingChange, settings, type Settings } from './settings';

// Only Find and Replace should reveal both ends of a selection.
export const searchMatches = new WeakSet<SelectionRange>();

// CodeMirror clips scroll effects to the document *before* the edit.
// A target past its end must wait until the new document is installed.
const afterEdit = StateEffect.define<StateEffect<unknown>>();

export function reveal(state: EditorState, target: number | SelectionRange, center = false) {
  const effect = EditorView.scrollIntoView(target, { y: center ? 'center' : 'nearest' });
  return (typeof target === 'number' ? target : target.to) > state.doc.length ? afterEdit.of(effect) : effect;
}

// Changing phrases on first search would recreate CodeMirror's view plugins,
// including Vim, and take a writer out of insert mode.
const searchLabels = EditorState.phrases.of({
  next: 'Next', previous: 'Previous', all: 'All',
  'match case': 'Match case', regexp: 'Regex', 'by word': 'Whole word',
  replace: 'Replace', 'replace all': 'Replace all', close: 'Close Find',
});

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
    minWidth: '0',
    padding: '0 var(--line-number-gap) 0 4px',
    fontSize: '0.875em',
    fontVariantNumeric: 'tabular-nums',
    lineHeight: 'calc(var(--editor-size) * var(--editor-line-height))',
  },
  '.cm-activeLineGutter': { backgroundColor: 'transparent' },
  '.cm-content': {
    gridArea: '1 / 3',
    minWidth: '0',
    padding: 'min(var(--pad-y), 50vh) 0 40vh',
    caretColor: 'var(--cursor)',
  },
  '.cm-content:not(.cm-lineWrapping)': { minWidth: 'max-content' },
  '.cm-line': { padding: '0' },
  '.cm-content:not(.cm-lineWrapping) .cm-line': { paddingRight: 'calc(8px + var(--mode-space) + var(--scrollbar, 0px))' },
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

// Match the button and any unreserved part of the scrollbar gutter. With the
// toolbar, the button stands there instead of beside the text.
function modeSpace(view: EditorView): number {
  if (!settings().modeButton || !settings().zen) return 0;
  const bar = parseFloat(document.body.style.getPropertyValue('--scrollbar'));
  return 44 + (bar ? Math.max(0, bar + view.scrollDOM.clientWidth - innerWidth) : 0);
}

type Scrollport = Pick<HTMLElement, 'scrollLeft' | 'scrollTop' | 'clientWidth' | 'clientHeight'>;

// The rendered viewport includes offscreen lines. Check the last drawn
// caret against the actual scrollport, even when the editor has lost focus.
function visibleCaret(view: EditorView, rightMargin = 0, scroll: Scrollport = view.scrollDOM) {
  const caret = view.scrollDOM.querySelector<HTMLElement>('.cm-cursor-primary');
  if (!caret) return null;
  const x = parseFloat(caret.style.left), y = parseFloat(caret.style.top);
  const left = scroll.scrollLeft, top = scroll.scrollTop;
  if (y + parseFloat(caret.style.height) <= top || y >= top + scroll.clientHeight ||
      x < left || x >= left + scroll.clientWidth - rightMargin) return null;
  return { caret, x, y };
}

// Capture a logical target before CodeMirror remeasures the wrapped lines.
// The browser may already have clamped scrollTop to the larger window.
const keepPositionOnResize = ViewPlugin.define((view) => {
  const scroll = view.scrollDOM;
  const before = { scrollLeft: 0, scrollTop: 0, clientWidth: 0, clientHeight: 0 };
  let check: (() => void) | undefined;
  const remember = () => {
    before.scrollLeft = scroll.scrollLeft;
    before.scrollTop = scroll.scrollTop;
    before.clientWidth = scroll.clientWidth;
    before.clientHeight = scroll.clientHeight;
  };
  const resize = () => {
    if (!before.clientHeight || !scroll.clientHeight) return;
    const { main } = view.state.selection;
    const padding = view.documentPadding.top;
    const center = settings().typewriter;
    const snapshot = visibleCaret(view, 0, before) ? null : view.scrollSnapshot();
    const effects = snapshot ?? EditorView.scrollIntoView(main.empty ? main : main.head, {
      y: center ? 'center' : 'nearest',
    });
    scroll.style.scrollBehavior = 'auto';
    view.dispatch({ effects });

    // A large reflow can exhaust CodeMirror's measure passes before it
    // scrolls. Retry once if the target line still misses the screen.
    const { state } = view;
    check = () => {
      if (view.state !== state || !scroll.clientHeight) return;
      if (snapshot) {
        // Snapshots exclude padding. Typewriter's top inset tracks the window.
        const delta = view.documentPadding.top - padding;
        if (!delta || scroll.scrollTop <= padding) view.requestMeasure();
        else if (view.lineWrapping && view.lineBlockAt(snapshot.value.range.head).height <= scroll.clientHeight) {
          view.dispatch({ effects: EditorView.scrollIntoView(snapshot.value.range, { y: 'start', yMargin: 0 }) });
        } else scroll.scrollBy({ top: delta, behavior: 'instant' });
        return;
      }
      const line = view.lineBlockAt(main.head);
      const top = scroll.scrollTop - view.documentPadding.top;
      const margin = center ? scroll.clientHeight / 2 : 0;
      if (line.bottom < top + margin || line.top > top + scroll.clientHeight - margin) view.dispatch({ effects });
    };
  };
  // A second resize can arrive before the previous scroll event.
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    remember();
    check?.();
    check = undefined;
  });
  observer?.observe(scroll);
  scroll.addEventListener('scroll', remember);
  window.addEventListener('resize', resize);
  return {
    destroy() {
      observer?.disconnect();
      scroll.removeEventListener('scroll', remember);
      window.removeEventListener('resize', resize);
    },
  };
});

// Use CodeMirror's read phase for geometry. After it draws, compare only
// inline coordinates and cached font metrics so typing never forces layout.
function motion(): Extension {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let animation: Animation | undefined;
  const stop = () => {
    animation?.cancel();
    animation = undefined;
  };
  const glide = {
    read: (view: EditorView) => visibleCaret(view, modeSpace(view)),
    write(previous: ReturnType<typeof visibleCaret>, view: EditorView) {
      // Rapid input can outrun an in-progress smooth scroll.
      if (!previous || !previous.caret.isConnected) {
        view.scrollDOM.style.scrollBehavior = 'auto';
        return;
      }
      const { caret, x, y } = previous;
      const dx = x - parseFloat(caret.style.left);
      const dy = y - parseFloat(caret.style.top);
      if (Math.abs(dx) > 5 * view.defaultCharacterWidth || Math.abs(dy) > 1.5 * view.defaultLineHeight) {
        view.scrollDOM.style.scrollBehavior = 'auto';
        return;
      }
      if ((!dx && !dy) || !settings().smoothCursor || !view.hasFocus || reduced.matches) return;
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
      // Check the rendered distance in the measure cycle, before CodeMirror
      // scrolls. A short string of wide glyphs can span several screens.
      const move = !update.viewportMoved && !reduced.matches &&
        state.selection.main.head !== startState.selection.main.head &&
        state.selection.main.empty && startState.selection.main.empty &&
        !update.transactions.some((tr) => tr.isUserEvent('select.pointer'));
      const behavior = move ? 'var(--scroll-behavior)' : 'auto';
      if (view.scrollDOM.style.scrollBehavior !== behavior) view.scrollDOM.style.scrollBehavior = behavior;
      if (move && (settings().smoothCursor || settings().smoothScrolling)) view.requestMeasure(glide);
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
    '.cm-gutters': { gridArea: '1 / 2', paddingLeft: 'var(--inset)', pointerEvents: 'none' },
    '.cm-gutter': { pointerEvents: 'auto' },
  }),
];

const configure = (o: EditorOptions): Extension => [
  // Restore the full inset at line starts. Elsewhere only the sticky
  // gutter (handled by CodeMirror) obscures text on the left.
  o.wordWrap ? EditorView.lineWrapping : EditorView.scrollMargins.of((view) => {
    const { main } = view.state.selection;
    const pos = searchMatches.has(main) ? main.from : main.head;
    const atStart = view.state.doc.lineAt(pos).from === pos;
    return { left: atStart ? view.contentDOM.offsetLeft : 0, right: modeSpace(view) };
  }),
  o.lineNumbers ? numbers : [],
  o.highlightLine ? highlightActiveLine() : [],
  EditorState.tabSize.of(o.tabSize),
  indentUnit.of(o.indentWithTabs ? '\t' : ' '.repeat(o.tabSize)),
  EditorView.contentAttributes.of({ spellcheck: String(o.spellCheck) }),
];

const layoutKeys: readonly (keyof Settings)[] = [
  'paddingX', 'paddingY', 'modeButton', 'zen', 'columnWidth', 'wordWrap', 'lineNumbers', 'lineNumberGap', 'zoom',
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
        searchLabels,
        history(),
        drawSelection(),
        movement,
        keepPositionOnResize,
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged || update.selectionSet) for (const listener of listeners) listener(update);
          if (update.docChanged) {
            const last = update.transactions.at(-1)?.effects.at(-1);
            if (last?.is(afterEdit)) update.view.dispatch({ effects: last.value });
          }
        }),
        look,
        optionsSlot.of(configure(options)),
        languageSlot.of(language),
        extraSlot.of(extra),
        writingSlot.of(writing),
      ],
    });

  const view = new EditorView({ state: state(''), parent });
  // Let CodeMirror handle clicks and drags in both blank margins. WebKit
  // otherwise focuses the scroller when the text column is far away.
  const scroll = view.scrollDOM;
  scroll.addEventListener('mousedown', (event) => {
    if (event.target !== scroll || event.button !== 0 || event.defaultPrevented) return;
    const { left, top } = scroll.getBoundingClientRect();
    const { clientWidth, clientHeight } = scroll;
    const right = clientWidth - (event.clientX - left);
    const bottom = clientHeight - (event.clientY - top);
    // Overlay scrollbars sit inside the client area. Reserve their edge
    // only on an overflowing axis without a measured scrollbar gutter.
    const overlay = 17;
    if (right <= 0 || bottom <= 0 ||
        (right <= overlay && scroll.offsetWidth === clientWidth && scroll.scrollHeight > clientHeight) ||
        (bottom <= overlay && scroll.offsetHeight === clientHeight && scroll.scrollWidth > clientWidth)) {
      // Keep keyboard focus without interfering with the native drag.
      event.preventDefault();
      return;
    }
    if (!view.contentDOM.dispatchEvent(new MouseEvent('mousedown', event))) event.preventDefault();
  });

  // Redraw both layers when glyphs move without resizing the editor. A
  // measure request alone misses e.g. letter spacing and a fixed column.
  onSettingChange((key) => {
    if (!layoutKeys.includes(key)) return;
    if (key === 'lineNumberGap' && !options.lineNumbers) return;
    if (visibleCaret(view)) {
      view.dispatch({ selection: view.state.selection, scrollIntoView: true });
      return;
    }
    // The visible part of a selection can move even if its head is offscreen.
    if (!view.state.selection.main.empty) view.dispatch({ selection: view.state.selection });
    if (key === 'paddingY' && view.scrollDOM.scrollTop > view.documentPadding.top) {
      // CodeMirror anchors lines relative to the document, excluding its inset.
      const before = view.documentPadding.top;
      view.requestMeasure({
        key: view,
        read: () => view.documentPadding.top - before,
        write: (delta) => {
          if (delta) view.scrollDOM.scrollBy({ top: delta, behavior: 'instant' });
        },
      });
    } else view.requestMeasure();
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
