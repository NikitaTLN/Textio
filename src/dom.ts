import { EditorView } from '@codemirror/view';
import './panels.css';

/** Creates an element with properties and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node, props).append(...children);
  return node;
}

/** Keeps the keyboard inside an open panel: Esc closes it and Tab cycles
    through its controls, wherever the focus was. Returns a function that
    stops listening. */
export function trapKeys(panel: HTMLElement, close: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    if ((e.key !== 'Escape' && e.key !== 'Tab') || e.isComposing || e.defaultPrevented) return;
    // Another panel on top, such as the command palette, handles its own keys.
    const dialogs = document.body.querySelectorAll(':scope > :is(.panel, .palette)[role="dialog"]');
    if (dialogs[dialogs.length - 1] !== panel) return;
    if (e.key === 'Escape') close();
    else {
      const stops = Array.from(panel.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled)',
      )).filter((control) => control.tabIndex >= 0 && control.getClientRects().length > 0);
      const current = stops.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? current - 1 : current + 1;
      (next < 0 ? stops.at(-1) : stops[next] ?? stops[0])?.focus();
    }
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}

/** Gives the focus back after a panel closes: to where it was, or to the
    editor when that element is gone. */
export function restoreFocus(before: HTMLElement | null): void {
  const activeDocument = document.body.classList.contains('viewing') ? '#preview' : '.cm-content';
  const target = before !== document.body && before?.getClientRects().length ? before : document.querySelector<HTMLElement>(activeDocument);
  const view = target && EditorView.findFromDOM(target);
  if (view && target === view.contentDOM) {
    // Escape can beat a number field's selectionchange. Let CodeMirror see
    // that the DOM selection left the editor before it restores the range.
    document.dispatchEvent(new Event('selectionchange'));
    return view.focus();
  }
  target?.focus({ preventScroll: true });
}
