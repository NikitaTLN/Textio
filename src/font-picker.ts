import { invoke } from '@tauri-apps/api/core';
import { el, restoreFocus, trapKeys } from './dom';
import './font-picker.css';
import { isInstalled } from './fonts';

export interface Font {
  family: string;
  monospace: boolean;
}

/** A row of the picker: an installed font, the system font, or a typed name. */
interface Item {
  family: string;
  label: string;
  note?: string;
}

const ROW = 32;
const LIST = 320;

/** The installed fonts, read once per session, the first time a picker opens. */
let installed: Promise<Font[]> | undefined;

/** Fonts whose name contains every word of the query. */
export function filterFonts(fonts: Font[], query: string, monoOnly: boolean): Font[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return fonts.filter((font) => {
    if (monoOnly && !font.monospace) return false;
    const name = font.family.toLowerCase();
    return words.every((word) => name.includes(word));
  });
}

/** Which rows to draw for a scroll position: the ones on screen and a few
    around them, so a list of any length costs the same. */
export function visibleRows(scrollTop: number, height: number, count: number, extra = 4): [first: number, end: number] {
  const first = Math.min(count, Math.max(0, Math.floor(scrollTop / ROW) - extra));
  return [first, Math.min(count, Math.ceil((scrollTop + height) / ROW) + extra)];
}

let box: HTMLElement | undefined;
let release = () => {};

export function closeFontPicker(): void {
  if (!box) return;
  box.remove();
  box = undefined;
  release();
  release = () => {};
}

/** Opens a searchable list of the installed fonts, each drawn in its own
    typeface. A name that isn't in the list can be typed and used as it is. */
export function pickFont(options: { title: string; value: string; onPick: (family: string) => void }): void {
  closeFontPicker();
  const before = document.activeElement as HTMLElement | null;
  const input = el('input', { type: 'text', placeholder: 'Search or enter a font name', spellcheck: false,
    role: 'combobox', ariaExpanded: 'false', ariaLabel: 'Search fonts' });
  input.setAttribute('aria-controls', 'font-options');
  const mono = el('input', { type: 'checkbox' });
  const rows = el('div', { id: 'font-options', className: 'rows', role: 'listbox', ariaLabel: options.title, hidden: true });
  const spacer = rows.appendChild(el('div', { role: 'presentation' }));
  const status = el('p', { className: 'font-status', role: 'status' }, 'Reading installed fonts…');
  const title = el('h2', { id: 'font-picker-title' }, options.title);
  const sheet = el('div', { className: 'sheet' },
    el('header', {}, title, input, el('label', {}, mono, 'Monospace only')), status, rows);
  const root = (box = el('div', { className: 'panel font-picker', role: 'dialog', ariaModal: 'true' }, sheet));
  root.setAttribute('aria-labelledby', title.id);

  let fonts: Font[] | undefined;
  let items: Item[] = [];
  let selected = 0;
  let first = -1;
  let end = -1;

  const pick = (item: Item | undefined) => {
    if (!item) return;
    closeFontPicker();
    options.onPick(item.family);
  };

  const option = (index: number) => spacer.children[index - first];
  const markSelection = () => {
    const active = option(selected);
    if (active) {
      active.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', active.id);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };
  const draw = () => {
    const [start, finish] = visibleRows(rows.scrollTop, rows.clientHeight || LIST, items.length);
    if (start === first && finish === end) return;
    [first, end] = [start, finish];
    spacer.replaceChildren(
      ...items.slice(first, end).map((item, offset) => {
        const index = first + offset;
        const label = el('span', { className: 'font-name', title: item.label }, item.label);
        const row = el('div', { id: `font-option-${index}`, role: 'option', ariaSelected: 'false' }, label);
        row.setAttribute('aria-posinset', String(index + 1));
        row.setAttribute('aria-setsize', String(items.length));
        if (item.note) row.append(el('small', {}, item.note));
        else if (item.family === options.value) row.append(el('small', { className: 'current' }, 'Current'));
        row.style.top = `${index * ROW}px`;
        if (item.family) label.style.fontFamily = `"${item.family.replace(/["\\]/g, '')}", var(--ui-font)`;
        row.onmousemove = () => select(index, false);
        row.onclick = () => pick(item);
        return row;
      }),
    );
    markSelection();
  };
  const select = (index: number, scroll = true) => {
    if (!items.length) return;
    option(selected)?.setAttribute('aria-selected', 'false');
    selected = (index + items.length) % items.length;
    if (scroll) rows.scrollTop = Math.min(selected * ROW, Math.max(rows.scrollTop, (selected + 1) * ROW - (rows.clientHeight || LIST)));
    draw();
    markSelection();
  };
  const fill = () => {
    if (!fonts) return;
    const query = input.value.trim();
    const lower = query.toLowerCase();
    const known = query && fonts.some((font) => font.family.toLowerCase() === lower);
    items = [
      ...(query ? [] : [{ family: '', label: 'System font' }]),
      ...(query && !known ? [{ family: query, label: `Use “${query}”`, note: isInstalled(query) ? undefined : 'Not installed' }] : []),
      ...filterFonts(fonts, query, mono.checked).map((font) => ({ family: font.family, label: font.family })),
    ];
    status.hidden = items.length > 0;
    status.textContent = items.length ? '' : 'No matching fonts';
    rows.hidden = !items.length;
    input.ariaExpanded = String(items.length > 0);
    selected = Math.max(0, items.findIndex((item) => item.family === options.value && !query));
    spacer.style.height = `${items.length * ROW}px`;
    rows.scrollTop = Math.max(0, selected * ROW - (rows.clientHeight || LIST) / 2);
    first = -1;
    draw();
  };

  input.oninput = mono.onchange = fill;
  rows.onscroll = draw;
  rows.onmousedown = (e) => {
    if ((e.target as Element).closest('[role=option]')) e.preventDefault();
  };
  root.onmousedown = (e) => {
    if (e.target === root) closeFontPicker();
  };
  root.onkeydown = (e) => {
    if (e.target !== input || e.isComposing) return;
    if (e.key === 'ArrowDown') select(selected + 1);
    else if (e.key === 'ArrowUp') select(selected - 1);
    else if (e.key === 'Enter') pick(items[selected]);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  document.body.append(root);
  const untrap = trapKeys(root, closeFontPicker);
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(draw);
  observer?.observe(rows);
  release = () => {
    observer?.disconnect();
    untrap();
    restoreFocus(before);
  };
  input.focus();
  void (installed ??= invoke<Font[]>('list_fonts')).then((list) => {
    if (box !== root) return;
    fonts = list;
    fill();
  }, () => {
    installed = undefined;
    if (box !== root) return;
    fonts = [];
    fill();
    status.hidden = false;
    status.textContent = 'Could not load installed fonts';
  });
}
