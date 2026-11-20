import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { createEditor } from './editor';
import { confirmDiscard, initFiles, markChanged, newFile, openFile, saveFile, saveSession } from './files';
import { shortcut } from './keys';
import { applySettings, loadSettings } from './settings';
import { applyTheme, pickTheme } from './theme';

const boot = window.__TEXTIO__;
const settings = loadSettings(boot.settings);
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => pickTheme(settings.mode, boot.themes, systemDark.matches);

applySettings(settings);
applyTheme(theme());

const editor = createEditor(document.getElementById('editor')!, settings.wordWrap, markChanged);
initFiles(editor);

const actions: Record<string, () => unknown> = {
  'Mod-n': newFile,
  'Mod-o': () => openFile(),
  'Mod-s': () => saveFile(),
  'Mod-Shift-s': () => saveFile(true),
};

window.addEventListener('keydown', (e) => {
  const action = actions[shortcut(e) ?? ''];
  if (!action) return;
  e.preventDefault();
  void action();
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
