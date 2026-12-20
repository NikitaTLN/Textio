import { invoke } from '@tauri-apps/api/core';
import { dirname } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { el, restoreFocus } from './dom';
import { baseName, changeFiles, currentPath, explorerSession, followRename, openFile, saveSession } from './files';
import { formatFor, formats } from './formats/registry';
import { keyLabel } from './keys';
import { notice } from './notice';
import { settings } from './settings';
import './explorer.css';

interface Entry {
  path: string;
  name: string;
  directory: boolean;
}

interface SearchFile extends Entry {
  folder: string;
  parent: string;
  relative: string;
}

interface Walk {
  files: SearchFile[];
  limited: boolean;
}

type Row =
  | { entry: Entry; parent: string; level: number; position: number; count: number; folder?: string }
  | { message: string; level: number }
  | { edit: true; level: number };

type EntryRow = Extract<Row, { entry: Entry }>;
type Listing = Entry[] | null;
type EditKind = 'file' | 'folder' | 'rename';

interface InlineEdit {
  kind: EditKind;
  parent: string;
  entry?: Entry;
  busy: boolean;
  error: string;
}

const ROW = 26;
const DEFAULT_WIDTH = 260;
const MIN_WIDTH = 180;
const MAX_WIDTH = 480;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const extension = /\.[^.]+$/;
const supported = new Set(formats.flatMap((format) => format.extensions));
const mac = /Mac/.test(navigator.platform);
const windows = /Win/.test(navigator.platform);
const separator = windows ? '\\' : '/';

const mod = (e: MouseEvent | KeyboardEvent) => mac ? e.metaKey : e.ctrlKey;
const comparable = (path: string) => windows ? path.replaceAll('/', '\\').toLowerCase() : path;
const samePath = (a: string, b: string | null) => b !== null && comparable(a) === comparable(b);
const under = (path: string, folder: string) => {
  const parent = comparable(folder);
  return comparable(path).startsWith(parent.endsWith(separator) ? parent : parent + separator);
};
const parentOf = (path: string) => dirname(path).catch(() => null);
const fileExtension = (name: string) => extension.exec(name)?.[0].slice(1).toLowerCase() ?? '';

export function sortEntries(entries: Entry[]): Entry[] {
  return entries.sort((a, b) => Number(b.directory) - Number(a.directory) || collator.compare(a.name, b.name));
}

export function treeRows(
  root: string, listings: ReadonlyMap<string, Listing>, expanded: ReadonlySet<string>, edit?: InlineEdit,
): Row[] {
  const rows: Row[] = [];
  const visit = (parent: string, level: number) => {
    const entries = listings.get(parent);
    if (edit?.parent === parent && !edit.entry) {
      rows.push({ edit: true, level });
      if (edit.error) rows.push({ message: edit.error, level });
    }
    if (entries === null) rows.push({ message: "Can't read this folder", level });
    entries?.forEach((entry, index) => {
      if (edit?.entry?.path === entry.path) {
        rows.push({ edit: true, level });
        if (edit.error) rows.push({ message: edit.error, level });
      } else {
        rows.push({ entry, parent, level, position: index + 1, count: entries.length });
      }
      if (entry.directory && expanded.has(entry.path)) visit(entry.path, level + 1);
    });
  };
  visit(root, 1);
  return rows;
}

export function indexFiles(files: SearchFile[]) {
  return files
    .sort((a, b) => collator.compare(a.relative, b.relative))
    .map((file) => ({ file, name: file.name.toLowerCase(), path: file.relative.toLowerCase() }));
}

export function filterFiles(files: ReturnType<typeof indexFiles>, query: string): SearchFile[] {
  const words = query.toLowerCase().trim().split(/\s+/);
  const first = words[0]!;
  const matches: SearchFile[][] = [[], [], []];
  for (const { file, name, path } of files) {
    if (!words.every((word) => path.includes(word))) continue;
    matches[name.startsWith(first) ? 0 : name.includes(first) ? 1 : 2]!.push(file);
  }
  return matches.flat();
}

export const validName = (name: string) => !!name && name !== '.' && name !== '..' && !/[\/\\\0]/.test(name);

function documentFocus(): void {
  restoreFocus(document.querySelector<HTMLElement>('body.viewing #preview'));
}

class Explorer {
  private title = el('span', { className: 'explorer-label' });
  private up = el('button', { type: 'button', textContent: '↑', ariaLabel: 'Go to parent folder', title: 'Go to parent folder' });
  private shut = el('button', { type: 'button', textContent: '×', ariaLabel: 'Close File Explorer', title: `Close (${keyLabel('Mod-Shift-e')})` });
  private header = el('header', {}, this.title, this.up, this.shut);
  private emptyButton = el('button', { type: 'button', textContent: 'Open Folder…' });
  private empty = el('div', { className: 'explorer-empty' }, 'Choose a folder to explore.', this.emptyButton);
  private filter = el('input', { placeholder: 'Filter files', spellcheck: false, ariaLabel: 'Filter files', role: 'combobox' });
  private tree = el('div', { id: 'explorer-tree', role: 'tree', ariaLabel: 'Files and folders', tabIndex: 0 });
  private spacer = el('div', { role: 'presentation' });
  private drawn = el('div', { role: 'presentation' });
  private name = el('input', { spellcheck: false });
  private editRow = el('div', { className: 'explorer-row explorer-edit', hidden: true }, this.name);
  private status = el('div', { className: 'explorer-status', role: 'status', hidden: true });
  private grip = el('div', { className: 'explorer-grip', role: 'separator', ariaLabel: 'Resize File Explorer', tabIndex: 0 });
  private panel = el('aside', { id: 'explorer', ariaLabel: 'File Explorer', hidden: true },
    this.header, this.empty, this.filter, this.tree, this.status, this.grip);
  private menu?: HTMLElement;
  private root: string | null = null;
  private parent: string | null = null;
  private width = DEFAULT_WIDTH;
  private selected?: string;
  private rows: Row[] = [];
  private listings = new Map<string, Listing>();
  private expanded = new Set<string>();
  private revealed = new Map<string, string>();
  private loaded = new Map<string, number>();
  private pending = new Map<string, Promise<void>>();
  private revision = 0;
  private rootRequest = 0;
  private queryRequest = 0;
  private walk?: Promise<Walk>;
  private files?: { index: ReturnType<typeof indexFiles>; limited: boolean };
  private results: SearchFile[] = [];
  private searchTimer?: number;
  private treePosition?: { path?: string; scroll: number };
  private edit?: InlineEdit;

  constructor() {
    this.tree.append(this.spacer);
    this.spacer.append(this.drawn, this.editRow);
    this.filter.setAttribute('aria-controls', this.tree.id);
    this.grip.setAttribute('aria-orientation', 'vertical');
    this.grip.setAttribute('aria-valuemin', String(MIN_WIDTH));
    this.grip.setAttribute('aria-valuemax', String(MAX_WIDTH));
    this.setWidth(typeof explorerSession.explorerWidth === 'number' && Number.isFinite(explorerSession.explorerWidth)
      ? explorerSession.explorerWidth : DEFAULT_WIDTH);
    this.tree.onscroll = () => this.draw();
    this.filter.oninput = () => {
      this.cancelEdit(false);
      void this.search(true);
    };
    this.emptyButton.onclick = () => void openFolder();
    this.up.onclick = () => { if (this.parent) void this.setRoot(this.parent); };
    this.shut.onclick = () => this.close();
    this.tree.onmousedown = (e) => {
      if (e.button === 0 && this.rowAt(e.target)) e.preventDefault();
    };
    this.tree.onclick = (e) => {
      const row = this.rowAt(e.target);
      if (!row) return;
      this.cancelEdit(false);
      this.focus();
      this.pick(row, mod(e));
    };
    this.panel.oncontextmenu = (e) => {
      if (!this.root || e.target === this.name || e.target === this.filter || this.menu?.contains(e.target as Node)) return;
      e.preventDefault();
      this.openMenu(this.rowAt(e.target), e.clientX, e.clientY);
    };
    this.panel.onkeydown = (e) => this.key(e);
    this.name.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter') void this.commitEdit();
      else if (e.key === 'Escape') { if (!this.edit?.busy) this.cancelEdit(); }
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    this.grip.onpointerdown = (e) => this.resize(e);
    this.grip.ondblclick = () => this.setWidth(DEFAULT_WIDTH, true);
    this.grip.onkeydown = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home') return;
      this.setWidth(e.key === 'Home' ? DEFAULT_WIDTH : this.width + (e.key === 'ArrowLeft' ? -16 : 16), true);
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('pointerdown', (e) => {
      if (this.menu && !this.menu.contains(e.target as Node)) this.closeMenu(false);
    }, true);
    window.addEventListener('focus', () => void this.refresh());
    const resize = new ResizeObserver(() => this.draw());
    resize.observe(this.tree);
    document.body.append(this.panel);
  }

  private focus(): void {
    const list = settings().explorerFilter ? this.filter : this.tree;
    (this.root ? list : this.emptyButton).focus({ preventScroll: true });
  }

  private close(): void {
    this.closeMenu(false);
    this.cancelEdit(false);
    ++this.rootRequest;
    this.panel.hidden = true;
    document.body.classList.remove('exploring');
    documentFocus();
  }

  async toggle(): Promise<void> {
    if (!this.panel.hidden) this.close();
    else await this.show();
  }

  async show(infer = true): Promise<void> {
    const reopening = this.panel.hidden;
    this.panel.hidden = false;
    document.body.classList.add('exploring');
    this.rebuild();
    this.focus();
    if (!infer) return;
    if (!this.root) {
      const turn = ++this.rootRequest;
      const path = currentPath();
      const saved = explorerSession.folder;
      // The folder used last, unless the open file lives somewhere else.
      const folder = typeof saved === 'string' && saved && (!path || under(path, saved)) ? saved : path && await parentOf(path);
      if (folder && turn === this.rootRequest) await this.setRoot(folder);
    } else if (reopening) await this.refresh();
  }

  async setRoot(folder: string, takeFocus = true): Promise<void> {
    const turn = ++this.rootRequest;
    this.closeMenu(false);
    this.cancelEdit(false);
    if (!samePath(folder, this.root)) {
      this.root = folder;
      this.parent = null;
      this.listings.clear();
      this.loaded.clear();
      this.expanded.clear();
      this.revealed.clear();
      this.selected = undefined;
      this.treePosition = undefined;
      this.filter.value = '';
      this.scrollTo(0);
      explorerSession.folder = folder;
      void saveSession();
    }
    this.rebuild();
    if (takeFocus) this.focus();
    const [parent] = await Promise.all([parentOf(folder), this.refresh()]);
    if (turn !== this.rootRequest) return;
    this.parent = parent || null;
    this.up.disabled = !this.parent;
  }

  private async list(folder: string, force = false): Promise<void> {
    const pending = this.pending.get(folder);
    if (pending) return pending;
    if (!force && this.loaded.get(folder) === this.revision) return;
    const turn = this.revision;
    const task = invoke<Entry[]>('explorer_list', {
      folder, showHidden: settings().explorerHidden, reveal: this.revealed.get(folder),
    }).then(sortEntries).catch(() => null).then((entries) => {
      if (turn !== this.revision) return;
      this.listings.set(folder, entries);
      this.loaded.set(folder, turn);
      this.pending.delete(folder);
    });
    this.pending.set(folder, task);
    await task;
  }

  private async listExpanded(folder: string, force = false): Promise<void> {
    const turn = this.revision;
    await this.list(folder, force);
    if (turn !== this.revision) return;
    await Promise.all((this.listings.get(folder) ?? [])
      .filter((entry) => entry.directory && this.expanded.has(entry.path))
      .map((entry) => this.listExpanded(entry.path, force)));
  }

  async refresh(): Promise<void> {
    if (!this.root || this.panel.hidden) return;
    const turn = ++this.revision;
    this.pending.clear();
    this.walk = this.files = undefined;
    if (!settings().explorerFilter) {
      this.filter.value = '';
      if (document.activeElement === this.filter) this.tree.focus({ preventScroll: true });
    }
    const search = this.search(false);
    await this.listExpanded(this.root, true);
    if (turn === this.revision) {
      for (const [path, version] of this.loaded) {
        if (version === turn) continue;
        this.listings.delete(path);
        this.loaded.delete(path);
      }
      this.rebuild();
    }
    await search;
  }

  documentUpdated(path: string | null, saved?: boolean): void {
    if (this.panel.hidden) return;
    if (path && !this.root) {
      const request = ++this.rootRequest;
      void parentOf(path).then((parent) => {
        if (parent && request === this.rootRequest) void this.setRoot(parent, false);
      });
    } else if (saved && path && this.root && under(path, this.root)) void this.refresh();
    else this.draw();
  }

  async reveal(path: string): Promise<void> {
    const turn = ++this.rootRequest;
    const parent = await parentOf(path);
    if (!parent || turn !== this.rootRequest) return;
    if (!this.root || !under(path, this.root)) {
      const showing = this.setRoot(parent);
      const request = this.rootRequest;
      await showing;
      if (request !== this.rootRequest) return;
    }
    const root = this.root;
    if (!root || !under(path, root)) return;
    const request = this.rootRequest;
    const chain = [{ parent, child: path }];
    for (let folder = parent; !samePath(folder, root);) {
      const up = await parentOf(folder);
      if (!up || request !== this.rootRequest) return;
      chain.unshift({ parent: up, child: folder });
      folder = up;
    }
    this.cancelEdit(false);
    this.filter.value = '';
    await this.search(true);
    if (request !== this.rootRequest) return;
    let folder = root;
    for (const { child } of chain) {
      this.revealed.set(folder, child);
      await this.list(folder, true);
      if (request !== this.rootRequest) return;
      const entry = this.listings.get(folder)?.find((item) => samePath(item.path, child));
      if (!entry || !entry.directory) break;
      this.expanded.add(entry.path);
      folder = entry.path;
    }
    this.rebuild();
    this.selectPath(path);
  }

  private get query(): string { return this.filter.value.trim(); }

  private async search(reset: boolean): Promise<void> {
    const turn = ++this.queryRequest;
    clearTimeout(this.searchTimer);
    const query = this.query;
    if (!query || !this.root) {
      this.setStatus('');
      const position = this.treePosition;
      this.treePosition = undefined;
      if (position) this.selected = position.path;
      this.rebuild();
      if (position) this.scrollTo(position.scroll);
      return;
    }
    if (!this.treePosition) this.treePosition = { path: this.selected, scroll: this.tree.scrollTop };
    if (reset) {
      this.selected = undefined;
      this.scrollTo(0);
    }
    if (!this.files) {
      if (reset) {
        this.results = [];
        this.rebuild();
      }
      this.searchTimer = window.setTimeout(() => this.setStatus('Looking…'), 150);
      const walk = this.walk ??= invoke<Walk>('explorer_walk', { folder: this.root, showHidden: settings().explorerHidden });
      try {
        const { files, limited } = await walk;
        if (turn !== this.queryRequest) return;
        this.files = { index: indexFiles(files), limited };
      } catch {
        if (turn !== this.queryRequest) return;
        this.walk = undefined;
        clearTimeout(this.searchTimer);
        this.results = [];
        this.rebuild();
        this.setStatus("Can't search this folder");
        return;
      }
    }
    clearTimeout(this.searchTimer);
    this.results = filterFiles(this.files.index, query);
    this.rebuild();
    this.setStatus(this.files.limited ? 'Search reached its depth or file limit' : this.results.length ? '' : 'No matching files');
  }

  private setStatus(message: string): void {
    this.status.textContent = message;
    this.status.hidden = !message;
  }

  private rebuild(): void {
    this.header.hidden = this.tree.hidden = !this.root;
    this.filter.hidden = !this.root || !settings().explorerFilter;
    this.empty.hidden = !!this.root;
    this.filter.setAttribute('aria-expanded', String(!!this.root));
    this.title.textContent = this.root ? baseName(this.root.replace(/[\\/]$/, '')) || this.root : '';
    this.title.title = this.root ?? '';
    this.up.disabled = !this.parent;
    if (!this.root) this.rows = [];
    else if (!this.query) this.rows = treeRows(this.root, this.listings, this.expanded, this.edit);
    else this.rows = this.results.flatMap((entry, i, all): Row[] => this.edit?.entry?.path === entry.path
      ? [{ edit: true, level: 1 }, ...(this.edit.error ? [{ message: this.edit.error, level: 1 }] : [])]
      : [{ entry, parent: entry.parent, level: 1, position: i + 1, count: all.length, folder: entry.folder }]);
    if (!this.edit && this.selectedIndex() === -1) this.selected = this.rows.find((row): row is EntryRow => 'entry' in row)?.entry.path;
    this.spacer.style.height = `${this.rows.length * ROW}px`;
    const edit = this.rows.findIndex((row) => 'edit' in row);
    this.editRow.hidden = edit < 0;
    if (edit >= 0) this.place(this.editRow, edit, this.rows[edit]!.level);
    this.draw();
  }

  private place(node: HTMLElement, index: number, level: number): void {
    node.style.top = `${index * ROW}px`;
    node.style.paddingInlineStart = `${8 + Math.min(level - 1, 20) * 14}px`;
  }

  private draw(): void {
    if (this.panel.hidden) return;
    const first = Math.max(0, Math.floor(this.tree.scrollTop / ROW) - 3);
    const height = this.tree.clientHeight || 260;
    const end = Math.min(this.rows.length, Math.ceil((this.tree.scrollTop + height) / ROW) + 3);
    const current = currentPath();
    let active = '';
    this.drawn.replaceChildren(...this.rows.slice(first, end).flatMap((row, i) => {
      const index = first + i;
      if ('edit' in row) return [];
      if ('message' in row) {
        const node = el('div', { className: 'explorer-row explorer-muted', role: 'presentation' }, row.message);
        this.place(node, index, row.level);
        return node;
      }
      const { entry } = row;
      const isSelected = entry.path === this.selected;
      const isOpen = samePath(entry.path, current);
      const node = el('div', {
        id: `explorer-row-${index}`, className: 'explorer-row', role: 'treeitem',
        ariaSelected: String(isSelected), title: entry.path,
      });
      node.dataset.index = String(index);
      node.setAttribute('aria-level', String(row.level));
      node.setAttribute('aria-posinset', String(row.position));
      node.setAttribute('aria-setsize', String(row.count));
      if (entry.directory) node.setAttribute('aria-expanded', String(this.expanded.has(entry.path)));
      if (isSelected) active = node.id;
      if (isOpen) node.setAttribute('aria-current', 'true');
      if (!entry.directory && !supported.has(fileExtension(entry.name))) node.classList.add('explorer-muted');
      const marker = el('span', { className: 'explorer-chevron', ariaHidden: 'true' });
      if (entry.directory) marker.textContent = '›';
      node.append(marker, el('span', { className: 'explorer-label' }, entry.name));
      if (row.folder) node.append(el('small', { className: 'explorer-folder' }, row.folder));
      this.place(node, index, row.level);
      return node;
    }));
    for (const control of [this.filter, this.tree]) {
      if (active) control.setAttribute('aria-activedescendant', active);
      else control.removeAttribute('aria-activedescendant');
    }
  }

  private scrollTo(top: number): void {
    this.tree.scrollTop = top;
    this.draw();
  }

  private selectedIndex(): number {
    return this.rows.findIndex((row) => 'entry' in row && row.entry.path === this.selected);
  }

  private selectPath(path: string): void {
    const index = this.rows.findIndex((row) => 'entry' in row && samePath(row.entry.path, path));
    if (index >= 0) this.selectIndex(index);
  }

  private selectIndex(index: number, scroll = true): void {
    const row = this.rows[index];
    if (!row || !('entry' in row)) return;
    this.selected = row.entry.path;
    if (scroll) this.scrollRow(index);
    else this.draw();
  }

  private scrollRow(index: number): void {
    const height = this.tree.clientHeight || 260;
    this.scrollTo(Math.min(index * ROW, Math.max(this.tree.scrollTop, (index + 1) * ROW - height)));
  }

  private rowAt(target: EventTarget | null): EntryRow | undefined {
    const node = (target as Element | null)?.closest?.<HTMLElement>('[data-index]');
    const row = node && this.rows[Number(node.dataset.index)];
    return row && 'entry' in row ? row : undefined;
  }

  private async toggleFolder(path: string): Promise<void> {
    if (this.expanded.delete(path)) {
      this.rebuild();
      return;
    }
    this.expanded.add(path);
    this.rebuild();
    await this.listExpanded(path);
    this.rebuild();
  }

  private pick(row: EntryRow, newWindow: boolean): void {
    this.selected = row.entry.path;
    if (row.entry.directory) void this.toggleFolder(row.entry.path);
    else if (newWindow) {
      const request: OpenRequest = { path: row.entry.path, view: false };
      void invoke('new_window', { request }).catch((err) => notice(String(err)));
      this.draw();
    } else void this.openDocument(row.entry.path);
  }

  private async openDocument(path: string): Promise<void> {
    const alreadyOpen = samePath(path, currentPath());
    if (!alreadyOpen) await openFile(path);
    if (samePath(path, currentPath()) && this.panel.contains(document.activeElement)) {
      if (document.body.classList.contains('viewing')) (await import('./preview')).leaveView(alreadyOpen);
      else documentFocus();
    }
    this.draw();
  }

  private key(e: KeyboardEvent): void {
    if (e.isComposing || e.target === this.name || this.menu?.contains(e.target as Node)) return;
    const index = this.selectedIndex();
    const selected = this.rows[index] as EntryRow | undefined;
    const arrows = ['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];
    if (e.key === 'Escape') {
      if (this.edit) this.cancelEdit();
      else if (this.filter.value) {
        this.filter.value = '';
        void this.search(true);
      } else this.close();
    } else if (e.key === 'F2' && selected) {
      void this.startEdit('rename', selected);
    } else if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') {
      const anchor = (selected && document.getElementById(`explorer-row-${index}`)) || this.title;
      const bounds = anchor.getBoundingClientRect();
      this.openMenu(selected, bounds.left + 12, bounds.bottom);
    } else if (e.target === this.tree && settings().explorerFilter && !mod(e) && !e.altKey && e.key.length === 1) {
      this.focus();
      if (this.root) {
        this.filter.setRangeText(e.key, this.filter.selectionStart ?? 0, this.filter.selectionEnd ?? 0, 'end');
        void this.search(true);
      }
    } else if (e.target !== this.tree && e.target !== this.filter) return;
    else if (e.key === 'Enter' && selected) this.pick(selected, mod(e));
    else if (mod(e) || e.altKey || e.shiftKey) return;
    else if (e.key === 'ArrowRight' && !this.query) {
      if (selected?.entry.directory) {
        if (this.expanded.has(selected.entry.path)) {
          if (this.rows[index + 1]?.level === selected.level + 1) this.selectIndex(index + 1);
        } else void this.toggleFolder(selected.entry.path);
      }
    } else if (e.key === 'ArrowLeft' && !this.query) {
      if (selected?.entry.directory && this.expanded.has(selected.entry.path)) void this.toggleFolder(selected.entry.path);
      else if (selected) this.selectPath(selected.parent);
    } else if (arrows.includes(e.key)) {
      const step = Math.max(1, Math.floor((this.tree.clientHeight || 260) / ROW));
      const offsets: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -step, PageDown: step };
      const last = this.rows.length - 1;
      const target = e.key === 'Home' ? 0 : e.key === 'End' ? last : Math.max(0, Math.min(last, index + offsets[e.key]!));
      let next = target;
      // Skip unreadable-folder messages without trapping the selection above them.
      const delta = ['ArrowDown', 'PageDown', 'Home'].includes(e.key) ? 1 : -1;
      while (this.rows[next] && !('entry' in this.rows[next]!)) next += delta;
      if (!this.rows[next]) {
        next = target - delta;
        while (this.rows[next] && !('entry' in this.rows[next]!)) next -= delta;
      }
      this.selectIndex(next);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  private openMenu(row: EntryRow | undefined, x: number, y: number): void {
    if (!this.root) return;
    this.closeMenu(false);
    if (row) this.selectPath(row.entry.path);
    const items: [string, () => void][] = [
      ['New File', () => void this.startEdit('file', row)],
      ['New Folder', () => void this.startEdit('folder', row)],
    ];
    if (row) {
      items.push(['Rename', () => void this.startEdit('rename', row)]);
      if (!row.entry.directory) items.push(['Open in New Window', () => this.pick(row, true)]);
      const run = (action: Promise<void>) => void action.catch((err) => notice(String(err)));
      items.push([mac ? 'Reveal in Finder' : 'Show in File Manager', () => run(revealItemInDir(row.entry.path))]);
      if (navigator.clipboard?.writeText) items.push(['Copy Path', () => run(navigator.clipboard.writeText(row.entry.path))]);
    }
    const menu = this.menu = el('div', { className: 'explorer-menu', role: 'menu', ariaLabel: 'File actions' });
    const buttons = items.map(([label, run]) => el('button', {
      type: 'button', role: 'menuitem', tabIndex: -1,
      onclick: () => { this.closeMenu(true); run(); },
    }, label));
    menu.append(...buttons);
    menu.addEventListener('focusout', (e) => {
      if (!menu.contains(e.relatedTarget as Node | null)) this.closeMenu(false);
    });
    menu.onkeydown = (e) => {
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        buttons[(index + (e.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      } else if (e.key === 'Escape' || e.key === 'Tab') this.closeMenu(true);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    this.panel.append(menu);
    menu.style.left = `${Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4))}px`;
    buttons[0]?.focus({ preventScroll: true });
  }

  private closeMenu(focus: boolean): void {
    const menu = this.menu;
    if (!menu) return;
    this.menu = undefined;
    menu.remove();
    if (focus) this.focus();
  }

  private async startEdit(kind: EditKind, row?: EntryRow): Promise<void> {
    if (!this.root || this.edit?.busy || kind === 'rename' && !row) return;
    const root = this.root;
    const parent = kind === 'rename' ? row!.parent : row?.entry.directory ? row.entry.path : row?.parent ?? root;
    const entry = kind === 'rename' ? row!.entry : undefined;
    const edit = this.edit = { kind, parent, entry, busy: false, error: '' };
    if (!entry) {
      this.filter.value = '';
      await this.search(true);
      const path = [];
      for (let folder: string | null = parent; folder && !samePath(folder, root); folder = await parentOf(folder)) {
        if (this.edit !== edit) return;
        path.unshift(folder);
      }
      for (const folder of path) this.expanded.add(folder);
      this.rebuild();
      await this.listExpanded(root);
    }
    if (this.edit !== edit) return;
    this.name.value = entry?.name ?? '';
    this.name.disabled = false;
    this.name.setAttribute('aria-label', entry ? `Rename ${entry.name}` : kind === 'file' ? 'New file name' : 'New folder name');
    this.rebuild();
    const index = this.rows.findIndex((item) => 'edit' in item);
    if (index < 0) return this.cancelEdit();
    this.scrollRow(index);
    this.name.focus({ preventScroll: true });
    const ext = entry && !entry.directory ? extension.exec(this.name.value) : null;
    this.name.setSelectionRange(0, ext?.index || this.name.value.length);
  }

  private cancelEdit(focus = true): void {
    if (!this.edit) return;
    this.edit = undefined;
    this.rebuild();
    if (focus) this.focus();
  }

  private async commitEdit(): Promise<void> {
    const edit = this.edit;
    if (!edit || edit.busy) return;
    const { entry, parent: folder, kind } = edit;
    const name = this.name.value;
    if (!name.trim() || name === entry?.name) return this.cancelEdit();
    if (!validName(name)) {
      edit.error = 'Enter a single file or folder name.';
      this.rebuild();
      return;
    }
    const next = kind === 'file' && !extension.test(name)
      ? `${name}.${formatFor(null, settings().defaultFormat).extensions[0]}` : name;
    edit.busy = this.name.disabled = true;
    let path: string;
    try {
      if (entry) {
        path = await changeFiles(async () => {
          const renamed = await invoke<string>('explorer_rename', { folder, name: next, oldName: entry.name });
          const move = (old: string) => samePath(old, entry.path) || (entry.directory && under(old, entry.path))
            ? renamed + old.slice(entry.path.length) : old;
          this.expanded = new Set([...this.expanded].map(move));
          this.revealed = new Map([...this.revealed].map(([parent, child]) => [move(parent), move(child)]));
          followRename(move);
          return renamed;
        });
      } else {
        path = await invoke<string>(`explorer_create_${kind}`, { folder, name: next });
      }
    } catch (err) {
      if (this.edit === edit) {
        edit.busy = this.name.disabled = false;
        edit.error = String(err);
        this.rebuild();
        this.name.focus({ preventScroll: true });
      }
      return;
    }
    const active = this.edit === edit;
    if (active) this.cancelEdit();
    await this.refresh();
    if (active && !this.panel.hidden) {
      this.selectPath(path);
      if (kind === 'file') await this.openDocument(path);
    }
  }

  private setWidth(width: number, save = false): void {
    this.width = Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width)));
    document.body.style.setProperty('--explorer-width', `${this.width}px`);
    this.grip.setAttribute('aria-valuenow', String(this.width));
    if (save) {
      explorerSession.explorerWidth = this.width;
      void saveSession();
    }
  }

  private resize(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.grip.setPointerCapture(e.pointerId);
    const start = this.panel.getBoundingClientRect().width;
    this.grip.onpointermove = (move) => this.setWidth(start + move.clientX - e.clientX);
    this.grip.onlostpointercapture = () => {
      this.grip.onpointermove = this.grip.onlostpointercapture = null;
      this.setWidth(this.width, true);
    };
  }
}

let explorer: Explorer | undefined;
const panel = () => (explorer ??= new Explorer());

export const toggleExplorer = () => panel().toggle();
export const refreshExplorer = () => explorer?.refresh();
export const documentUpdated = (path: string | null, saved?: boolean) => explorer?.documentUpdated(path, saved);

export async function openFolder(path?: string): Promise<void> {
  const chosen = path ?? await open({ directory: true, multiple: false });
  if (typeof chosen !== 'string') return;
  await panel().show(false);
  await panel().setRoot(chosen);
}

export async function revealCurrent(): Promise<void> {
  const path = currentPath();
  const view = panel();
  await view.show();
  if (path) await view.reveal(path);
}
