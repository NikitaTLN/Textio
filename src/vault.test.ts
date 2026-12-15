import { beforeEach, expect, test, vi } from 'vitest';

const files = ['Notes/plan.md', 'Images/shot 1.png', 'Archive/2025/plan.md', 'Images/й.png'];
const asked = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: { path?: string; folder?: string }) => {
    asked(cmd);
    if (cmd === 'is_file') return args.path === '/home/vault/.obsidian/app.json';
    return { files: files.map((relative) => ({ path: `${args.folder}/${relative}`, relative })), limited: false };
  },
}));

beforeEach(() => {
  vi.resetModules();
  asked.mockClear();
});
const find = async (name: string, doc: string | null) => (await import('./vault')).findInVault(name, doc);

test.each([
  ['shot 1.png', '/home/vault/Images/shot 1.png'],
  ['SHOT 1.PNG', '/home/vault/Images/shot 1.png'],
  ['plan.md', '/home/vault/Notes/plan.md'],
  ['2025/plan.md', '/home/vault/Archive/2025/plan.md'],
  ['й.png', '/home/vault/Images/й.png'],
  ['lan.md', null],
  ['../vault/plan.md', null],
])('%s is found by name anywhere in the vault', async (name, path) => {
  expect(await find(name, '/home/vault/Notes/Deep/note.md')).toBe(path);
});

test('outside a vault nothing is searched', async () => {
  expect(await find('plan.md', '/home/other/note.md')).toBeNull();
  expect(await find('plan.md', null)).toBeNull();
  expect(asked).not.toHaveBeenCalledWith('explorer_walk');
});

test('many pictures in a note look through the vault once', async () => {
  await Promise.all(['a.png', 'b.png', 'shot 1.png'].map((name) => find(name, '/home/vault/note.md')));
  expect(asked.mock.calls.filter(([cmd]) => cmd === 'explorer_walk').length).toBe(1);
});
