import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { createEditor } from './editor';
import { confirmDiscard, initFiles, markChanged, newFile, openFile, saveFile, saveSession } from './files';
import { formatFor } from './formats/registry';
import { shortcut } from './keys';
import { applySettings, loadSettings } from './settings';
import { applyTheme, pickTheme } from './theme';

const boot = window.__TEXTIO__;
const settings = loadSettings(boot.settings);
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => pickTheme(settings.mode, boot.themes, systemDark.matches);

applySettings(settings);
applyTheme(theme());

const editor = createEditor(document.getElementById('editor')!, settings.wordWrap);
editor.onUpdate((update) => {
  if (update.docChanged) markChanged();
});

let format = formatFor(null);
const source = {
  editor,
  format: () => format,
  options: () => ({ math: settings.math, frontMatter: settings.showFrontMatter }),
};

// The view and the status line load the first time they are called up.
let preview: typeof import('./preview') | undefined;
let status: typeof import('./status') | undefined;

async function loadMode(): Promise<void> {
  const wanted = format;
  const mode = wanted.mode ? (await wanted.mode()).default : [];
  if (format === wanted) editor.setLanguage(mode);
}

initFiles(editor, (path) => {
  format = formatFor(path);
  void loadMode();
  void preview?.refreshView();
  status?.refreshStatus();
});

const actions: Record<string, () => unknown> = {
  'Mod-n': newFile,
  'Mod-o': () => openFile(),
  'Mod-s': () => saveFile(),
  'Mod-Shift-s': () => saveFile(true),
  'Mod-e': async () => (preview ??= await import('./preview')).toggleView(source),
  'Mod-/': async () => (status ??= await import('./status')).toggleStatus(source),
};

// Capture, so these win over the editor's own bindings for the same keys.
window.addEventListener(
  'keydown',
  (e) => {
    const action = actions[shortcut(e) ?? ''];
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    void action();
  },
  true,
);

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

const session = boot.session as { lastFile?: unknown; cursor?: unknown } | null;
if (typeof session?.lastFile === 'string') {
  await openFile(session.lastFile, typeof session.cursor === 'number' ? session.cursor : 0, true);
}

editor.view.focus();

if (boot.measure) {
  // A task queued from a frame callback runs right after that frame is painted,
  // so by then the editor is on screen and takes input.
  requestAnimationFrame(() => setTimeout(() => void invoke('startup_done')));
}
