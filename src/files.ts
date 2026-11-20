import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { message, open, save } from '@tauri-apps/plugin-dialog';
import type { Editor } from './editor';
import { notice } from './notice';

let editor: Editor;
/** Called when another document is shown or the document gets a new path. */
let documentChanged: (path: string | null) => void;
let path: string | null = null;
let dirty = false;
/** The file used CRLF line ends when it was read, so it is written back that way. */
let crlf = false;
/** The files opened or saved last, newest first. */
let recent: string[] = [];

const RECENT_MAX = 10;

export const baseName = (p: string) => p.split(/[\\/]/).pop() || p;

export const windowTitle = (p: string | null, unsaved: boolean) =>
  (p ? baseName(p) : 'Untitled') + (unsaved ? ' •' : '');

function setDirty(value: boolean, force = false): void {
  if (value === dirty && !force) return;
  dirty = value;
  void getCurrentWindow().setTitle(windowTitle(path, dirty));
}

export function initFiles(e: Editor, onDocument: typeof documentChanged, recentFiles: unknown = []): void {
  editor = e;
  documentChanged = onDocument;
  recent = Array.isArray(recentFiles) ? recentFiles.filter((p) => typeof p === 'string').slice(0, RECENT_MAX) : [];
  setDirty(false, true);
  documentChanged(path);
}

export const markChanged = () => setDirty(true);

export const currentPath = (): string | null => path;

/** Remembers the open file and cursor so the next start can reopen them. */
export function saveSession(): Promise<void> {
  const cursor = editor.view.state.selection.main.head;
  // A failed write only loses the cursor position, so it isn't worth a notice.
  return invoke<void>('save_session', { session: { lastFile: path, cursor, recent } }).catch(console.warn);
}

export const recentFiles = (): readonly string[] => recent;

export function clearRecent(): void {
  recent = [];
  void saveSession();
}

function remember(p: string | null): void {
  if (p) recent = [p, ...recent.filter((other) => other !== p)].slice(0, RECENT_MAX);
}

function show(text: string, cursor: number, p: string | null): void {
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
  } catch (err) {
    if (create && err === 'not found') show('', 0, chosen);
    else if (!quiet) notice(`Can't open ${baseName(chosen)}: ${err}`);
  }
}

/** Saves the document, asking for a path when it has none or `as` is set.
    Returns false when the user cancels or the write fails. */
export async function saveFile(as = false): Promise<boolean> {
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
  if (moved) documentChanged(path);
  return true;
}
