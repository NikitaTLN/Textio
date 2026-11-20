import { invoke } from '@tauri-apps/api/core';
import { el, restoreFocus } from './dom';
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
  return fonts.filter((font) => (!monoOnly || font.monospace) && words.every((word) => font.family.toLowerCase().includes(word)));
}

/** Which rows to draw for a scroll position: the ones on screen and a few
    around them, so a list of any length costs the same. */
export function visibleRows(scrollTop: number, height: number, count: number, extra = 4): [first: number, end: number] {
  const first = Math.max(0, Math.floor(scrollTop / ROW) - extra);
  return [first, Math.min(count, Math.ceil((scrollTop + height) / ROW) + extra)];
}

let box: HTMLElement | undefined;

export function closeFontPicker(): void {
  box?.remove();
  box = undefined;
}

/** Opens a searchable list of the installed fonts, each drawn in its own
    typeface. A name that isn't in the list can be typed and used as it is. */
export function pickFont(options: { title: string; value: string; onPick: (family: string) => void }): void {
  closeFontPicker();
  const before = document.activeElement as HTMLElement | null;
  const input = el('input', { type: 'text', placeholder: 'Search fonts, or type a name', spellcheck: false, ariaLabel: options.title });
  const mono = el('input', { type: 'checkbox' });
  const rows = el('div', { className: 'rows', role: 'listbox', ariaLabel: options.title });
  const spacer = rows.appendChild(el('div'));
  const root = (box = el('div', { className: 'font-picker', role: 'dialog', ariaModal: 'true', ariaLabel: options.title },
    el('div', { className: 'sheet' }, el('header', {}, input, el('label', {}, mono, 'Monospace only')), rows)));

  let fonts: Font[] | undefined;
  let items: Item[] = [];
  let selected = 0;

  const done = () => {
    closeFontPicker();
    restoreFocus(before);
  };
  const pick = (item: Item | undefined) => {
    if (!item) return;
    done();
    options.onPick(item.family);
  };

  // Only the rows on screen exist, so 1,000 fonts scroll like 20.
  const draw = () => {
    const [first, end] = visibleRows(rows.scrollTop, rows.clientHeight || LIST, items.length);
    spacer.style.height = `${items.length * ROW}px`;
    spacer.replaceChildren(
      ...items.slice(first, end).map((item, offset) => {
        const index = first + offset;
        const row = el('div', { role: 'option', ariaSelected: String(index === selected) }, item.label);
        if (item.note) row.append(el('small', {}, item.note));
        if (item.family === options.value) row.classList.add('current');
        row.style.top = `${index * ROW}px`;
        if (item.family) row.style.fontFamily = `"${item.family.replace(/["\\]/g, '')}", var(--ui-font)`;
        row.onmousemove = () => select(index, false);
        row.onclick = () => pick(item);
        return row;
      }),
    );
  };
  const select = (index: number, scroll = true) => {
    if (!items.length || index === selected) return;
    selected = (index + items.length) % items.length;
    if (scroll) rows.scrollTop = Math.min(selected * ROW, Math.max(rows.scrollTop, (selected + 1) * ROW - (rows.clientHeight || LIST)));
    draw();
  };
  const fill = () => {
    const query = input.value.trim();
    if (!fonts) items = [{ family: '', label: 'Reading the installed fonts…' }];
    else {
      const known = fonts.some((font) => font.family.toLowerCase() === query.toLowerCase());
      items = [
        ...(query ? [] : [{ family: '', label: 'System font' }]),
        ...(query && !known ? [{ family: query, label: `Use “${query}”`, note: isInstalled(query) ? undefined : 'not installed' }] : []),
        ...filterFonts(fonts, query, mono.checked).map((font) => ({ family: font.family, label: font.family })),
      ];
    }
    selected = Math.max(0, items.findIndex((item) => item.family === options.value && !query));
    rows.scrollTop = Math.max(0, selected * ROW - LIST / 2);
    draw();
  };

  input.oninput = mono.onchange = fill;
  rows.onscroll = draw;
  root.onmousedown = (e) => {
    if (e.target === root) done();
  };
  root.onkeydown = (e) => {
    if (e.key === 'ArrowDown') select(selected + 1);
    else if (e.key === 'ArrowUp') select(selected - 1);
    else if (e.key === 'Enter') pick(fonts && items[selected]);
    else if (e.key === 'Escape') done();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  document.body.append(root);
  fill();
  input.focus();
  void (installed ??= invoke<Font[]>('list_fonts')).then((list) => {
    fonts = list;
    if (box === root) fill();
  });
}
