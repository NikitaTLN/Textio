import { invoke } from '@tauri-apps/api/core';

type Found = { path: string; relative: string };

// One file system can spell é as one sign and another as two.
const plain = (path: string) => path.normalize('NFC').replace(/\\/g, '/').toLowerCase();
const parent = (path: string) => path.replace(/[\\/]+[^\\/]*$/, '');

/** The Obsidian vault a document is in: the closest folder above it that has
    Obsidian's settings. */
async function vaultOf(documentPath: string): Promise<string | null> {
  for (let folder = parent(documentPath); folder && folder !== parent(folder); folder = parent(folder)) {
    if (await invoke<boolean>('is_file', { path: `${folder}/.obsidian/app.json` })) return folder;
  }
  return null;
}

// A note can hold many pictures. They share one look through the vault.
const lists = new Map<string, Promise<Found[]>>();

function files(vault: string): Promise<Found[]> {
  let list = lists.get(vault);
  if (!list) {
    list = invoke<{ files: Found[] }>('explorer_walk', { folder: vault, showHidden: false }).then((walk) => walk.files);
    lists.set(vault, list);
    setTimeout(() => lists.delete(vault), 3000);
  }
  return list;
}

/** Finds the file `[[name]]` means, as Obsidian does: anywhere in the vault,
    and the one closest to the top when several have that name. */
export async function findInVault(name: string, documentPath: string | null): Promise<string | null> {
  if (!documentPath) return null;
  try {
    const vault = await vaultOf(documentPath);
    if (!vault) return null;
    const wanted = `/${plain(name).replace(/^\/+/, '')}`;
    const depth = (file: Found) => plain(file.relative).split('/').length;
    const found = (await files(vault)).filter((file) => `/${plain(file.relative)}`.endsWith(wanted));
    return found.sort((a, b) => depth(a) - depth(b))[0]?.path ?? null;
  } catch {
    return null;
  }
}
