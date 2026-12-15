import { invoke } from '@tauri-apps/api/core';
import type { Action } from './actions';
import { groups, iconOf } from './buttons';
import { el, restoreFocus, trapKeys } from './dom';
import { isInstalled } from './fonts';
import { formats } from './formats/registry';
import { keyLabel } from './keys';
import { onSettingChange, resetSettings, setSettings, settings, valid, type Settings } from './settings';
import './settings-panel.css';

type Key = keyof Settings;
type Row = { key: Key; label: string; hint?: string } & (
  | { kind: 'toggle' }
  | { kind: 'number'; min: number; max: number; step: number; unit?: string }
  | { kind: 'text'; placeholder: string }
  | { kind: 'choice'; options: [value: string, label: string][] }
  | { kind: 'width'; suggested: number }
  | { kind: 'theme' }
  | { kind: 'font' }
  | { kind: 'buttons' }
);

const size = { kind: 'number', min: 8, max: 72, step: 1, unit: 'px' } as const;
const lineHeight = { kind: 'number', min: 1, max: 3, step: 0.05 } as const;
const spacing = { kind: 'number', min: -2, max: 10, step: 0.1, unit: 'px' } as const;

/** Every setting the panel shows. A new setting needs a row here. */
export const sections: { title: string; rows: Row[] }[] = [
  {
    title: 'Appearance',
    rows: [
      { key: 'mode', label: 'Mode', kind: 'choice', options: [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] },
      { key: 'lightTheme', label: 'Light theme', kind: 'theme' },
      { key: 'darkTheme', label: 'Dark theme', kind: 'theme' },
      { key: 'zoom', label: 'Zoom', kind: 'number', min: 0.5, max: 3, step: 0.1 },
      { key: 'paddingX', label: 'Side padding', kind: 'number', min: 0, max: 300, step: 4, unit: 'px' },
      { key: 'paddingY', label: 'Top padding', kind: 'number', min: 0, max: 400, step: 4, unit: 'px' },
    ],
  },
  {
    title: 'Interface',
    rows: [
      { key: 'zen', label: 'Zen mode', hint: `Just the text, without the toolbar (${keyLabel('Mod-.')})`, kind: 'toggle' },
      { key: 'modeButton', label: 'Edit and view button', kind: 'toggle' },
      { key: 'statusLine', label: 'Status line', hint: 'Format, word count, and cursor position', kind: 'toggle' },
      { key: 'hiddenButtons', label: 'Toolbar buttons', hint: 'Click a button to show or hide it', kind: 'buttons' },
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
      { key: 'columnWidth', label: 'Column width', kind: 'width', suggested: 72 },
      { key: 'lineNumbers', label: 'Line numbers', kind: 'toggle' },
      { key: 'lineNumberGap', label: 'Line number gap', kind: 'number', min: 0, max: 64, step: 1, unit: 'px' },
      { key: 'highlightLine', label: 'Highlight the current line', kind: 'toggle' },
      { key: 'tabSize', label: 'Tab width', kind: 'number', min: 1, max: 8, step: 1, unit: 'spaces' },
      { key: 'indentWithTabs', label: 'Indent with tabs', kind: 'toggle' },
      { key: 'spellCheck', label: 'Check spelling', kind: 'toggle' },
      { key: 'smoothCursor', label: 'Smooth cursor', kind: 'toggle' },
      { key: 'smoothScrolling', label: 'Smooth scrolling', kind: 'toggle' },
      { key: 'vimKeys', label: 'Vim keys', kind: 'toggle' },
      { key: 'focusMode', label: 'Focus mode', kind: 'toggle' },
      { key: 'typewriter', label: 'Typewriter scrolling', kind: 'toggle' },
    ],
  },
  {
    title: 'View',
    rows: [
      { key: 'previewWidth', label: 'Content width', kind: 'width', suggested: 68 },
      { key: 'math', label: 'Math ($…$)', kind: 'choice', options: [['typst', 'Typst'], ['latex', 'LaTeX'], ['off', 'Off']] },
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
let release: (() => void) | undefined;
let closeFonts: (() => void) | undefined;
let shown = 0;
/** Puts the current value of a setting back into its control. */
const refresh = new Map<Key, () => void>();

type ThemeChoice = { id: string; theme?: { name?: unknown } };

function control(row: Row, themes: Promise<ThemeChoice[]> | undefined): HTMLElement {
  const id = `setting-${row.key}`;
  const value = () => settings()[row.key];
  if (row.kind === 'toggle') {
    const box = el('input', { id, type: 'checkbox', className: 'switch', role: 'switch' });
    if (row.key === 'focusMode') box.title = 'Dim text outside the current paragraph';
    if (row.key === 'typewriter') box.title = 'Keep the cursor line centered';
    box.onchange = () => set(row.key, box.checked);
    refresh.set(row.key, () => (box.checked = value() as boolean));
    return box;
  }
  if (row.kind === 'buttons') {
    const all = groups.flatMap(({ buttons }) => buttons);
    const chips = all.map((item) => {
      const chip = el('button', { type: 'button', className: 'chip' }, item.label);
      chip.insertAdjacentHTML('afterbegin', iconOf(item));
      chip.onclick = () => {
        const hidden = settings().hiddenButtons;
        set(row.key, hidden.includes(item.id) ? hidden.filter((other) => other !== item.id) : [...hidden, item.id]);
      };
      return chip;
    });
    const box = el('div', { id, className: 'chips', role: 'group', ariaLabel: row.label },
      ...groups.map(({ title, buttons }) => el('div', { role: 'group', ariaLabel: title }, el('h3', {}, title),
        ...buttons.map((item) => chips[all.indexOf(item)]!))));
    const show = () => {
      box.classList.toggle('off', settings().zen);
      all.forEach((item, i) => {
        chips[i]!.setAttribute('aria-pressed', String(!settings().hiddenButtons.includes(item.id)));
        chips[i]!.disabled = settings().zen;
      });
    };
    refresh.set(row.key, show);
    // Zen mode puts the whole toolbar away, so there is nothing to choose.
    const zen = refresh.get('zen');
    refresh.set('zen', () => {
      zen?.();
      show();
    });
    return box;
  }
  if (row.kind === 'choice' || row.kind === 'theme') {
    const options = (list: [string, string][]) => list.map(([id, label]) => el('option', { value: id }, label));
    const select = el('select', { id, className: 'panel-control' },
      ...options(row.kind === 'choice' ? row.options : []));
    select.onchange = () => set(row.key, select.value);
    const show = () => {
      const current = value() as string;
      if (row.kind === 'theme' && !Array.from(select.options).some((option) => option.value === current)) {
        select.append(el('option', { value: current }, current));
      }
      select.value = current;
    };
    refresh.set(row.key, show);
    if (row.kind === 'theme') {
      void themes?.then((list) => {
        if (!select.isConnected) return;
        select.replaceChildren(...options(list.flatMap(({ id, theme }) =>
          typeof theme?.name === 'string' ? [[id, theme.name]] : [],
        )));
        show();
      });
    }
    return select;
  }
  if (row.kind === 'font') {
    const button = el('button', { id, className: 'panel-control font' });
    const warning = el('small', { id: `${id}-warning` });
    // The list of fonts is only read when the picker opens.
    button.onclick = async () => {
      const { pickFont, closeFontPicker } = await import('./font-picker');
      if (!button.isConnected) return;
      closeFonts = closeFontPicker;
      button.focus({ preventScroll: true });
      pickFont({ title: row.label, value: value() as string, onPick: (family) => set(row.key, family) });
    };
    refresh.set(row.key, () => {
      const family = value() as string;
      button.textContent = family || 'System font';
      button.title = button.textContent;
      button.setAttribute('aria-label', `${row.label}: ${button.textContent}`);
      button.style.fontFamily = family ? `"${family.replace(/["\\]/g, '')}", var(--ui-font)` : '';
      warning.hidden = !family || isInstalled(family);
      if (warning.hidden) button.removeAttribute('aria-describedby');
      else button.setAttribute('aria-describedby', warning.id);
    });
    warning.textContent = 'System font used. The chosen font is unavailable.';
    return el('span', { className: 'font-choice' }, button, warning);
  }
  if (row.kind === 'text') {
    const input = el('input', { id, className: 'panel-control', type: 'text', placeholder: row.placeholder, spellcheck: false });
    input.oninput = () => set(row.key, input.value.trim());
    refresh.set(row.key, () => {
      if (document.activeElement !== input) input.value = value() as string;
    });
    return input;
  }
  if (row.kind === 'width') {
    let fixed = row.suggested;
    const mode = el('select', { id, className: 'panel-control' },
      el('option', { value: 'full' }, 'Full window'),
      el('option', { value: 'fixed' }, 'Fixed width'),
    );
    const input = el('input', { className: 'panel-control', type: 'number', min: '20', max: '400', step: '1',
      ariaLabel: `${row.label} in characters` });
    const amount = el('span', { className: 'with-unit' }, input, 'characters');
    const show = () => {
      const width = value() as number;
      if (width > 0) fixed = width;
      mode.value = width === 0 ? 'full' : 'fixed';
      amount.hidden = width === 0;
      if (input.valueAsNumber !== fixed) input.value = String(fixed);
    };
    mode.onchange = () => {
      set(row.key, mode.value === 'full' ? 0 : fixed);
      show();
    };
    input.oninput = () => {
      if (input.valueAsNumber >= 20 && valid[row.key](input.valueAsNumber)) set(row.key, input.valueAsNumber);
    };
    input.onblur = show;
    refresh.set(row.key, show);
    return el('span', { className: 'width-choice' }, mode, amount);
  }
  const input = el('input', { id, className: 'panel-control', type: 'number', min: String(row.min), max: String(row.max), step: String(row.step) });
  const show = () => (input.value = String(value()));
  // A number takes effect as soon as it is one the setting accepts. Leaving the
  // field puts back the value in use, so a half-typed or refused number doesn't stay.
  input.oninput = () => {
    if (input.value !== '' && valid[row.key](Number(input.value))) set(row.key, Number(input.value));
  };
  input.onblur = show;
  refresh.set(row.key, () => {
    if (document.activeElement !== input) show();
  });
  return row.unit ? el('span', { className: 'with-unit' }, input, row.unit) : input;
}

function page(index: number, host: PanelHost, themes: Promise<ThemeChoice[]> | undefined): HTMLElement {
  refresh.clear();
  if (index === sections.length) {
    const rows = host.actions().filter((action) => action.keys?.length);
    return el('section', {}, ...rows.map((action) => el('div', { className: 'row' }, action.title,
      el('span', { className: 'keys' }, ...action.keys!.map((keys) => el('kbd', {}, keyLabel(keys)))))));
  }
  const section = sections[index]!;
  const reset = el('button', { className: 'panel-control reset' }, 'Reset to defaults');
  reset.onclick = () => resetSettings(section.rows.map((row) => row.key));
  const extra: HTMLElement[] = [];
  if (section.title === 'Appearance') {
    const edit = el('button', { className: 'panel-control' }, 'Edit themes…');
    edit.onclick = host.openThemes;
    extra.push(el('div', { className: 'row' }, 'Theme editor', edit));
  }
  if (section.title === 'Files') {
    const count = el('span', {}, `Recent files (${host.recentCount()})`);
    const clear = el('button', { className: 'panel-control', disabled: host.recentCount() === 0 }, 'Clear');
    clear.onclick = () => {
      host.clearRecent();
      count.textContent = 'Recent files (0)';
      clear.disabled = true;
    };
    extra.push(el('div', { className: 'row' }, count, clear));
  }
  const body = el('section', {},
    ...section.rows.map((row) => {
      const label = el(row.kind === 'buttons' ? 'div' : 'label', {}, row.label);
      if (label instanceof HTMLLabelElement) label.htmlFor = `setting-${row.key}`;
      if (row.hint) label.append(el('small', {}, row.hint));
      const kind = row.kind === 'width' ? ' width-row' : row.kind === 'buttons' ? ' buttons-row' : '';
      return el('div', { className: `row${kind}` }, label, control(row, themes));
    }), ...extra, reset);
  for (const update of refresh.values()) update();
  return body;
}

export function closeSettings(): void {
  if (!panel) return;
  closeFonts?.();
  closeFonts = undefined;
  panel.remove();
  panel = undefined;
  refresh.clear();
  release?.();
  release = undefined;
}

/** Opens the settings over the window, or closes them when they are open. */
export function toggleSettings(host: PanelHost): void {
  if (panel) return closeSettings();
  const before = document.activeElement as HTMLElement | null;
  const titles = [...sections.map((section) => section.title), 'Shortcuts'];
  const tabs = titles.map((title, i) => {
    const tab = el('button', {}, title);
    tab.onclick = () => {
      select(i);
      tab.focus({ preventScroll: true });
    };
    return tab;
  });
  const heading = el('h2');
  const close = el('button', { className: 'close', ariaLabel: 'Close settings' }, '×');
  const sheet = el('div', { className: 'sheet' }, el('nav', { ariaLabel: 'Settings sections' }, ...tabs),
    el('header', {}, heading, close));
  const root = (panel = el('div', { className: 'panel settings', role: 'dialog', ariaModal: 'true', ariaLabel: 'Settings' }, sheet));
  let themes: Promise<ThemeChoice[]> | undefined;

  const select = (index: number) => {
    if (sheet.querySelector('section') && index === shown) return;
    shown = index;
    heading.textContent = titles[index]!;
    tabs.forEach((tab, i) => (i === index ? tab.setAttribute('aria-current', 'page') : tab.removeAttribute('aria-current')));
    sheet.querySelector('section')?.remove();
    if (titles[index] === 'Appearance') themes ??= invoke<ThemeChoice[]>('list_themes').catch(() => []);
    sheet.append(page(index, host, themes));
  };
  close.onclick = closeSettings;
  root.onmousedown = (e) => {
    if (e.target === root) closeSettings();
  };
  const untrap = trapKeys(root, closeSettings);
  release = () => {
    untrap();
    restoreFocus(before);
  };

  document.body.append(root);
  select(shown);
  tabs[shown]!.focus();
}

onSettingChange((key) => {
  if (panel) refresh.get(key)?.();
});
