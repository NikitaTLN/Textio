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
/** When each file was last written, by this window or by "another program". */
let times: Record<string, number>;
const elsewhere = (path: string, text: string) => {
  disk[path] = text;
  times[path] = (times[path] ?? 0) + 1;
};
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
  times = {};
  state = EditorState.create({ doc: '' });
  invoke.mockImplementation(async (command: string, args: { path: string; text: string }) => {
    if (command === 'read_file') {
      if (!(args.path in disk)) throw 'not found';
      return disk[args.path];
    }
    if (command === 'write_file') {
      if (args.path.startsWith('/readonly/')) throw 'Permission denied';
      elsewhere(args.path, args.text);
    }
    if (command === 'file_modified') return args.path in disk ? (times[args.path] ?? 0) : null;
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
    session: { lastFile: '/docs/unix.md', cursor: 4 },
    recentChange: { path: '/docs/unix.md' },
  });
});

test('restoring the last document leaves cleared recent files empty', async () => {
  await files.openFile('/docs/unix.md', { restore: true });
  expect(files.recentFiles()).toEqual([]);
  expect(invoke).toHaveBeenCalledWith('save_session', {
    session: { lastFile: '/docs/unix.md', cursor: 0 },
    recentChange: undefined,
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
  expect(documentChanged).toHaveBeenLastCalledWith('/docs/copy.adoc', true);
});

test('session saves preserve explorer fields before the explorer has loaded', async () => {
  const explorer = { folder: '/notes', explorerWidth: 315 };
  files.initFiles(editor, documentChanged, { ...explorer, recent: ['/docs/unix.md'] });
  await files.saveSession();
  expect(invoke).toHaveBeenLastCalledWith('save_session', {
    session: { lastFile: null, cursor: 0, ...explorer },
    recentChange: undefined,
  });
  expect(files.recentFiles()).toEqual(['/docs/unix.md']);
});

test.each([
  ['/docs/unix.md', '/docs/notes.md'],
  ['/docs', '/renamed'],
])('the open document follows a rename from %s to %s', async (from, to) => {
  await files.openFile('/docs/windows.md');
  await files.openFile('/docs/unix.md', { cursor: 4 });
  type('mine');
  const before = state;
  const old = '/docs/unix.md';
  const next = to + old.slice(from.length);
  elsewhere(old, 'an outside edit');
  await files.checkDisk();
  disk[next] = disk[old]!;
  times[next] = times[old]!;
  const readCount = invoke.mock.calls.filter(([cmd]) => cmd === 'read_file').length;
  files.followRename((p) => p === from || p.startsWith(from + '/') ? to + p.slice(from.length) : p);
  expect(files.currentPath()).toBe(next);
  expect(files.recentFiles()).toEqual([next, from === '/docs' ? '/renamed/windows.md' : '/docs/windows.md']);
  expect(title()).toBe(`${files.baseName(next)} •`);
  expect(state).toBe(before);
  expect(invoke.mock.calls.filter(([cmd]) => cmd === 'read_file')).toHaveLength(readCount);
  // The renamed list goes to Rust, which shares it with the other windows and the menu.
  await vi.waitFor(() => expect(invoke).toHaveBeenLastCalledWith('save_session', {
    session: expect.objectContaining({ lastFile: next, cursor: 4 }),
    recentChange: { recent: files.recentFiles() },
  }));
  expect(files.autosave()).toBe(false);
  await files.checkDisk();
  expect(notice).toHaveBeenCalledTimes(1);
});

test('a save queued behind a rename writes to the new path', async () => {
  await files.openFile('/docs/unix.md');
  type('mine');
  let renameDone!: () => void;
  const renamed = new Promise<void>((resolve) => { renameDone = resolve; });
  const operation = files.changeFiles(async () => {
    await renamed;
    files.followRename(() => '/docs/renamed.md');
  });
  const saving = files.saveFile();
  expect(disk['/docs/renamed.md']).toBeUndefined();
  renameDone();
  await operation;
  expect(await saving).toBe(true);
  expect(disk['/docs/renamed.md']).toContain('mine');
  expect(disk['/docs/unix.md']).not.toContain('mine');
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

test('a change on disk is offered as a reload, and nothing is reloaded on its own', async () => {
  await files.openFile('/docs/unix.md', { cursor: 4 });
  await files.checkDisk();
  expect(notice).not.toHaveBeenCalled();

  elsewhere('/docs/unix.md', 'one\ntwo\nfrom elsewhere\n');
  await files.checkDisk();
  expect(notice).toHaveBeenCalledWith('unix.md changed on disk.', expect.objectContaining({ label: 'Reload' }));
  expect(state.doc.toString()).toBe('one\ntwo\n');

  // The same change is announced once.
  await files.checkDisk();
  expect(notice).toHaveBeenCalledTimes(1);

  notice.mock.lastCall![1].run();
  await vi.waitFor(() => expect(state.doc.toString()).toBe('one\ntwo\nfrom elsewhere\n'));
  expect(state.selection.main.head).toBe(4);
  expect(title()).toBe('unix.md');
});

test('with unsaved changes, the notice says that reloading drops them', async () => {
  await files.openFile('/docs/unix.md');
  type('mine');
  elsewhere('/docs/unix.md', 'theirs');
  await files.checkDisk();
  expect(notice).toHaveBeenCalledWith(expect.stringContaining('drops your unsaved changes'), expect.anything());
  expect(state.doc.toString()).toBe('one\ntwo\nmine');
});

test('saving from this window is not a change on disk', async () => {
  await files.openFile('/docs/unix.md');
  type('three');
  await files.saveFile();
  await files.checkDisk();
  expect(notice).not.toHaveBeenCalled();
});

test('a file that was moved or deleted is reported once', async () => {
  await files.openFile('/docs/unix.md');
  delete disk['/docs/unix.md'];
  await files.checkDisk();
  await files.checkDisk();
  expect(notice).toHaveBeenCalledTimes(1);
  expect(notice).toHaveBeenCalledWith(expect.stringContaining('moved or deleted'));
});

test('autosave writes a changed document that has a file, and nothing else', async () => {
  type('untitled text');
  expect(await files.autosave()).toBe(false);
  expect(dialog.save).not.toHaveBeenCalled();

  dialog.message.mockResolvedValueOnce("Don't Save");
  await files.openFile('/docs/windows.md');
  expect(await files.autosave()).toBe(false);
  type('three');
  expect(await files.autosave()).toBe(true);
  expect(disk['/docs/windows.md']).toBe('one\r\ntwo\r\nthree');
  expect(title()).toBe('windows.md');
});

test('autosave never writes over a change on disk the user has not seen to', async () => {
  await files.openFile('/docs/unix.md');
  type('mine');
  elsewhere('/docs/unix.md', 'theirs');
  await files.checkDisk();
  expect(await files.autosave()).toBe(false);
  expect(disk['/docs/unix.md']).toBe('theirs');
  // Saving by hand is the user's decision, and settles it.
  expect(await files.saveFile()).toBe(true);
  expect(disk['/docs/unix.md']).toBe('one\ntwo\nmine');
  type('!');
  expect(await files.autosave()).toBe(true);
});

test('a clean document is replaced without asking', async () => {
  await files.openFile('/docs/unix.md');
  await files.openFile('/docs/windows.md');
  expect(dialog.message).not.toHaveBeenCalled();
});
