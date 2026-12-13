import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { message, open, save } from '@tauri-apps/plugin-dialog';
import type { Editor } from './editor';
import { notice } from './notice';

let editor: Editor;
/** Called when another document is shown or the document gets a new path. */
let documentChanged: (path: string | null, saved?: boolean) => void;
let path: string | null = null;
let dirty = false;
/** The file used CRLF line ends when it was read, so it is written back that way. */
let crlf = false;
/** When the file was last changed on disk, as far as this window knows. */
let diskTime: number | null = null;
/** The file changed on disk and the user hasn't dealt with it yet. */
let conflict = false;
/** The files opened or saved last, newest first. */
let recent: string[] = [];
export const explorerSession: { folder?: unknown; explorerWidth?: unknown } = {};
let diskChange: Promise<unknown> | undefined;

const RECENT_MAX = 10;

export const baseName = (p: string) => p.split(/[\\/]/).pop() || p;

export const windowTitle = (p: string | null, unsaved: boolean) =>
  (p ? baseName(p) : 'Untitled') + (unsaved ? ' •' : '');

function setDirty(value: boolean, force = false): void {
  if (value === dirty && !force) return;
  dirty = value;
  void getCurrentWindow().setTitle(windowTitle(path, dirty));
}

export function initFiles(
  e: Editor,
  onDocument: typeof documentChanged,
  session?: { recent?: unknown; folder?: unknown; explorerWidth?: unknown } | null,
): void {
  editor = e;
  documentChanged = onDocument;
  const recentFiles = session?.recent;
  recent = Array.isArray(recentFiles) ? recentFiles.filter((p) => typeof p === 'string').slice(0, RECENT_MAX) : [];
  explorerSession.folder = session?.folder;
  explorerSession.explorerWidth = session?.explorerWidth;
  setDirty(false, true);
  documentChanged(path);
}

export const markChanged = () => setDirty(true);

export const currentPath = (): string | null => path;

const modified = (p: string) => invoke<number | null>('file_modified', { path: p }).catch(() => null);

/** Notes the file's state on disk after this window read or wrote it. */
async function synced(p: string): Promise<void> {
  const time = await modified(p);
  if (p !== path) return;
  diskTime = time;
  conflict = false;
}

async function reload(): Promise<void> {
  const p = path;
  if (!p) return;
  try {
    show(await invoke<string>('read_file', { path: p }), editor.view.state.selection.main.head, p);
    await synced(p);
  } catch (err) {
    notice(`Can't reload ${baseName(p)}: ${err}`);
  }
}

/** Looks whether another program changed the open file. If so, a quiet notice
    offers to reload it; nothing is reloaded on its own. */
export async function checkDisk(): Promise<void> {
  const p = path;
  if (!p || diskChange) return;
  const time = await modified(p);
  if (p !== path || diskChange || time === diskTime) return;
  diskTime = time;
  conflict = true;
  const name = baseName(p);
  if (time === null) notice(`${name} was moved or deleted. Save to write it again.`);
  else notice(`${name} changed on disk.${dirty ? ' Reloading drops your unsaved changes.' : ''}`, { label: 'Reload', run: () => void reload() });
}

/** Saves on its own: only a document that has a file and unsaved changes, and
    never over a change on disk the user hasn't seen to. */
export const autosave = (): Promise<boolean> | false => path !== null && dirty && !conflict && saveFile();

/** Remembers the open file and cursor so the next start can reopen them. */
export function saveSession(): Promise<void> {
  const cursor = editor.view.state.selection.main.head;
  // A failed write only loses the cursor position, so it isn't worth a notice.
  return invoke<void>('save_session', { session: { lastFile: path, cursor, recent, ...explorerSession } }).catch(console.warn);
}

export const recentFiles = (): readonly string[] => recent;

export function clearRecent(): void {
  recent = [];
  void saveSession();
}

function remember(p: string | null): void {
  if (p) recent = [p, ...recent.filter((other) => other !== p)].slice(0, RECENT_MAX);
}

/** Updates paths after a disk rename without reloading the document. */
export function followRename(move: (old: string) => string): void {
  recent = [...new Set(recent.map(move))];
  const next = path && move(path);
  if (next !== path) {
    path = next;
    setDirty(dirty, true);
    documentChanged(path);
  }
  void saveSession();
}

function show(text: string, cursor: number, p: string | null): void {
  diskTime = null;
  conflict = false;
  crlf = text.includes('\r\n');
  editor.setDoc(text, cursor);
  path = p;
  remember(p);
  setDirty(false, true);
  void saveSession();
  documentChanged(path);
}

/** Asks what to do with unsaved changes. Returns false when the user cancels. */
export async function confirmDiscard(): Promise<boolean> {
  if (!dirty) return true;
  const buttons = { yes: 'Save', no: "Don't Save", cancel: 'Cancel' };
  const answer = await message(`Save the changes to ${path ? baseName(path) : 'Untitled'}?`, {
    title: 'Textio',
    kind: 'warning',
    buttons,
  });
  if (answer === buttons.yes) return saveFile();
  return answer === buttons.no;
}

export async function newFile(): Promise<void> {
  if (await confirmDiscard()) show('', 0, null);
}

/** True for a window that has nothing in it yet: no file, no text, no changes. */
export const pristine = (): boolean => path === null && !dirty && editor.view.state.doc.length === 0;

export interface OpenOptions {
  /** Where to put the cursor. */
  cursor?: number;
  /** Don't show a notice when the file can't be read. */
  quiet?: boolean;
  /** Start an empty document at this path when the file doesn't exist yet. */
  create?: boolean;
}

/** Opens `p`, or asks which file to open. */
export async function openFile(p?: string, { cursor = 0, quiet = false, create = false }: OpenOptions = {}): Promise<void> {
  if (!(await confirmDiscard())) return;
  const chosen = p ?? (await open({ multiple: false, directory: false }));
  if (typeof chosen !== 'string') return;
  try {
    show(await invoke<string>('read_file', { path: chosen }), cursor, chosen);
    await synced(chosen);
  } catch (err) {
    if (create && err === 'not found') show('', 0, chosen);
    else if (!quiet) notice(`Can't open ${baseName(chosen)}: ${err}`);
  }
}

/** A save queued during an explorer rename must use the renamed path. */
export function changeFiles<T>(run: () => Promise<T>): Promise<T> {
  const next = diskChange ? diskChange.then(run, run) : run();
  diskChange = next;
  const clear = () => { if (diskChange === next) diskChange = undefined; };
  void next.then(clear, clear);
  return next;
}

/** Saves the document, asking for a path when it has none or `as` is set.
    Returns false when the user cancels or the write fails. */
export const saveFile = (as = false): Promise<boolean> => changeFiles(() => writeFile(as));

async function writeFile(as: boolean): Promise<boolean> {
  let target = path;
  if (as || !target) {
    target = await save({ defaultPath: path ?? 'Untitled.md' });
    if (!target) return false;
  }
  const doc = editor.view.state.doc;
  try {
    await invoke('write_file', { path: target, text: doc.sliceString(0, doc.length, crlf ? '\r\n' : '\n') });
  } catch (err) {
    notice(`Can't save ${baseName(target)}: ${err}`);
    return false;
  }
  const moved = target !== path;
  path = target;
  remember(target);
  // Anything typed while the write was running is still unsaved.
  setDirty(editor.view.state.doc !== doc, true);
  void saveSession();
  await synced(target);
  if (moved) documentChanged(path, true);
  return true;
}
