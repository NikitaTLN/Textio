export interface Settings {
  version: 1;
  mode: 'light' | 'dark' | 'system';
  lightTheme: string;
  darkTheme: string;
  /** Empty means the system font. */
  editorFont: string;
  previewFont: string;
  uiFont: string;
  editorFontSize: number;
  editorLineHeight: number;
  /** Width of the text column, in characters. */
  columnWidth: number;
  wordWrap: boolean;
  previewFontSize: number;
  previewLineHeight: number;
  /** Widest the rendered text gets, in characters. */
  previewWidth: number;
  /** Render `$…$` as math in the view. */
  math: boolean;
  showFrontMatter: boolean;
  /** Scales the editor and view text. 1 is the size set above. */
  zoom: number;
  vimKeys: boolean;
  statusLine: boolean;
}

export const defaults: Settings = {
  version: 1,
  mode: 'system',
  lightTheme: 'paper',
  darkTheme: 'ink',
  editorFont: '',
  previewFont: '',
  uiFont: '',
  editorFontSize: 16,
  editorLineHeight: 1.7,
  columnWidth: 72,
  wordWrap: true,
  previewFontSize: 17,
  previewLineHeight: 1.7,
  previewWidth: 68,
  math: false,
  showFrontMatter: false,
  zoom: 1,
  vimKeys: false,
  statusLine: false,
};

const isString = (v: unknown) => typeof v === 'string';
const isBoolean = (v: unknown) => typeof v === 'boolean';
const inRange = (min: number, max: number) => (v: unknown) =>
  typeof v === 'number' && v >= min && v <= max;

const valid: { [K in keyof Settings]: (v: unknown) => boolean } = {
  version: (v) => v === 1,
  mode: (v) => v === 'light' || v === 'dark' || v === 'system',
  lightTheme: isString,
  darkTheme: isString,
  editorFont: isString,
  previewFont: isString,
  uiFont: isString,
  editorFontSize: inRange(8, 72),
  editorLineHeight: inRange(1, 3),
  columnWidth: inRange(20, 400),
  wordWrap: isBoolean,
  previewFontSize: inRange(8, 72),
  previewLineHeight: inRange(1, 3),
  previewWidth: inRange(20, 400),
  math: isBoolean,
  showFrontMatter: isBoolean,
  zoom: inRange(0.5, 3),
  vimKeys: isBoolean,
  statusLine: isBoolean,
};

/** Turns whatever was in settings.json into usable settings. A bad or unknown
    key falls back to its default with a warning; it never throws. */
export function loadSettings(raw: unknown, warn: (msg: string) => void = console.warn): Settings {
  const out: Record<string, unknown> = { ...defaults };
  if (raw === null || raw === undefined) return out as unknown as Settings;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    warn('settings: not an object, using defaults');
    return out as unknown as Settings;
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'version') continue;
    if (!(key in valid)) warn(`settings: unknown key "${key}" ignored`);
    else if (valid[key as keyof Settings](value)) out[key] = value;
    else warn(`settings: bad value for "${key}", using the default`);
  }
  return out as unknown as Settings;
}

const font = (name: string, fallback: string) =>
  name ? `"${name.replace(/["\\]/g, '')}", ${fallback}` : fallback;

export function applySettings(s: Settings, root: HTMLElement = document.documentElement): void {
  root.style.setProperty('--ui-font', font(s.uiFont, 'system-ui, sans-serif'));
  root.style.setProperty('--editor-font', font(s.editorFont, 'ui-monospace, monospace'));
  root.style.setProperty('--editor-size', `${s.editorFontSize * s.zoom}px`);
  root.style.setProperty('--editor-line-height', String(s.editorLineHeight));
  root.style.setProperty('--column-width', `${s.columnWidth}ch`);
  root.style.setProperty('--preview-font', font(s.previewFont, 'ui-serif, Georgia, serif'));
  root.style.setProperty('--preview-size', `${s.previewFontSize * s.zoom}px`);
  root.style.setProperty('--preview-line-height', String(s.previewLineHeight));
  root.style.setProperty('--preview-width', `${s.previewWidth}ch`);
}

let current: Settings = defaults;
let save: (s: Settings) => void = () => {};
const listeners: ((key: keyof Settings) => void)[] = [];

/** The settings in use. */
export const settings = (): Settings => current;

/** Loads and applies the settings read at start. `persist` writes them back after a change. */
export function initSettings(raw: unknown, persist: typeof save): Settings {
  current = loadSettings(raw);
  save = persist;
  applySettings(current);
  return current;
}

/** Changes one setting. It takes effect at once and is saved; a bad value is ignored. */
export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
  if (!valid[key](value) || current[key] === value) return;
  current = { ...current, [key]: value };
  applySettings(current);
  for (const listener of listeners) listener(key);
  save(current);
}

export function onSettingChange(listener: (key: keyof Settings) => void): void {
  listeners.push(listener);
}
