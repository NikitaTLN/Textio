// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const invoke = vi.fn();
const dialog = vi.fn();
const openFile = vi.fn();
let current: string | null;
const explorerSession: { folder: string; explorerWidth?: number } = { folder: '/root' };

vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/path', () => ({ dirname: async (path: string) => path.slice(0, path.lastIndexOf('/')) || '/' }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: dialog }));
vi.mock('./files', () => ({
  baseName: (path: string) => path.slice(path.lastIndexOf('/') + 1),
  currentPath: () => current,
  explorerSession,
  followRename: vi.fn(),
  openFile,
  saveSession: vi.fn(),
}));

let explorer: typeof import('./explorer');
const file = (name: string, parent = '/root') => ({ path: `${parent}/${name}`, name, directory: false });
const folder = (name: string, parent = '/root') => ({ ...file(name, parent), directory: true });
const drafts = folder('Drafts');
const entry = file('inside.md', drafts.path);
const first = file('Note 2.md');
const last = file('note 10.md');
const searchFile = (name: string, folder = '', root = '/root') => ({
  ...file(name, folder ? `${root}/${folder}` : root),
  parent: folder ? `${root}/${folder}` : root,
  folder,
  relative: folder ? `${folder}/${name}` : name,
});

const filter = () => document.querySelector<HTMLInputElement>('#explorer > input')!;
const row = (name: string) => Array.from(document.querySelectorAll('[role=treeitem]')).find((el) => el.getAttribute('title')?.endsWith('/' + name));
const selected = () => document.querySelector('[role=treeitem][aria-selected=true]')?.getAttribute('title');
const press = (key: string) => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const query = (value: string) => {
  filter().value = value;
  filter().dispatchEvent(new Event('input'));
};

function later<T>() {
  let finish!: (value: T) => void;
  const response = new Promise<T>((resolve) => { finish = resolve; });
  return { response, finish };
}

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubGlobal('ResizeObserver', class { observe() {} });
  document.body.innerHTML = '<div class="cm-content" tabindex="0"></div>';
  document.body.className = '';
  explorerSession.folder = '/root';
  current = null;
  openFile.mockImplementation(async (path: string) => { current = path; });
  invoke.mockImplementation(async (command: string, args: { folder: string }) => {
    if (command === 'explorer_list') return args.folder === drafts.path ? [entry] : [last, drafts, first];
    if (command === 'explorer_walk') return { files: [searchFile(entry.name, 'Drafts')], limited: false };
  });
  explorer = await import('./explorer');
});

afterEach(async () => {
  const panel = document.querySelector<HTMLElement>('#explorer');
  if (panel && !panel.hidden) {
    filter().focus();
    await explorer.toggleExplorer();
  }
  vi.unstubAllGlobals();
});

test('natural sorting puts folders first and numbers in order without case distinctions', () => {
  const another = folder('a second folder');
  expect(explorer.sortEntries([last, drafts, first, another])).toEqual([another, drafts, first, last]);
});

test('the tree contains only entries with expanded ancestors and errors for unreadable folders', () => {
  const child = folder('Child', drafts.path);
  const unreadable = folder('Unreadable');
  const listings = new Map([
    ['/root', [drafts, unreadable, first]],
    [drafts.path, [child, entry]],
    [child.path, [file('nested.txt', child.path)]],
    [unreadable.path, null],
  ]);
  const labels = (expand: Set<string>) => explorer.treeRows('/root', listings, expand)
    .map((row) => 'entry' in row ? [row.entry.name, row.level] : 'message' in row ? row.message : 'edit');
  expect(labels(new Set([child.path]))).toEqual([['Drafts', 1], ['Unreadable', 1], ['Note 2.md', 1]]);
  expect(labels(new Set([drafts.path, child.path, unreadable.path]))).toEqual([
    ['Drafts', 1], ['Child', 2], ['nested.txt', 3], ['inside.md', 2], ['Unreadable', 1], "Can't read this folder", ['Note 2.md', 1],
  ]);
});

test('the filter matches every word and ranks name prefixes, name matches, and folder matches', () => {
  const prefix = searchFile('MEETING 2.md', '2025');
  const anotherPrefix = searchFile('meeting 10.md', '2025');
  const name = searchFile('prep-meeting.md', '2025');
  const location = searchFile('schedule.md', '2025/meeting');
  const mismatch = searchFile('meeting.md', '2026');
  const indexed = explorer.indexFiles([location, anotherPrefix, name, mismatch, prefix]);
  expect(explorer.filterFiles(indexed, '  meeting 2025 ')).toEqual([prefix, anotherPrefix, name, location]);
});

test('names must be a single file or folder name', () => {
  for (const name of ['', '.', '..', 'a/b', 'a\\b', 'a\0b']) expect(explorer.validName(name)).toBe(false);
  for (const name of ['read me.md', 'draft', 'ébauche.org', '.hidden']) expect(explorer.validName(name)).toBe(true);
});

test('arrows select and expand, and Enter opens a file without closing the explorer', async () => {
  await explorer.toggleExplorer();
  expect(document.activeElement).toBe(filter());
  expect(selected()).toBe(drafts.path);
  expect(row('Drafts')?.getAttribute('aria-expanded')).toBe('false');
  press('ArrowRight');
  await vi.waitFor(() => expect(row('inside.md')?.getAttribute('aria-level')).toBe('2'));
  expect(row('Drafts')?.getAttribute('aria-expanded')).toBe('true');
  press('ArrowRight');
  expect(selected()).toBe(entry.path);
  press('ArrowLeft');
  expect(selected()).toBe(drafts.path);
  press('ArrowLeft');
  expect(row('inside.md')).toBeUndefined();
  press('ArrowDown');
  expect(selected()).toBe(first.path);
  press('ArrowDown');
  expect(selected()).toBe(last.path);
  press('ArrowUp');
  expect(selected()).toBe(first.path);
  press('Enter');
  await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector('.cm-content')));
  expect(openFile).toHaveBeenCalledWith(first.path);
  expect(document.querySelector('#explorer')?.hasAttribute('hidden')).toBe(false);
  filter().focus();
  press('Escape');
  expect(document.querySelector('#explorer')?.hasAttribute('hidden')).toBe(true);
});

test('a late listing after changing roots cannot replace the new tree', async () => {
  const old = later<ReturnType<typeof file>[]>();
  invoke.mockImplementation((cmd: string, args: { folder: string }) => {
    if (cmd === 'explorer_list') return args.folder === '/root' ? old.response : Promise.resolve([file('new.md', '/other')]);
  });
  const opening = explorer.toggleExplorer();
  dialog.mockResolvedValue('/other');
  await explorer.openFolder();
  old.finish([file('stale.md')]);
  await opening;
  expect(row('new.md')).toBeTruthy();
  expect(row('stale.md')).toBeUndefined();
});

test('late walks cannot overwrite results after changing the query or root', async () => {
  const old = later<{ files: ReturnType<typeof searchFile>[]; limited: boolean }>();
  const fresh = later<{ files: ReturnType<typeof searchFile>[]; limited: boolean }>();
  invoke.mockImplementation(async (cmd: string, args: { folder: string }) => {
    if (cmd === 'explorer_list') return [file('browse.md', args.folder)];
    if (cmd === 'explorer_walk') return args.folder === '/root' ? old.response : fresh.response;
  });
  await explorer.toggleExplorer();
  query('stale');
  dialog.mockResolvedValue('/other');
  await explorer.openFolder();
  query('stale');
  query('fresh');
  fresh.finish({ files: [searchFile('stale.md', '', '/other'), searchFile('fresh.md', '', '/other')], limited: false });
  await vi.waitFor(() => expect(row('fresh.md')).toBeTruthy());
  old.finish({ files: [searchFile('stale.md')], limited: true });
  await Promise.resolve();
  expect(row('stale.md')).toBeUndefined();
  expect(row('fresh.md')).toBeTruthy();
  press('Escape');
  expect(row('browse.md')).toBeTruthy();
});

const rootName = () => document.querySelector('#explorer header .explorer-label')?.textContent;

test('the explorer opens on the folder used last when the open file is inside it', async () => {
  current = entry.path;
  await explorer.toggleExplorer();
  expect(rootName()).toBe('root');
});

test("the explorer opens on the open file's folder when that file is outside the folder used last", async () => {
  current = '/elsewhere/note.md';
  await explorer.toggleExplorer();
  expect(rootName()).toBe('elsewhere');
  expect(explorerSession.folder).toBe('/elsewhere');
});

test('the shortcut closes the explorer wherever the keyboard is', async () => {
  await explorer.toggleExplorer();
  document.querySelector<HTMLElement>('.cm-content')!.focus();
  await explorer.toggleExplorer();
  expect(document.querySelector<HTMLElement>('#explorer')!.hidden).toBe(true);
});

test('without the filter field the tree takes the keys', async () => {
  (await import('./settings')).setSettings({ explorerFilter: false });
  await explorer.toggleExplorer();
  expect(filter().hidden).toBe(true);
  expect(document.activeElement?.getAttribute('role')).toBe('tree');
  const before = selected();
  press('ArrowDown');
  expect(selected()).not.toBe(before);
  press('x');
  expect(filter().value).toBe('');
});
