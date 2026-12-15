/** The newest shape of settings.json. Bump it, and add a step to `migrations`,
    whenever a key is renamed or changes meaning. */
export const VERSION = 3;

export interface Settings {
  version: number;
  mode: 'light' | 'dark' | 'system';
  lightTheme: string;
  darkTheme: string;
  /** Nothing but the text: no toolbar. */
  zen: boolean;
  /** The toolbar buttons that are left out, by id. */
  hiddenButtons: readonly string[];
  statusLine: boolean;
  /** Show the button in the corner that switches between edit and view. */
  modeButton: boolean;
  /** Scales the editor and view text. 1 is the size set below. */
  zoom: number;
  /** Space left and right of the text, in pixels. */
  paddingX: number;
  /** Space above the first line, in pixels. */
  paddingY: number;

  /** Empty means the system font. */
  editorFont: string;
  editorFontSize: number;
  editorLineHeight: number;
  /** Extra space between letters, in pixels. */
  editorLetterSpacing: number;
  ligatures: boolean;
  previewFont: string;
  previewFontSize: number;
  previewLineHeight: number;
  previewLetterSpacing: number;
  uiFont: string;

  wordWrap: boolean;
  /** Maximum characters per line, or zero to fill the window. */
  columnWidth: number;
  lineNumbers: boolean;
  lineNumberGap: number;
  highlightLine: boolean;
  tabSize: number;
  indentWithTabs: boolean;
  spellCheck: boolean;
  vimKeys: boolean;
  /** Dim every paragraph but the one with the cursor. */
  focusMode: boolean;
  /** Keep the line with the cursor in the middle of the window. */
  typewriter: boolean;
  /** The cursor glides to its new place and fades as it blinks. */
  smoothCursor: boolean;
  /** Smooth scrolling for short keyboard moves. */
  smoothScrolling: boolean;

  /** Maximum reading width in characters, or zero to fill the window. */
  previewWidth: number;
  /** What the math between dollar signs is written in, for the view. */
  math: 'typst' | 'latex' | 'off';
  showFrontMatter: boolean;

  /** The format id of a document that has no file yet. */
  defaultFormat: string;
  /** Save a document that has a file a moment after typing stops. */
  autosave: boolean;
  /** How long after the last change autosave waits, in seconds. */
  autosaveDelay: number;
  explorerHidden: boolean;
  /** The filter field at the top of the file explorer. */
  explorerFilter: boolean;
}

export const defaults: Settings = {
  version: VERSION,
  mode: 'system',
  lightTheme: 'paper',
  darkTheme: 'ink',
  zen: false,
  hiddenButtons: ['code', 'comment', 'callout', 'rule'],
  statusLine: false,
  modeButton: true,
  zoom: 1,
  paddingX: 24,
  paddingY: 32,
  editorFont: '',
  editorFontSize: 16,
  editorLineHeight: 1.7,
  editorLetterSpacing: 0,
  ligatures: true,
  previewFont: '',
  previewFontSize: 17,
  previewLineHeight: 1.7,
  previewLetterSpacing: 0,
  uiFont: '',
  wordWrap: true,
  columnWidth: 0,
  lineNumbers: false,
  lineNumberGap: 12,
  highlightLine: false,
  tabSize: 4,
  indentWithTabs: false,
  spellCheck: true,
  vimKeys: false,
  focusMode: false,
  typewriter: false,
  smoothCursor: true,
  smoothScrolling: true,
  previewWidth: 0,
  math: 'typst',
  showFrontMatter: false,
  defaultFormat: 'markdown',
  autosave: false,
  autosaveDelay: 2,
  explorerHidden: false,
  explorerFilter: true,
};

const isString = (v: unknown) => typeof v === 'string';
const isBoolean = (v: unknown) => typeof v === 'boolean';
const inRange = (min: number, max: number) => (v: unknown) =>
  typeof v === 'number' && v >= min && v <= max;
const isWhole = (min: number, max: number) => (v: unknown) => inRange(min, max)(v) && Number.isInteger(v);
const isWidth = (v: unknown) => v === 0 || inRange(20, 400)(v);

/** What each setting accepts. The settings panel shows the same limits. */
export const valid: { [K in keyof Settings]: (v: unknown) => boolean } = {
  version: (v) => v === VERSION,
  mode: (v) => v === 'light' || v === 'dark' || v === 'system',
  lightTheme: isString,
  darkTheme: isString,
  zen: isBoolean,
  hiddenButtons: (v) => Array.isArray(v) && v.every(isString),
  statusLine: isBoolean,
  modeButton: isBoolean,
  zoom: inRange(0.5, 3),
  paddingX: inRange(0, 300),
  paddingY: inRange(0, 400),
  editorFont: isString,
  editorFontSize: inRange(8, 72),
  editorLineHeight: inRange(1, 3),
  editorLetterSpacing: inRange(-2, 10),
  ligatures: isBoolean,
  previewFont: isString,
  previewFontSize: inRange(8, 72),
  previewLineHeight: inRange(1, 3),
  previewLetterSpacing: inRange(-2, 10),
  uiFont: isString,
  wordWrap: isBoolean,
  columnWidth: isWidth,
  lineNumbers: isBoolean,
  lineNumberGap: isWhole(0, 64),
  highlightLine: isBoolean,
  tabSize: isWhole(1, 8),
  indentWithTabs: isBoolean,
  spellCheck: isBoolean,
  vimKeys: isBoolean,
  focusMode: isBoolean,
  typewriter: isBoolean,
  smoothCursor: isBoolean,
  smoothScrolling: isBoolean,
  previewWidth: isWidth,
  math: (v) => v === 'typst' || v === 'latex' || v === 'off',
  showFrontMatter: isBoolean,
  defaultFormat: isString,
  autosave: isBoolean,
  autosaveDelay: inRange(0.5, 60),
  explorerHidden: isBoolean,
  explorerFilter: isBoolean,
};

type Raw = Record<string, unknown>;

/** `migrations[n]` turns a version n file into version n + 1. A file with no
    version is version 0. */
const migrations: ((old: Raw) => Raw)[] = [
  // 0 → 1: the view got its own text settings, so the editor's were renamed.
  ({ fontSize, lineHeight, font, ...rest }) => ({
    ...rest,
    ...(fontSize !== undefined && { editorFontSize: fontSize }),
    ...(lineHeight !== undefined && { editorLineHeight: lineHeight }),
    ...(font !== undefined && { editorFont: font }),
  }),
  // 1 → 2: old files include both defaults even when only one width was chosen.
  (old) => ({
    ...old,
    ...(old.columnWidth === 72 && { columnWidth: 0 }),
    ...(old.previewWidth === 68 && { previewWidth: 0 }),
  }),
  // 2 → 3: math was a switch for LaTeX, off unless chosen. Typst is the default now.
  ({ math: _, ...rest }) => rest,
];

/** Brings an older settings file up to the current shape. */
export function migrate(raw: Raw): Raw {
  let version = typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version >= 0 ? raw.version : 0;
  let out = raw;
  for (; version < VERSION; version++) out = migrations[version]!(out);
  return { ...out, version: VERSION };
}

/** Turns whatever was in settings.json into usable settings. A bad or unknown
    key falls back to its default with a warning; it never throws. */
export function loadSettings(raw: unknown, warn: (msg: string) => void = console.warn): Settings {
  const out: Raw = { ...defaults };
  if (raw === null || raw === undefined) return out as unknown as Settings;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    warn('settings: not an object, using defaults');
    return out as unknown as Settings;
  }
  if (typeof (raw as Raw).version === 'number' && ((raw as Raw).version as number) > VERSION) {
    warn('settings: written by a newer Textio; keys this version does not know are ignored');
  }
  for (const [key, value] of Object.entries(migrate(raw as Raw))) {
    if (key === 'version') continue;
    if (!(key in valid)) warn(`settings: unknown key "${key}" ignored`);
    else if (valid[key as keyof Settings](value)) out[key] = value;
    else warn(`settings: bad value for "${key}", using the default`);
  }
  return out as unknown as Settings;
}

const font = (name: string, fallback: string) =>
  name ? `"${name.replace(/["\\]/g, '')}", ${fallback}` : fallback;

/** The fonts used when none is chosen. Nothing is bundled: each list names
    fonts that ship with macOS, Windows, and common Linux systems, best first. */
export const systemFonts = {
  // Wide, open letters that stay readable in long stretches of raw text.
  editor: 'Menlo, "Cascadia Mono", Consolas, "DejaVu Sans Mono", "Liberation Mono", ui-monospace, monospace',
  // A warm book face for reading.
  view: 'Charter, "Bitstream Charter", "Sitka Text", Cambria, "Iowan Old Style", "Noto Serif", ui-serif, Georgia, serif',
  ui: 'system-ui, sans-serif',
};

export function applySettings(s: Settings, root: HTMLElement = document.documentElement): void {
  const set = (name: string, value: string) => root.style.setProperty(name, value);
  set('--ui-font', font(s.uiFont, systemFonts.ui));
  set('--editor-font', font(s.editorFont, systemFonts.editor));
  set('--editor-size', `${s.editorFontSize * s.zoom}px`);
  set('--editor-line-height', String(s.editorLineHeight));
  set('--editor-letter-spacing', `${s.editorLetterSpacing}px`);
  set('--editor-ligatures', s.ligatures ? 'normal' : 'none');
  set('--column-width', s.columnWidth ? `${s.columnWidth}ch` : 'none');
  set('--line-number-gap', `${s.lineNumberGap}px`);
  set('--preview-font', font(s.previewFont, systemFonts.view));
  set('--preview-size', `${s.previewFontSize * s.zoom}px`);
  set('--preview-line-height', String(s.previewLineHeight));
  set('--preview-letter-spacing', `${s.previewLetterSpacing}px`);
  set('--preview-width', s.previewWidth ? `${s.previewWidth}ch` : 'none');
  set('--pad-x', `${s.paddingX}px`);
  set('--pad-y', `${s.paddingY}px`);
  set('--cursor-blink', s.smoothCursor ? 'ease-in-out' : 'steps(1)');
  set('--scroll-behavior', s.smoothScrolling ? 'smooth' : 'auto');
}

let current: Settings = defaults;
let save: (s: Settings) => void = () => {};
const listeners: ((key: keyof Settings) => void)[] = [];

/** The settings in use. */
export const settings = (): Settings => current;

// Lists read from a file or another window are never the same object.
const same = (a: unknown, b: unknown) => a === b || (Array.isArray(a) && JSON.stringify(a) === JSON.stringify(b));

function replace(next: Settings): void {
  const changed = (Object.keys(defaults) as (keyof Settings)[]).filter((key) => !same(next[key], current[key]));
  if (!changed.length) return;
  current = next;
  applySettings(current);
  for (const key of changed) for (const listener of listeners) listener(key);
}

/** Loads and applies the settings read at start. `persist` writes them back after a change. */
export function initSettings(raw: unknown, persist: typeof save): Settings {
  current = loadSettings(raw);
  save = persist;
  applySettings(current);
  return current;
}

/** Changes settings. They take effect at once and are saved; bad values are ignored. */
export function setSettings(patch: Partial<Settings>): void {
  const good = Object.entries(patch).filter(([key, value]) => valid[key as keyof Settings]?.(value));
  const before = current;
  replace({ ...current, ...Object.fromEntries(good) });
  if (current !== before) save(current);
}

export const setSetting = <K extends keyof Settings>(key: K, value: Settings[K]) =>
  setSettings({ [key]: value } as Partial<Settings>);

/** Puts these settings back to their defaults. */
export const resetSettings = (keys: readonly (keyof Settings)[]) =>
  setSettings(Object.fromEntries(keys.map((key) => [key, defaults[key]])));

/** Takes over settings another window saved, without saving them again. */
export const adoptSettings = (raw: unknown) => replace(loadSettings(raw));

export function onSettingChange(listener: (key: keyof Settings) => void): void {
  listeners.push(listener);
}
