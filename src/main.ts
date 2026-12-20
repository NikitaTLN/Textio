import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { Action } from './actions';
import type { Command } from './formatting';
import { createEditor, type EditorOptions } from './editor';
import {
  adoptRecent,
  autosave,
  baseName,
  checkDisk,
  clearRecent,
  confirmDiscard,
  currentPath,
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
import { isMac, keyLabel, shortcut } from './keys';
import { adoptSettings, initSettings, onSettingChange, setSetting, settings } from './settings';
import { notice } from './notice';
import { applyTheme, pickTheme, validateTheme, type Theme } from './theme';

const boot = window.__TEXTIO__;
const appWindow = getCurrentWindow();
let savingSettings = Promise.resolve();
initSettings(boot.settings, (all) => {
  savingSettings = savingSettings.then(() => invoke<void>('save_settings', { settings: all })).catch(console.warn);
});

const systemDark = matchMedia('(prefers-color-scheme: dark)');
const slots = ['light', 'dark'] as const;
let themes = boot.themes;
// A theme that fails the schema check is not applied: its slot gets a built-in one.
for (const slot of slots) {
  const problem = validateTheme(themes[slot]);
  if (!problem) continue;
  boot.notices.push(`The theme "${settings()[`${slot}Theme`]}" can't be used: ${problem}.`);
  themes[slot] = await invoke<Theme>('load_theme', { id: slot === 'light' ? 'paper' : 'ink' });
}
const theme = () => pickTheme(settings().mode, themes, systemDark.matches);
applyTheme(theme());

const reserveToolbar = () => document.body.classList.toggle('tools', !settings().zen);
reserveToolbar();

let editorOptions: EditorOptions = settings();
const editor = createEditor(document.getElementById('editor')!, editorOptions);

const formatOf = (path: string | null) => formatFor(path, settings().defaultFormat);
let format = formatOf(null);
const source = {
  editor,
  format: () => format,
  options: () => ({ math: settings().math, frontMatter: settings().showFrontMatter }),
};

// Everything below the editor loads the first time it is called up.
let preview: typeof import('./preview') | undefined;
let status: typeof import('./status') | undefined;
let toolbar: typeof import('./toolbar') | undefined;
let explorer: typeof import('./explorer') | undefined;
const loadExplorer = async () => (explorer ??= await import('./explorer'));

let starting = true;
let language: Format['mode'];
const loadingLanguages = new Set<NonNullable<Format['mode']>>();
async function applyLanguage(): Promise<void> {
  const load = format.mode;
  if (language === load) return;
  if (!load || !editor.view.state.doc.length) {
    if (language) {
      language = undefined;
      editor.setLanguage([]);
    }
    return;
  }
  if (loadingLanguages.has(load)) return;
  loadingLanguages.add(load);
  try {
    const { default: mode } = await load();
    if (format.mode !== load) return;
    language = load;
    editor.setLanguage(mode);
  } finally {
    loadingLanguages.delete(load);
  }
}

let autosaveTimer: number | undefined;
editor.onUpdate((update) => {
  if (!update.docChanged) return;
  if (!starting && !update.startState.doc.length && format.mode && update.state.doc.length) void applyLanguage();
  markChanged();
  clearTimeout(autosaveTimer);
  if (settings().autosave) autosaveTimer = window.setTimeout(autosave, settings().autosaveDelay * 1000);
});

function setFormat(next: Format): void {
  format = next;
  void preview?.refreshView();
  status?.refreshStatus();
  toolbar?.refreshToolbar();
  if (!starting) void applyLanguage();
}

let loadingView = false;

async function toggleView(): Promise<void> {
  closePanels();
  if (!preview) {
    loadingView = !loadingView;
    if (!loadingView) return editor.view.focus();
    const { doc } = editor.view.state;
    preview = await import('./preview');
    if (!loadingView) return;
    loadingView = false;
    if (doc !== editor.view.state.doc) return;
  }
  await preview.toggleView(source);
}

async function setView(on: boolean): Promise<void> {
  if ((preview?.viewing() ?? false) !== on) await toggleView();
}

/** Open a requested file or folder here if the window is still empty. */
async function openRequest(request: OpenRequest): Promise<void> {
  if (!pristine()) return void invoke('new_window', { request });
  if ('folder' in request) return (await loadExplorer()).openFolder(request.path);
  await openFile(request.path, { create: true });
  await setView(request.view);
  // At once: pictures that load during a smooth scroll would move its target.
  if (request.id && preview?.viewing()) preview.scrollToId(request.id, 'instant');
}

/** Takes the requests the OS handed to the running app, one at a time. */
async function openPending(): Promise<void> {
  for (let request; (request = await invoke<OpenRequest | null>('take_open_request')); ) await openRequest(request);
}

// The one button that stays in Zen mode: an eye to read the document, code
// brackets to go back to its text. Which icon shows follows the mode, in
// style.css.
const modeButton = document.createElement('button');
modeButton.id = 'mode';
modeButton.type = 'button';
modeButton.title = `Switch between edit and view (${keyLabel('Mod-e')})`;
modeButton.setAttribute('aria-label', 'Switch between edit and view');
modeButton.innerHTML =
  '<svg class="to-view" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>' +
  '<svg class="to-edit" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></svg>';
modeButton.hidden = !settings().modeButton;
modeButton.onclick = () => void toggleView();
// The button sits outside both scrollers. Let the wheel keep working after
// a click without intercepting pinch-to-zoom or browser zoom shortcuts.
modeButton.addEventListener('wheel', (event) => {
  if (event.ctrlKey || event.metaKey) return;
  const pane = document.querySelector<HTMLElement>('body.viewing > #preview') ?? editor.view.scrollDOM;
  const line = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? parseFloat(getComputedStyle(pane).lineHeight) : 1;
  const page = event.deltaMode === WheelEvent.DOM_DELTA_PAGE;
  pane.scrollBy({
    left: event.deltaX * (page ? pane.clientWidth : line),
    top: event.deltaY * (page ? pane.clientHeight : line),
    behavior: 'instant',
  });
}, { passive: true });
document.body.append(modeButton);

// WebKit can leave the gutter empty until a page overflows. Measure the
// system scrollbar independently so the button stays put in both modes.
if (typeof ResizeObserver !== 'undefined') {
  const bar = document.createElement('span');
  bar.id = 'scrollbar';
  document.body.append(bar);
  new ResizeObserver(() => {
    const width = bar.offsetWidth - bar.clientWidth;
    document.body.style.setProperty('--scrollbar', width ? `${width}px` : '');
  }).observe(bar);
}

async function showStatus(): Promise<void> {
  (status ??= await import('./status')).setStatus(source, settings().statusLine);
}

const focusDocument = () =>
  preview?.viewing() ? document.getElementById('preview')?.focus({ preventScroll: true }) : editor.view.focus();

async function showToolbar(): Promise<void> {
  if (settings().zen) return toolbar?.refreshToolbar();
  toolbar ??= await import('./toolbar');
  toolbar.showToolbar({
    actions: fixed,
    format: () => format,
    insertTable: (columns, rows) => write('table', { columns, rows }),
    focus: focusDocument,
  });
}

async function toggleZen(): Promise<void> {
  const zen = !settings().zen;
  if (zen && document.body.classList.contains('exploring')) await explorer?.toggleExplorer();
  setSetting('zen', zen);
  if (zen) notice(`Zen mode. Press ${keyLabel('Mod-.')} to bring the toolbar back.`);
}

/** Runs a formatting command on the text. */
async function write(command: Command, table?: { columns: number; rows: number }): Promise<void> {
  // A shortcut works while a dialog is open too.
  if (document.querySelector('body > [role="dialog"]')) return;
  if (preview?.viewing()) return notice('Switch to the editor to change the text.');
  await (await import('./format-text')).formatText(source, command, table);
}

async function find(replace: boolean): Promise<void> {
  closePanels();
  loadingView = false;
  if (preview?.viewing()) void preview.toggleView(source);
  const target = replace ? 'replace' : 'find';
  pending = target;
  const search = await import('./find');
  if (pending !== target) return;
  pending = undefined;
  search.find(editor, replace);
}

/** Turns focus mode and typewriter scrolling on or off, as the settings say. */
async function applyWriting(): Promise<void> {
  const { focusMode, typewriter } = settings();
  if (!focusMode && !typewriter) return editor.setWriting([]);
  const aids = await import('./writing');
  editor.setWriting([settings().focusMode ? aids.focusMode : [], settings().typewriter ? aids.typewriter : []]);
}

async function exportHtml(): Promise<void> {
  await (await import('./export')).exportHtml(source, currentPath());
}

async function applyVim(): Promise<void> {
  const on = settings().vimKeys;
  const keys = on
    ? (await import('./vim')).vimKeys({ save: () => saveFile(), close: () => getCurrentWindow().close() })
    : [];
  if (settings().vimKeys === on) editor.setKeys(keys);
}

const pad = (by: number) => setSetting('paddingX', Math.min(300, Math.max(0, settings().paddingX + by)));

const zoom = (by: number) => setSetting('zoom', Math.min(3, Math.max(0.5, Math.round((settings().zoom + by) * 10) / 10)));

// Every action in the app. The command palette lists them all.
const fixed: Action[] = [
  { title: 'New', keys: ['Mod-n'], run: newFile },
  { title: 'Open…', keys: ['Mod-o'], run: () => openFile() },
  { title: 'Toggle File Explorer', keys: ['Mod-Shift-e'], run: async () => (await loadExplorer()).toggleExplorer() },
  { title: 'Open Folder…', run: async () => (await loadExplorer()).openFolder() },
  { title: 'Reveal Current File in Explorer', run: async () => (await loadExplorer()).revealCurrent() },
  { title: 'Save', keys: ['Mod-s'], run: () => saveFile() },
  { title: 'Save As…', keys: ['Mod-Shift-s'], run: () => saveFile(true) },
  { title: 'Export as HTML…', run: exportHtml },
  { title: 'New Window', keys: ['Mod-Shift-n'], run: () => invoke('new_window', { request: null }) },
  { title: 'Switch Between Edit and View', keys: ['Mod-e'], run: toggleView },
  { title: 'Find', keys: ['Mod-f'], run: () => find(false) },
  { title: 'Replace', keys: isMac ? ['Mod-Alt-f'] : ['Mod-h'], run: () => find(true) },
  { title: 'Bold', keys: ['Mod-b'], run: () => write('bold') },
  { title: 'Italic', keys: ['Mod-i'], run: () => write('italic') },
  { title: 'Strikethrough', run: () => write('strike') },
  { title: 'Highlight', keys: ['Mod-Shift-h'], run: () => write('highlight') },
  { title: 'Inline Code', run: () => write('code') },
  { title: 'Hidden Comment', run: () => write('comment') },
  { title: 'Heading 1', run: () => write('heading1') },
  { title: 'Heading 2', run: () => write('heading2') },
  { title: 'Heading 3', run: () => write('heading3') },
  { title: 'Normal Text', run: () => write('heading0') },
  { title: 'Bullet List', run: () => write('bullets') },
  { title: 'Numbered List', run: () => write('numbers') },
  { title: 'Task List', run: () => write('tasks') },
  { title: 'Quote', run: () => write('quote') },
  { title: 'Insert Link', run: () => write('link') },
  { title: 'Insert Image…', run: () => write('image') },
  { title: 'Insert Table', run: () => write('table') },
  { title: 'Insert Code Block', run: () => write('codeblock') },
  { title: 'Insert Math', run: () => write('math') },
  { title: 'Insert Callout', run: () => write('callout') },
  { title: 'Insert Horizontal Line', run: () => write('rule') },
  { title: 'Command Palette', keys: ['Mod-k'], run: palette },
  { title: 'Settings', keys: ['Mod-,'], run: openSettings },
  { title: 'Themes', run: openThemes },
  { title: 'Toggle Zen Mode', keys: ['Mod-.'], run: toggleZen },
  { title: 'Toggle Status Line', keys: ['Mod-/'], run: () => setSetting('statusLine', !settings().statusLine) },
  { title: 'Toggle Vim Keys', run: () => setSetting('vimKeys', !settings().vimKeys) },
  { title: 'Toggle Focus Mode', run: () => setSetting('focusMode', !settings().focusMode) },
  { title: 'Toggle Typewriter Scrolling', run: () => setSetting('typewriter', !settings().typewriter) },
  { title: 'Toggle Autosave', run: () => setSetting('autosave', !settings().autosave) },
  { title: 'Zoom In', keys: ['Mod-=', 'Mod-Shift-+'], run: () => zoom(0.1) },
  { title: 'Zoom Out', keys: ['Mod--'], run: () => zoom(-0.1) },
  { title: 'Reset Zoom', keys: ['Mod-0'], run: () => setSetting('zoom', 1) },
  { title: 'Increase Padding', run: () => pad(8) },
  { title: 'Decrease Padding', run: () => pad(-8) },
  { title: 'Toggle Smooth Cursor', run: () => setSetting('smoothCursor', !settings().smoothCursor) },
  { title: 'Toggle Smooth Scrolling', run: () => setSetting('smoothScrolling', !settings().smoothScrolling) },
  ...formats.map((f) => ({ title: `Format: ${f.name}`, run: () => setFormat(f) })),
];

const clearRecentAction: Action = { title: 'Clear Recent Files', run: clearRecent };

const actions = (): Action[] => [
  ...fixed,
  ...recentFiles().map((path) => ({ title: `Open Recent: ${baseName(path)}`, run: () => openFile(path) })),
  ...(recentFiles().length ? [clearRecentAction] : []),
];

// A later command can supersede a dialog while its module is loading.
let pending: 'settings' | 'themes' | 'palette' | 'find' | 'replace' | undefined;
let settingsPanel: typeof import('./settings-panel') | undefined;
let themeEditor: typeof import('./theme-editor') | undefined;
let commandPalette: typeof import('./palette') | undefined;

function closePanels(): void {
  pending = undefined;
  commandPalette?.closePalette();
  settingsPanel?.closeSettings();
  themeEditor?.closeThemes();
}

async function palette(): Promise<void> {
  pending = pending === 'palette' ? undefined : 'palette';
  commandPalette ??= await import('./palette');
  if (pending !== 'palette') return;
  pending = undefined;
  commandPalette.togglePalette(actions());
}

async function openSettings(): Promise<void> {
  themeEditor?.closeThemes();
  pending = pending === 'settings' ? undefined : 'settings';
  settingsPanel ??= await import('./settings-panel');
  if (pending !== 'settings') return;
  pending = undefined;
  settingsPanel.toggleSettings({
    actions,
    openThemes,
    recentCount: () => recentFiles().length,
    clearRecent,
  });
}

async function openThemes(): Promise<void> {
  settingsPanel?.closeSettings();
  pending = pending === 'themes' ? undefined : 'themes';
  themeEditor ??= await import('./theme-editor');
  if (pending !== 'themes') return;
  pending = undefined;
  void themeEditor.toggleThemes(previewTheme);
}

// Capture, so these win over the editor's own bindings. WKWebView only sends
// an unhandled key equivalent back to AppKit to try against the menu.
window.addEventListener(
  'keydown',
  (e) => {
    const keys = shortcut(e);
    const action = keys && fixed.find((a) => a.keys?.includes(keys));
    if (!action) return;
    // Vim pages up and jumps forward with these where Ctrl is the main modifier.
    if (!isMac && settings().vimKeys && (keys === 'Mod-b' || keys === 'Mod-i')) return;
    e.preventDefault();
    e.stopPropagation();
    // In a field, such as Find, the marks would land in the text behind it.
    if (/^Mod-(?:b|i|Shift-h)$/.test(keys) && document.activeElement instanceof HTMLInputElement) return;
    void action.run();
  },
  true,
);

let background = theme().colors.background;

/** Shows the theme for the current mode, after the mode or a theme changed. */
function applyMode(): void {
  applyTheme(theme());
  if (background === theme().colors.background) return;
  background = theme().colors.background!;
  void invoke('set_background', { color: background });
}

const themeLoads = { light: 0, dark: 0 };

/** Loads the theme a slot points at, after the choice or the theme's file changed. */
async function loadTheme(slot: (typeof slots)[number]): Promise<void> {
  const turn = ++themeLoads[slot];
  const id = settings()[`${slot}Theme`];
  try {
    const loaded = await invoke<unknown>('load_theme', { id });
    if (turn !== themeLoads[slot]) return;
    const problem = validateTheme(loaded);
    if (problem) throw problem;
    themes = { ...themes, [slot]: loaded as Theme };
    applyMode();
  } catch (problem) {
    if (turn !== themeLoads[slot]) return;
    notice(`The theme "${id}" can't be used: ${problem}.`);
  }
}

/** Shows a theme that is being edited, if this window uses it. */
function previewTheme(edited: Theme): void {
  for (const slot of slots) {
    if (settings()[`${slot}Theme`] !== edited.id) continue;
    themeLoads[slot]++;
    themes = { ...themes, [slot]: edited };
  }
  applyMode();
}

const editorKeys: ReadonlySet<string> = new Set(['wordWrap', 'lineNumbers', 'highlightLine', 'tabSize', 'indentWithTabs', 'spellCheck']);

// Every change takes effect right away, wherever it was made.
onSettingChange((key) => {
  if (key === 'mode') applyMode();
  else if (key === 'lightTheme') void loadTheme('light');
  else if (key === 'darkTheme') void loadTheme('dark');
  else if (key === 'vimKeys') void applyVim();
  else if (key === 'focusMode' || key === 'typewriter') void applyWriting();
  else if (key === 'autosave' && settings().autosave) void autosave();
  else if (key === 'statusLine') void showStatus();
  else if (key === 'zen') {
    reserveToolbar();
    void showToolbar();
  } else if (key === 'hiddenButtons') toolbar?.refreshToolbar();
  else if (key === 'explorerHidden' || key === 'explorerFilter') void explorer?.refreshExplorer();
  else if (key === 'modeButton') modeButton.hidden = !settings().modeButton;
  else if (key === 'math' || key === 'showFrontMatter') {
    void preview?.refreshView(true);
    toolbar?.refreshToolbar();
  }
  else if (key === 'defaultFormat' && currentPath() === null) setFormat(formatOf(null));
  else if (editorKeys.has(key) && editorOptions !== settings()) {
    // A settings reset can change several editor options at once.
    editorOptions = settings();
    editor.setOptions(editorOptions);
  }
});

systemDark.addEventListener('change', applyMode);

window.addEventListener('blur', () => void saveSession());

// Another program may change the open file. Look when the window comes back,
// and every two seconds while it is in front; looking is one cheap question.
window.addEventListener('focus', () => void checkDisk());
setInterval(() => document.hasFocus() && void checkDisk(), 2000);

void getCurrentWindow().onCloseRequested(async (event) => {
  // Wait for the write: the process may end as soon as the window is gone.
  if (await confirmDiscard()) await saveSession();
  else event.preventDefault();
});

void getCurrentWebview().onDragDropEvent((event) => {
  const dropped = event.payload.type === 'drop' && event.payload.paths[0];
  if (dropped) void openFile(dropped);
});

const session = boot.session as (NonNullable<Parameters<typeof initFiles>[2]> & { lastFile?: unknown; cursor?: unknown }) | null;
initFiles(editor, (path, saved) => {
  setFormat(formatOf(path));
  explorer?.documentUpdated(path, saved);
}, session);
void appWindow.listen('recent-changed', (event) => adoptRecent(event.payload));
if (isMac) {
  void appWindow.listen<{ action: string } | { path: string }>('menu-action', ({ payload }) => {
    if ('path' in payload) return void openFile(payload.path);
    const action = payload.action === clearRecentAction.title ? clearRecentAction : fixed.find(({ title }) => title === payload.action);
    void action?.run();
  });
}

// The bundled preview imports shared code from this entry. Let the module
// finish evaluating while --view waits for that import.
void start();

async function start(): Promise<void> {
  if (boot.open) {
    await openRequest(boot.open);
  } else if (boot.restore && typeof session?.lastFile === 'string') {
    await openFile(session.lastFile, { cursor: typeof session.cursor === 'number' ? session.cursor : 0, quiet: true, restore: true });
  }

  // Apply highlighting to the document that finished opening, if it has text.
  starting = false;
  void applyLanguage();
  if (!preview?.viewing() && !document.body.classList.contains('exploring')) editor.view.focus();
  if (boot.notices.length) notice(boot.notices.join(' '));
  if (settings().vimKeys) void applyVim();
  if (settings().focusMode || settings().typewriter) void applyWriting();
  if (settings().statusLine) void showStatus();

  if (boot.measure) {
    // A task queued from a frame callback runs right after that frame is painted,
    // so by then the editor is on screen and takes input.
    requestAnimationFrame(() => setTimeout(() => void invoke('startup_done')));
  }
  // The editor takes input first. The buttons follow in the next frame.
  requestAnimationFrame(() => setTimeout(() => void showToolbar()));

  void appWindow.listen('settings-saved', (event) => adoptSettings(event.payload));
  void appWindow.listen('theme-saved', (event) => {
    for (const slot of slots) if (settings()[`${slot}Theme`] === event.payload) void loadTheme(slot);
  });
  // Listen for files the OS hands the running app, then take any pending ones.
  await appWindow.listen('open-request', openPending);
  void openPending();
}
