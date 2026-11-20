import { EditorState } from '@codemirror/state';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Editor } from './editor';

const invoke = vi.fn();
const setTitle = vi.fn();
const dialog = { message: vi.fn(), open: vi.fn(), save: vi.fn() };
const notice = vi.fn();
const documentChanged = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ setTitle }) }));
vi.mock('@tauri-apps/plugin-dialog', () => dialog);
vi.mock('./notice', () => ({ notice }));

let files: typeof import('./files');
let disk: Record<string, string>;
let state: EditorState;

/** Stands in for the editor: a real CodeMirror document without a DOM. */
const editor = {
  view: {
    get state() {
      return state;
    },
  },
  setDoc(doc: string, cursor = 0) {
    state = EditorState.create({ doc, selection: { anchor: cursor } });
  },
} as unknown as Editor;

function type(text: string): void {
  state = state.update({ changes: { from: state.doc.length, insert: text } }).state;
  files.markChanged();
}

const title = () => setTitle.mock.lastCall?.[0];

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  disk = { '/docs/unix.md': 'one\ntwo\n', '/docs/windows.md': 'one\r\ntwo\r\n' };
  state = EditorState.create({ doc: '' });
  invoke.mockImplementation(async (command: string, args: { path: string; text: string }) => {
    if (command === 'read_file') {
      if (!(args.path in disk)) throw 'not found';
      return disk[args.path];
    }
    if (command === 'write_file') {
      if (args.path.startsWith('/readonly/')) throw 'Permission denied';
      disk[args.path] = args.text;
    }
  });
  files = await import('./files');
  files.initFiles(editor, documentChanged);
});

test('the file name is the last part of a Unix or Windows path', () => {
  expect(files.baseName('/home/me/notes/todo.md')).toBe('todo.md');
  expect(files.baseName('C:\\Users\\me\\todo.md')).toBe('todo.md');
  expect(files.baseName('todo.md')).toBe('todo.md');
});

test('the title is the file name, with a dot when there are unsaved changes', async () => {
  expect(title()).toBe('Untitled');
  await files.openFile('/docs/unix.md');
  expect(title()).toBe('unix.md');
  type('three');
  expect(title()).toBe('unix.md •');
  await files.saveFile();
  expect(title()).toBe('unix.md');
});

test('saving keeps the line ends the file came with', async () => {
  await files.openFile('/docs/windows.md');
  type('three');
  await files.saveFile();
  expect(disk['/docs/windows.md']).toBe('one\r\ntwo\r\nthree');

  await files.openFile('/docs/unix.md');
  type('three');
  await files.saveFile();
  expect(disk['/docs/unix.md']).toBe('one\ntwo\nthree');
});

test('opening a file restores the cursor and remembers it for the next start', async () => {
  await files.openFile('/docs/unix.md', { cursor: 4 });
  expect(state.selection.main.head).toBe(4);
  expect(invoke).toHaveBeenCalledWith('save_session', {
    session: { lastFile: '/docs/unix.md', cursor: 4, recent: ['/docs/unix.md'] },
  });
});

test('a new document asks for a path on save, and cancelling saves nothing', async () => {
  type('hello');
  dialog.save.mockResolvedValueOnce(null);
  expect(await files.saveFile()).toBe(false);
  expect(title()).toBe('Untitled •');

  dialog.save.mockResolvedValueOnce('/docs/new.md');
  expect(await files.saveFile()).toBe(true);
  expect(disk['/docs/new.md']).toBe('hello');
  expect(title()).toBe('new.md');
});

test('save as writes to the new path and leaves the old file alone', async () => {
  await files.openFile('/docs/unix.md');
  type('three');
  dialog.save.mockResolvedValueOnce('/docs/copy.md');
  await files.saveFile(true);
  expect(disk['/docs/copy.md']).toBe('one\ntwo\nthree');
  expect(disk['/docs/unix.md']).toBe('one\ntwo\n');
  expect(title()).toBe('copy.md');
});

test('a failed save keeps the changes marked unsaved and says why', async () => {
  type('hello');
  dialog.save.mockResolvedValueOnce('/readonly/a.md');
  expect(await files.saveFile()).toBe(false);
  expect(title()).toBe('Untitled •');
  expect(notice).toHaveBeenCalledWith(expect.stringContaining('Permission denied'));
});

test('a file that cannot be read leaves the current document in place', async () => {
  await files.openFile('/docs/unix.md');
  await files.openFile('/docs/missing.md');
  expect(state.doc.toString()).toBe('one\ntwo\n');
  expect(title()).toBe('unix.md');
  expect(notice).toHaveBeenCalledWith(expect.stringContaining('missing.md'));
});

test('a file that does not exist yet can start as a new document at that path', async () => {
  expect(files.pristine()).toBe(true);
  await files.openFile('/docs/later.md', { create: true });
  expect(title()).toBe('later.md');
  expect(files.pristine()).toBe(false);
  expect(notice).not.toHaveBeenCalled();
  type('first words');
  expect(await files.saveFile()).toBe(true);
  expect(dialog.save).not.toHaveBeenCalled();
  expect(disk['/docs/later.md']).toBe('first words');
});

test('a window stops being pristine once it has text', () => {
  type('x');
  expect(files.pristine()).toBe(false);
});

test('unsaved changes: Cancel keeps the document', async () => {
  await files.openFile('/docs/unix.md');
  type('three');
  dialog.message.mockResolvedValueOnce('Cancel');
  await files.newFile();
  expect(state.doc.toString()).toBe('one\ntwo\nthree');
  expect(disk['/docs/unix.md']).toBe('one\ntwo\n');
});

test("unsaved changes: Don't Save drops them", async () => {
  await files.openFile('/docs/unix.md');
  type('three');
  dialog.message.mockResolvedValueOnce("Don't Save");
  await files.newFile();
  expect(state.doc.toString()).toBe('');
  expect(disk['/docs/unix.md']).toBe('one\ntwo\n');
  expect(title()).toBe('Untitled');
});

test('unsaved changes: Save writes them first', async () => {
  await files.openFile('/docs/unix.md');
  type('three');
  dialog.message.mockResolvedValueOnce('Save');
  await files.openFile('/docs/windows.md');
  expect(disk['/docs/unix.md']).toBe('one\ntwo\nthree');
  expect(title()).toBe('windows.md');
});

test('unsaved changes: a failed Save does not go on to discard them', async () => {
  type('hello');
  dialog.message.mockResolvedValueOnce('Save');
  dialog.save.mockResolvedValueOnce('/readonly/a.md');
  await files.openFile('/docs/unix.md');
  expect(state.doc.toString()).toBe('hello');
});

test('the app hears about a new document and a new path, but not a plain save', async () => {
  expect(documentChanged).toHaveBeenLastCalledWith(null);
  await files.openFile('/docs/unix.md');
  expect(documentChanged).toHaveBeenLastCalledWith('/docs/unix.md');
  type('three');
  await files.saveFile();
  expect(documentChanged).toHaveBeenCalledTimes(2);
  dialog.save.mockResolvedValueOnce('/docs/copy.adoc');
  await files.saveFile(true);
  expect(documentChanged).toHaveBeenLastCalledWith('/docs/copy.adoc');
});

test('recent files are newest first, without repeats, and at most ten', async () => {
  await files.openFile('/docs/unix.md');
  await files.openFile('/docs/windows.md');
  await files.openFile('/docs/unix.md');
  expect(files.recentFiles()).toEqual(['/docs/unix.md', '/docs/windows.md']);
  for (let i = 0; i < 12; i++) {
    disk[`/docs/${i}.md`] = '';
    await files.openFile(`/docs/${i}.md`);
  }
  expect(files.recentFiles()).toHaveLength(10);
  expect(files.recentFiles()[0]).toBe('/docs/11.md');
  files.clearRecent();
  expect(files.recentFiles()).toEqual([]);
});

test('a clean document is replaced without asking', async () => {
  await files.openFile('/docs/unix.md');
  await files.openFile('/docs/windows.md');
  expect(dialog.message).not.toHaveBeenCalled();
});
