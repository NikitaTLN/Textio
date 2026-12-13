import type { Action } from './actions';
import { el, restoreFocus } from './dom';
import { keyLabel } from './keys';
import './palette.css';

let box: { root: HTMLElement; before: HTMLElement | null } | undefined;

/** Actions whose title contains every word of the query, best match first. */
export function search(actions: Action[], query: string): Action[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const first = words[0] ?? '';
  return actions
    .filter((action) => words.every((word) => action.title.toLowerCase().includes(word)))
    .map((action, i) => ({ action, rank: action.title.toLowerCase().startsWith(first) ? 0 : 1, i }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((entry) => entry.action);
}

export function closePalette(): void {
  // Removing the box blurs its input, which calls this again.
  const el = box;
  box = undefined;
  el?.root.remove();
}

/** Opens the command palette over the window, or closes it when it is open. */
export function togglePalette(actions: Action[]): void {
  if (box) {
    const before = box.before;
    closePalette();
    return restoreFocus(before);
  }
  const before = document.activeElement as HTMLElement | null;
  const input = el('input', { type: 'text', placeholder: 'Search commands', spellcheck: false, role: 'combobox',
    ariaLabel: 'Search commands', ariaExpanded: 'true' });
  input.setAttribute('aria-controls', 'palette-list');
  const list = el('ul', { id: 'palette-list', role: 'listbox', ariaLabel: 'Commands' });
  const empty = el('p', { className: 'empty', role: 'status' }, 'No matching commands');
  const root = el('div', { className: 'palette', role: 'dialog', ariaLabel: 'Command palette' }, input, list, empty);
  box = { root, before };

  let shown: Action[] = [];
  let selected = 0;

  const select = (index: number, scroll = true) => {
    if (!shown.length) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    list.children[selected]?.setAttribute('aria-selected', 'false');
    selected = (index + shown.length) % shown.length;
    const active = list.children[selected]!;
    active.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', active.id);
    if (scroll) active.scrollIntoView({ block: 'nearest' });
  };
  const fill = () => {
    shown = search(actions, input.value);
    list.replaceChildren(
      ...shown.map((action, i) => {
        const row = el('li', { id: `palette-option-${i}`, role: 'option', ariaSelected: 'false' },
          el('span', { className: 'command-title' }, action.title));
        if (action.keys?.[0]) row.append(el('kbd', {}, keyLabel(action.keys[0])));
        row.onmousemove = () => select(i, false);
        row.onclick = () => run(action);
        return row;
      }),
    );
    list.hidden = !shown.length;
    empty.hidden = shown.length > 0;
    list.scrollTop = 0;
    select(0);
  };
  const run = (action: Action | undefined) => {
    closePalette();
    restoreFocus(before);
    void action?.run();
  };

  input.oninput = fill;
  root.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') select(selected + 1);
    else if (e.key === 'ArrowUp') select(selected - 1);
    else if (e.key === 'Enter') run(shown[selected]);
    else if (e.key === 'Escape') run(undefined);
    else if (e.key !== 'Tab') return;
    e.preventDefault();
    e.stopPropagation();
  };
  // Keep the focus in the box while clicking a row; close when it goes elsewhere.
  list.onmousedown = (e) => e.preventDefault();
  input.onblur = closePalette;

  document.body.append(root);
  fill();
  input.focus();
}
