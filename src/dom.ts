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
    // Another panel on top, such as the command palette, handles its own keys.
    const dialog = (e.target as Element | null)?.closest?.('[role="dialog"]');
    if (dialog && !dialog.contains(panel)) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'Tab') {
      const stops = Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)'));
      const inside = panel.contains(document.activeElement);
      const edge = e.shiftKey ? stops[0] : stops.at(-1);
      if (inside && document.activeElement !== edge) return;
      (e.shiftKey ? stops.at(-1) : stops[0])?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}

/** Gives the focus back after a panel closes: to where it was, or to the
    editor when that element is gone. */
export function restoreFocus(before: HTMLElement | null): void {
  (before?.isConnected ? before : document.querySelector<HTMLElement>('.cm-content'))?.focus();
}
