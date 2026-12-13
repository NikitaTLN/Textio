import { invoke } from '@tauri-apps/api/core';
import type { Action } from './actions';
import { el, restoreFocus, trapKeys } from './dom';
import { isInstalled } from './fonts';
import { formats } from './formats/registry';
import { keyLabel } from './keys';
import { onSettingChange, resetSettings, setSettings, settings, valid, type Settings } from './settings';
import './settings-panel.css';

type Key = keyof Settings;
type Row = { key: Key; label: string } & (
  | { kind: 'toggle' }
  | { kind: 'number'; min: number; max: number; step: number; unit?: string }
  | { kind: 'text'; placeholder: string }
  | { kind: 'choice'; options: [value: string, label: string][] }
  | { kind: 'theme' }
  | { kind: 'font' }
);

const size = { kind: 'number', min: 8, max: 72, step: 1, unit: 'px' } as const;
const lineHeight = { kind: 'number', min: 1, max: 3, step: 0.05 } as const;
const spacing = { kind: 'number', min: -2, max: 10, step: 0.1, unit: 'px' } as const;

/** Every setting the panel shows. A new setting needs a row here. */
export const sections: { title: string; rows: Row[] }[] = [
  {
    title: 'Appearance',
    rows: [
      { key: 'mode', label: 'Mode', kind: 'choice', options: [['system', 'Follow the system'], ['light', 'Light'], ['dark', 'Dark']] },
      { key: 'lightTheme', label: 'Light theme', kind: 'theme' },
      { key: 'darkTheme', label: 'Dark theme', kind: 'theme' },
      { key: 'zoom', label: 'Zoom', kind: 'number', min: 0.5, max: 3, step: 0.1 },
      { key: 'paddingX', label: 'Padding at the sides', kind: 'number', min: 0, max: 300, step: 4, unit: 'px' },
      { key: 'paddingY', label: 'Padding at the top', kind: 'number', min: 0, max: 400, step: 4, unit: 'px' },
      { key: 'statusLine', label: 'Status line', kind: 'toggle' },
      { key: 'modeButton', label: 'Edit and view button in the corner', kind: 'toggle' },
    ],
  },
  {
    title: 'Fonts',
    rows: [
      { key: 'editorFont', label: 'Editor font', kind: 'font' },
      { key: 'editorFontSize', label: 'Editor size', ...size },
      { key: 'editorLineHeight', label: 'Editor line height', ...lineHeight },
      { key: 'editorLetterSpacing', label: 'Editor letter spacing', ...spacing },
      { key: 'ligatures', label: 'Ligatures in the editor', kind: 'toggle' },
      { key: 'previewFont', label: 'View font', kind: 'font' },
      { key: 'previewFontSize', label: 'View size', ...size },
      { key: 'previewLineHeight', label: 'View line height', ...lineHeight },
      { key: 'previewLetterSpacing', label: 'View letter spacing', ...spacing },
      { key: 'uiFont', label: 'Interface font', kind: 'font' },
    ],
  },
  {
    title: 'Writing',
    rows: [
      { key: 'wordWrap', label: 'Wrap long lines', kind: 'toggle' },
      { key: 'columnWidth', label: 'Column width', kind: 'number', min: 20, max: 400, step: 1, unit: 'characters' },
      { key: 'lineNumbers', label: 'Line numbers', kind: 'toggle' },
      { key: 'highlightLine', label: 'Highlight the current line', kind: 'toggle' },
      { key: 'tabSize', label: 'Tab width', kind: 'number', min: 1, max: 8, step: 1, unit: 'spaces' },
      { key: 'indentWithTabs', label: 'Indent with tabs', kind: 'toggle' },
      { key: 'spellCheck', label: 'Check spelling', kind: 'toggle' },
      { key: 'smoothCursor', label: 'Smooth cursor: glide and fade', kind: 'toggle' },
      { key: 'smoothScrolling', label: 'Smooth scrolling', kind: 'toggle' },
      { key: 'vimKeys', label: 'Vim keys', kind: 'toggle' },
      { key: 'focusMode', label: 'Focus mode: dim all but the current paragraph', kind: 'toggle' },
      { key: 'typewriter', label: 'Typewriter scrolling: keep the cursor line centered', kind: 'toggle' },
    ],
  },
  {
    title: 'View',
    rows: [
      { key: 'previewWidth', label: 'Maximum width', kind: 'number', min: 20, max: 400, step: 1, unit: 'characters' },
      { key: 'math', label: 'Render math ($…$)', kind: 'toggle' },
      { key: 'showFrontMatter', label: 'Show front matter', kind: 'toggle' },
    ],
  },
  {
    title: 'Files',
    rows: [
      { key: 'defaultFormat', label: 'Format of new documents', kind: 'choice', options: formats.map((f) => [f.id, f.name]) },
      { key: 'explorerHidden', label: 'Show hidden files in the file explorer', kind: 'toggle' },
      { key: 'explorerFilter', label: 'Filter field in the file explorer', kind: 'toggle' },
      { key: 'autosave', label: 'Save automatically', kind: 'toggle' },
      { key: 'autosaveDelay', label: 'Save after a pause of', kind: 'number', min: 0.5, max: 60, step: 0.5, unit: 'seconds' },
    ],
  },
];

export interface PanelHost {
  actions: () => Action[];
  openThemes: () => void;
  recentCount: () => number;
  clearRecent: () => void;
}

// The value's type depends on the row; `setSettings` checks it before using it.
const set = (key: Key, value: unknown) => setSettings({ [key]: value } as Partial<Settings>);

let panel: HTMLElement | undefined;
let release: () => void = () => {};
let shown = 0;
/** Puts the current value of a setting back into its control. */
const refresh = new Map<Key, () => void>();

function control(row: Row): HTMLElement {
  const value = () => settings()[row.key];
  if (row.kind === 'toggle') {
    const box = el('input', { type: 'checkbox', className: 'switch' });
    box.onchange = () => set(row.key, box.checked);
    refresh.set(row.key, () => (box.checked = value() as boolean));
    return box;
  }
  if (row.kind === 'choice' || row.kind === 'theme') {
    const options = (list: [string, string][]) => list.map(([id, label]) => el('option', { value: id }, label));
    const select = el('select', {}, ...options(row.kind === 'choice' ? row.options : [[value() as string, value() as string]]));
    select.onchange = () => set(row.key, select.value);
    refresh.set(row.key, () => (select.value = value() as string));
    if (row.kind === 'theme') {
      // The list of themes is read from disk, so it arrives a moment later.
      void invoke<{ id: string; theme?: { name?: unknown } }[]>('list_themes').then((themes) => {
        const named = themes.filter((t) => typeof t.theme?.name === 'string');
        select.replaceChildren(...options(named.map((t) => [t.id, t.theme!.name as string])));
        select.value = value() as string;
      });
    }
    return select;
  }
  if (row.kind === 'font') {
    const button = el('button', { className: 'font' });
    const warning = el('small');
    // The list of fonts is only read when the picker opens.
    button.onclick = async () =>
      (await import('./font-picker')).pickFont({ title: row.label, value: value() as string, onPick: (family) => set(row.key, family) });
    refresh.set(row.key, () => {
      const family = value() as string;
      button.textContent = family || 'System font';
      button.style.fontFamily = family ? `"${family.replace(/["\\]/g, '')}", var(--ui-font)` : '';
      warning.textContent = family && !isInstalled(family) ? 'Not installed. The system font is used.' : '';
    });
    return el('span', { className: 'with-unit' }, warning, button);
  }
  if (row.kind === 'text') {
    const input = el('input', { type: 'text', placeholder: row.placeholder, spellcheck: false });
    input.oninput = () => set(row.key, input.value.trim());
    refresh.set(row.key, () => {
      if (document.activeElement !== input) input.value = value() as string;
    });
    return input;
  }
  const input = el('input', { type: 'number', min: String(row.min), max: String(row.max), step: String(row.step) });
  const show = () => (input.value = String(value()));
  // A number takes effect as soon as it is one the setting accepts. Leaving the
  // field puts back the value in use, so a half-typed or refused number doesn't stay.
  input.oninput = () => {
    if (input.value !== '' && valid[row.key](Number(input.value))) set(row.key, Number(input.value));
  };
  input.onchange = show;
  refresh.set(row.key, () => {
    if (document.activeElement !== input) show();
  });
  return row.unit ? el('span', { className: 'with-unit' }, input, row.unit) : input;
}

function page(index: number, host: PanelHost): HTMLElement {
  refresh.clear();
  if (index === sections.length) {
    const rows = host.actions().filter((action) => action.keys?.length);
    return el('section', {}, el('h2', {}, 'Shortcuts'),
      ...rows.map((action) => el('div', { className: 'row' }, action.title, el('kbd', {}, action.keys!.map((keys) => keyLabel(keys)).join('   ')))));
  }
  const section = sections[index]!;
  const reset = el('button', { className: 'reset' }, 'Reset to defaults');
  reset.onclick = () => resetSettings(section.rows.map((row) => row.key));
  const extra: HTMLElement[] = [];
  if (section.title === 'Appearance') {
    const edit = el('button', {}, 'Edit themes…');
    edit.onclick = host.openThemes;
    extra.push(el('div', { className: 'row' }, 'Make and change themes', edit));
  }
  if (section.title === 'Files') {
    const clear = el('button', { disabled: host.recentCount() === 0 }, 'Clear');
    clear.onclick = () => {
      host.clearRecent();
      clear.disabled = true;
    };
    extra.push(el('div', { className: 'row' }, `Recent files (${host.recentCount()})`, clear));
  }
  const body = el('section', {}, el('h2', {}, section.title),
    ...section.rows.map((row) => el('label', { className: 'row' }, row.label, control(row))), ...extra, reset);
  for (const update of refresh.values()) update();
  return body;
}

export function closeSettings(): void {
  release();
  panel?.remove();
  panel = undefined;
}

/** Opens the settings over the window, or closes them when they are open. */
export function toggleSettings(host: PanelHost): void {
  if (panel) return closeSettings();
  const before = document.activeElement as HTMLElement | null;
  const titles = [...sections.map((section) => section.title), 'Shortcuts'];
  const tabs = titles.map((title, i) => {
    const tab = el('button', {}, title);
    tab.onclick = () => select(i);
    return tab;
  });
  const close = el('button', { className: 'close', ariaLabel: 'Close settings' }, '×');
  const sheet = el('div', { className: 'sheet' }, el('nav', {}, ...tabs), close);
  const root = (panel = el('div', { className: 'settings', role: 'dialog', ariaModal: 'true', ariaLabel: 'Settings' }, sheet));

  const select = (index: number) => {
    shown = index;
    tabs.forEach((tab, i) => (i === index ? tab.setAttribute('aria-current', 'page') : tab.removeAttribute('aria-current')));
    sheet.querySelector('section')?.remove();
    sheet.append(page(index, host));
  };
  const done = () => {
    closeSettings();
    restoreFocus(before);
  };
  close.onclick = done;
  root.onmousedown = (e) => {
    if (e.target === root) done();
  };
  release = trapKeys(sheet, done);

  document.body.append(root);
  select(shown);
  tabs[shown]!.focus();
}

onSettingChange((key) => {
  if (panel) refresh.get(key)?.();
});
