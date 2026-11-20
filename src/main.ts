import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { Action } from './actions';
import { createEditor } from './editor';
import {
  baseName,
  clearRecent,
  confirmDiscard,
  initFiles,
  markChanged,
  newFile,
  openFile,
  pristine,
  recentFiles,
  saveFile,
  saveSession,
} from './files';
import { formatFor, formats, type Format } from './formats/registry';
import { shortcut } from './keys';
import { initSettings, onSettingChange, setSetting, settings } from './settings';
import { applyTheme, pickTheme } from './theme';

const boot = window.__TEXTIO__;
initSettings(boot.settings, (all) => void invoke('save_settings', { settings: all }).catch(console.warn));

const systemDark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => pickTheme(settings().mode, boot.themes, systemDark.matches);
applyTheme(theme());

const editor = createEditor(document.getElementById('editor')!, settings().wordWrap);
editor.onUpdate((update) => {
  if (update.docChanged) markChanged();
});

let format = formatFor(null);
const source = {
  editor,
  format: () => format,
  options: () => ({ math: settings().math, frontMatter: settings().showFrontMatter }),
};

// Everything below the editor loads the first time it is called up.
let preview: typeof import('./preview') | undefined;
let status: typeof import('./status') | undefined;

async function setFormat(next: Format): Promise<void> {
  format = next;
  void preview?.refreshView();
  status?.refreshStatus();
  const mode = next.mode ? (await next.mode()).default : [];
  if (format === next) editor.setLanguage(mode);
}

async function toggleView(): Promise<void> {
  await (preview ??= await import('./preview')).toggleView(source);
}

async function setView(on: boolean): Promise<void> {
  if ((preview?.viewing() ?? false) !== on) await toggleView();
}

/** Opens a file the command line or the OS asked for: here when this window
    is still empty, in a new window when it isn't. */
async function openRequest(request: OpenRequest): Promise<void> {
  if (!pristine()) return void invoke('new_window', { request });
  await openFile(request.path, { create: true });
  await setView(request.view);
}

/** Takes the files the OS handed to the running app, one at a time. */
async function openPending(): Promise<void> {
  for (let request; (request = await invoke<OpenRequest | null>('take_open_request')); ) await openRequest(request);
}

async function showStatus(): Promise<void> {
  (status ??= await import('./status')).setStatus(source, settings().statusLine);
}

async function find(replace: boolean): Promise<void> {
  if (preview?.viewing()) await toggleView();
  (await import('./find')).find(editor, replace);
}

async function applyVim(): Promise<void> {
  const on = settings().vimKeys;
  const keys = on
    ? (await import('./vim')).vimKeys({ save: () => saveFile(), close: () => getCurrentWindow().close() })
    : [];
  if (settings().vimKeys === on) editor.setKeys(keys);
}

const zoom = (by: number) => setSetting('zoom', Math.min(3, Math.max(0.5, Math.round((settings().zoom + by) * 10) / 10)));

// Every action in the app. The command palette lists them all.
const fixed: Action[] = [
  { title: 'New', keys: ['Mod-n'], run: newFile },
  { title: 'Open…', keys: ['Mod-o'], run: () => openFile() },
  { title: 'Save', keys: ['Mod-s'], run: () => saveFile() },
  { title: 'Save As…', keys: ['Mod-Shift-s'], run: () => saveFile(true) },
  { title: 'New Window', keys: ['Mod-Shift-n'], run: () => invoke('new_window', { request: null }) },
  { title: 'Switch Between Edit and View', keys: ['Mod-e'], run: toggleView },
  { title: 'Find', keys: ['Mod-f'], run: () => find(false) },
  { title: 'Replace', keys: ['Mod-Alt-f', 'Mod-h'], run: () => find(true) },
  { title: 'Command Palette', keys: ['Mod-k'], run: palette },
  { title: 'Toggle Status Line', keys: ['Mod-/'], run: () => setSetting('statusLine', !settings().statusLine) },
  { title: 'Toggle Vim Keys', run: () => setSetting('vimKeys', !settings().vimKeys) },
  { title: 'Zoom In', keys: ['Mod-=', 'Mod-Shift-+'], run: () => zoom(0.1) },
  { title: 'Zoom Out', keys: ['Mod--'], run: () => zoom(-0.1) },
  { title: 'Reset Zoom', keys: ['Mod-0'], run: () => setSetting('zoom', 1) },
  ...formats.map((f) => ({ title: `Format: ${f.name}`, run: () => setFormat(f) })),
];

const actions = (): Action[] => [
  ...fixed,
  ...recentFiles().map((path) => ({ title: `Open Recent: ${baseName(path)}`, run: () => openFile(path) })),
  ...(recentFiles().length ? [{ title: 'Clear Recent Files', run: clearRecent }] : []),
];

async function palette(): Promise<void> {
  (await import('./palette')).togglePalette(actions());
}

// Capture, so these win over the editor's own bindings for the same keys.
window.addEventListener(
  'keydown',
  (e) => {
    const keys = shortcut(e);
    const action = keys && fixed.find((a) => a.keys?.includes(keys));
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    void action.run();
  },
  true,
);

onSettingChange((key) => {
  if (key === 'vimKeys') void applyVim();
  if (key === 'statusLine') void showStatus();
});

systemDark.addEventListener('change', () => {
  applyTheme(theme());
  void invoke('set_background', { color: theme().colors.background });
});

window.addEventListener('blur', () => void saveSession());

void getCurrentWindow().onCloseRequested(async (event) => {
  // Wait for the write: the process may end as soon as the window is gone.
  if (await confirmDiscard()) await saveSession();
  else event.preventDefault();
});

void getCurrentWebview().onDragDropEvent((event) => {
  const dropped = event.payload.type === 'drop' && event.payload.paths[0];
  if (dropped) void openFile(dropped);
});

const session = boot.session as { lastFile?: unknown; cursor?: unknown; recent?: unknown } | null;
initFiles(editor, (path) => void setFormat(formatFor(path)), session?.recent);
if (boot.open) {
  await openRequest(boot.open);
} else if (boot.restore && typeof session?.lastFile === 'string') {
  await openFile(session.lastFile, { cursor: typeof session.cursor === 'number' ? session.cursor : 0, quiet: true });
}

editor.view.focus();
if (settings().vimKeys) void applyVim();
if (settings().statusLine) void showStatus();

if (boot.measure) {
  // A task queued from a frame callback runs right after that frame is painted,
  // so by then the editor is on screen and takes input.
  requestAnimationFrame(() => setTimeout(() => void invoke('startup_done')));
}

// Files the OS hands to the running app: listen first, then take what came before.
await getCurrentWindow().listen('open-request', openPending);
void openPending();
