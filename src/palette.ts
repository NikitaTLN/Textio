import type { Action } from './actions';
import { keyLabel } from './keys';
import './palette.css';

let box: HTMLElement | undefined;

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
  el?.remove();
}

/** Opens the command palette over the window, or closes it when it is open. */
export function togglePalette(actions: Action[]): void {
  if (box) return closePalette();
  const before = document.activeElement as HTMLElement | null;
  const el = (box = document.createElement('div'));
  el.className = 'palette';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Command palette');
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Type a command';
  input.spellcheck = false;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-controls', 'palette-list');
  input.setAttribute('aria-expanded', 'true');
  const list = document.createElement('ul');
  list.id = 'palette-list';
  list.setAttribute('role', 'listbox');
  el.append(input, list);

  let shown: Action[] = [];
  let selected = 0;

  const select = (index: number) => {
    selected = shown.length ? (index + shown.length) % shown.length : 0;
    Array.from(list.children).forEach((row, i) => row.setAttribute('aria-selected', String(i === selected)));
    list.children[selected]?.scrollIntoView({ block: 'nearest' });
  };
  const fill = () => {
    shown = search(actions, input.value);
    list.replaceChildren(
      ...shown.map((action, i) => {
        const row = document.createElement('li');
        row.setAttribute('role', 'option');
        row.append(action.title);
        if (action.keys?.[0]) row.appendChild(document.createElement('kbd')).textContent = keyLabel(action.keys[0]);
        row.onmousemove = () => select(i);
        row.onclick = () => run(action);
        return row;
      }),
    );
    if (!shown.length) list.appendChild(document.createElement('li')).textContent = 'No matching commands';
    select(0);
  };
  const run = (action: Action | undefined) => {
    closePalette();
    before?.focus();
    void action?.run();
  };

  input.oninput = fill;
  el.onkeydown = (e) => {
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

  document.body.append(el);
  fill();
  input.focus();
}
