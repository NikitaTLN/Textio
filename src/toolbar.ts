import type { Action } from './actions';
import { groups, iconOf, type ButtonGroup, type ToolButton } from './buttons';
import { el } from './dom';
import { canFormat } from './formatting';
import type { Format } from './formats/registry';
import { keyLabel } from './keys';
import { settings } from './settings';
import './toolbar.css';

export interface ToolbarHost {
  actions: Action[];
  format: () => Format;
  insertTable: (columns: number, rows: number) => void;
  /** Puts the keyboard back in the document. */
  focus: () => void;
}

const COLUMNS = 6;
const ROWS = 5;

let host: ToolbarHost;
let bar: HTMLElement | undefined;
let shown = '';
let menu: { root: HTMLElement; button: HTMLButtonElement; back: () => void } | undefined;

const run = (title: string | undefined) => void host.actions.find((action) => action.title === title)?.run();

function closeMenu(): void {
  // Removing the menu blurs it, which calls this again.
  const open = menu;
  menu = undefined;
  open?.button.setAttribute('aria-expanded', 'false');
  open?.root.remove();
}

/** Shows a small menu under its button. It closes as soon as the keyboard
    goes elsewhere: a click outside, another window, a shortcut. */
function openMenu(button: HTMLButtonElement, root: HTMLElement, first: HTMLElement, move: (key: string) => void): void {
  const byKeyboard = document.activeElement === button;
  closeMenu();
  menu = { root, button, back: () => (byKeyboard ? button.focus() : host.focus()) };
  button.setAttribute('aria-expanded', 'true');
  root.classList.add('toolbar-menu');
  // WebKit doesn't focus a clicked button, so a click would blur the menu.
  root.onmousedown = (e) => e.preventDefault();
  root.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape' || e.key === 'Tab') {
      const { back } = menu!;
      closeMenu();
      back();
    } else if (/^(Arrow|Home$|End$)/.test(e.key)) move(e.key);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  root.addEventListener('focusout', (e) => {
    if (!root.contains(e.relatedTarget as Node | null)) closeMenu();
  });
  bar!.append(root);
  const { left } = button.getBoundingClientRect();
  root.style.left = `${Math.max(8, Math.min(left, innerWidth - root.offsetWidth - 8))}px`;
  first.focus();
}

function openHeadings(button: HTMLButtonElement): void {
  const items = ['Heading 1', 'Heading 2', 'Heading 3', 'Normal Text'].map((title, i) => {
    const item = el('button', { type: 'button', role: 'menuitem', className: `level-${i + 1}` }, title === 'Normal Text' ? 'Normal text' : title);
    item.onclick = () => {
      closeMenu();
      run(title);
    };
    return item;
  });
  openMenu(button, el('div', { role: 'menu', ariaLabel: 'Heading' }, ...items), items[0]!, (key) => {
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = key === 'Home' ? 0 : key === 'End' ? -1 : at + (key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1);
    items.at(next % items.length)!.focus();
  });
}

/** A grid to pick a table's size from. The top row holds the headings. */
function openTable(button: HTMLButtonElement): void {
  let column = 3, row = 3;
  const size = el('output');
  const cells = Array.from({ length: COLUMNS * ROWS }, (_, i) => {
    const [c, r] = [(i % COLUMNS) + 1, Math.floor(i / COLUMNS) + 1];
    const cell = el('button', { type: 'button', ariaLabel: `${c} × ${r}` });
    cell.onmousemove = () => select(c, r);
    cell.onclick = () => {
      closeMenu();
      host.insertTable(c, r - 1);
    };
    return cell;
  });
  const select = (c: number, r: number) => {
    column = Math.min(COLUMNS, Math.max(1, c));
    row = Math.min(ROWS, Math.max(1, r));
    cells.forEach((cell, i) => cell.classList.toggle('on', i % COLUMNS < column && i < row * COLUMNS));
    size.textContent = `${column} × ${row}`;
    const cell = cells[(row - 1) * COLUMNS + column - 1]!;
    if (document.activeElement !== cell) cell.focus({ preventScroll: true });
  };
  const grid = el('div', { className: 'sizes' }, ...cells);
  openMenu(button, el('div', { role: 'group', ariaLabel: 'Table size' }, grid, size), cells[0]!, (key) => {
    if (key === 'ArrowLeft') select(column - 1, row);
    else if (key === 'ArrowRight') select(column + 1, row);
    else if (key === 'ArrowUp') select(column, row - 1);
    else if (key === 'ArrowDown') select(column, row + 1);
    else select(key === 'Home' ? 1 : COLUMNS, row);
  });
  select(3, 3);
}

function create(item: ToolButton): HTMLButtonElement {
  const keys = host.actions.find(({ title }) => title === item.action)?.keys?.[0];
  const button = el('button', {
    type: 'button', tabIndex: -1, ariaLabel: item.label, title: keys ? `${item.label} (${keyLabel(keys)})` : item.label,
  });
  button.dataset.id = item.id;
  button.innerHTML = iconOf(item);
  if (item.opens) {
    button.setAttribute('aria-haspopup', 'true');
    button.setAttribute('aria-expanded', 'false');
  }
  button.onclick = () => {
    if (menu?.button === button) {
      const { back } = menu;
      closeMenu();
      back();
    } else if (item.opens === 'headings') openHeadings(button);
    else if (item.opens === 'table') openTable(button);
    else run(item.action);
  };
  return button;
}

/** The buttons the settings ask for and the format can write. */
const wanted = (buttons: ToolButton[]) => buttons.filter(({ id, command }) =>
  !settings().hiddenButtons.includes(id) && (!command || canFormat(host.format().id, command)) &&
  !(id === 'math' && settings().math === 'off'));

const stops = () => Array.from(bar!.querySelectorAll<HTMLButtonElement>(':scope > :not(.toolbar-menu) button'))
  .filter((button) => getComputedStyle(button).visibility !== 'hidden');

/** Draws the toolbar again if the settings or the format changed what is on it. */
export function refreshToolbar(): void {
  if (settings().zen) {
    const focused = bar?.contains(document.activeElement);
    closeMenu();
    bar?.remove();
    bar = undefined;
    if (focused) host.focus();
    return;
  }
  const visible = groups.map((group) => ({ ...group, buttons: wanted(group.buttons) }));
  const ids = visible.map((group) => group.buttons.map(({ id }) => id)).join();
  if (bar && ids === shown) return;
  shown = ids;
  const focused = bar?.contains(document.activeElement);
  closeMenu();
  bar?.remove();

  const draw = (place: ButtonGroup['place']) => visible.filter((group) => group.place === place && group.buttons.length)
    .map(({ title, buttons }) => el('div', { role: 'group', ariaLabel: title, className: place === 'end' ? 'toolbar-end' : '' }, ...buttons.map(create)));
  const text = el('div', { className: 'toolbar-text' }, ...draw('text'));
  bar = el('div', { id: 'toolbar', role: 'toolbar', ariaLabel: 'Toolbar' },
    ...draw('start'), ...(text.childElementCount ? [text] : []), ...draw('end'));

  bar.onmousedown = (e) => {
    // Keep the selection in the document, and let a second click close a menu.
    const button = (e.target as Element).closest('button');
    if (document.activeElement?.closest('#editor, #preview') || (menu && button === menu.button)) e.preventDefault();
  };
  // One stop for Tab; the arrow keys move between the buttons.
  bar.onkeydown = (e) => {
    if (e.key === 'Escape') host.focus();
    else if (/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) {
      const all = stops();
      const at = all.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? -1 : (at + (e.key === 'ArrowLeft' ? -1 : 1)) % all.length;
      all.at(next)?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const root = bar;
  const stopAt = (button: HTMLButtonElement | null | undefined) => {
    if (button) for (const other of root.querySelectorAll<HTMLButtonElement>('[data-id]')) other.tabIndex = other === button ? 0 : -1;
  };
  // The view hides the text buttons, so Tab comes back to one of the others.
  const rest = () => stopAt(root.querySelector<HTMLButtonElement>(':scope > :not(.toolbar-text) > [data-id]') ?? stops()[0]);
  bar.addEventListener('focusin', (e) => stopAt((e.target as Element).closest<HTMLButtonElement>('[data-id]')));
  bar.addEventListener('focusout', (e) => {
    if (!root.contains(e.relatedTarget as Node | null)) rest();
  });
  // In a narrow window the middle scrolls, with a fade where there is more.
  const fade = () => {
    text.classList.toggle('more-left', text.scrollLeft > 1);
    text.classList.toggle('more-right', text.scrollLeft < text.scrollWidth - text.clientWidth - 1);
  };
  text.addEventListener('scroll', fade, { passive: true });
  text.addEventListener('wheel', (e) => {
    if (!e.deltaX && !e.ctrlKey && !e.metaKey) text.scrollLeft += e.deltaY;
  }, { passive: true });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fade).observe(text);

  // Before the text, so Tab meets it first.
  document.body.prepend(bar);
  rest();
  if (focused) host.focus();
}

export function showToolbar(from: ToolbarHost): void {
  host = from;
  refreshToolbar();
}
