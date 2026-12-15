import { open } from '@tauri-apps/plugin-dialog';
import { groups } from './buttons';
import type { Editor } from './editor';
import { currentPath } from './files';
import { applyFormat, canFormat, insertImage, insertTable, type Command } from './formatting';
import type { Format } from './formats/registry';
import { notice } from './notice';
import { settings } from './settings';

// The same pictures the view can show.
const images = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'ico'];

/** The way from a document to a file, with `/` between folders. A file that
    shares nothing with the document's place keeps its full path. */
export function relativePath(path: string, document: string | null): string {
  const windows = /^(?:[a-z]:[\\/]|\\\\)/i.test(path);
  const split = (p: string) => (windows ? p.replaceAll('\\', '/') : p).split('/');
  const to = split(path);
  if (document === null) return to.join('/');
  const from = split(document).slice(0, -1);
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared++;
  if (shared < 2) return to.join('/');
  return [...from.slice(shared).map(() => '..'), ...to.slice(shared)].join('/');
}

/** Runs a formatting command on the open document. */
export async function formatText(
  { editor, format }: { editor: Editor; format: () => Format },
  command: Command,
  table?: { columns: number; rows: number },
): Promise<void> {
  const { view } = editor;
  const { id, name } = format();
  if (!canFormat(id, command)) {
    const label = groups.flatMap(({ buttons }) => buttons).find((button) => button.command === command)?.label ?? 'This';
    notice(`${label} isn't available in ${name}.`);
  } else if (command === 'image') {
    const document = currentPath();
    const path = await open({ multiple: false, directory: false, filters: [{ name: 'Images', extensions: images }] });
    // The system can open another document while the dialog is up.
    if (typeof path === 'string' && currentPath() === document) insertImage(view, format().id, relativePath(path, document));
  } else if (table) {
    insertTable(view, id, table.columns, table.rows);
  } else {
    applyFormat(view, id, command, settings().math);
  }
  view.focus();
}
