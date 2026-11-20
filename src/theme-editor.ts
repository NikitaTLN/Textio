import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { contrast } from './color';
import { el, restoreFocus, trapKeys } from './dom';
import { baseName } from './files';
import { notice } from './notice';
import { setSetting, settings } from './settings';
import { nonTextTokens, tokens, validateTheme, type Theme } from './theme';
import './theme-editor.css';

/** A theme in the list. One whose file can't be used has an error instead. */
interface Entry {
  id: string;
  builtin: boolean;
  theme?: Theme;
  error?: string;
}

const groups: [title: string, tokens: [token: string, label: string][]][] = [
  ['Interface', [
    ['background', 'Background'], ['surface', 'Panels'], ['border', 'Borders'], ['text', 'Text'],
    ['text-muted', 'Muted text'], ['accent', 'Accent'], ['selection', 'Selection'], ['cursor', 'Cursor'],
  ]],
  ['Editor', [
    ['syntax-heading', 'Headings'], ['syntax-emphasis', 'Emphasis'], ['syntax-strong', 'Strong'], ['syntax-link', 'Links'],
    ['syntax-code', 'Code'], ['syntax-quote', 'Quotes'], ['syntax-list-marker', 'Markers'], ['syntax-comment', 'Comments'],
  ]],
  ['Code', [
    ['code-keyword', 'Keywords'], ['code-string', 'Strings'], ['code-number', 'Numbers'], ['code-function', 'Functions'],
    ['code-type', 'Types'], ['code-punctuation', 'Punctuation'], ['code-comment', 'Comments'],
  ]],
  ['View', [
    ['preview-text', 'Text'], ['preview-heading', 'Headings'], ['preview-link', 'Links'], ['preview-inline-code', 'Inline code'],
    ['preview-code-background', 'Code background'], ['preview-blockquote-border', 'Quote bar'],
    ['preview-table-border', 'Table lines'], ['preview-rule', 'Rule'],
  ]],
];

type Piece = string | [token: string, text: string];

/** Marks which theme colors an element shows, and sets them. */
function paint<T extends HTMLElement>(node: T, colors: Record<string, string>): T {
  for (const [property, token] of Object.entries(colors)) node.style.setProperty(property, `var(--${token})`);
  if (Object.keys(colors).length) node.dataset.token = Object.values(colors).join(' ');
  return node;
}

const line = (...pieces: Piece[]) =>
  el('div', {}, ...pieces.map((piece) => (typeof piece === 'string' ? piece : paint(el('span', {}, piece[1]), { color: piece[0] }))));

/** A short document, as the editor and as the view show it, that uses every
    color of a theme. A new token needs a place here. */
export function sample(): HTMLElement {
  const code = (background: boolean) =>
    paint(
      el('pre', {},
        line(['code-keyword', 'const'], ' total ', ['code-punctuation', '='], ' ', ['code-function', 'add'], ['code-punctuation', '('],
          ['code-number', '40'], ['code-punctuation', ','], ' ', ['code-number', '2'], ['code-punctuation', ');'], ' ', ['code-comment', '// why']),
        line(['code-keyword', 'let'], ' name', ['code-punctuation', ':'], ' ', ['code-type', 'Text'], ' ', ['code-punctuation', '='], ' ', ['code-string', '"Textio"'], ['code-punctuation', ';']),
      ),
      background ? { background: 'preview-code-background' } : {},
    );

  const editor = paint(
    el('div', { className: 'sample-editor' },
      line(['syntax-list-marker', '# '], ['syntax-heading', 'Morning pages']),
      line('Some ', ['syntax-emphasis', '*soft*'], ' and ', ['syntax-strong', '**loud**'], ' words, ', ['syntax-code', '`code`'], ','),
      line('and a ', ['syntax-link', '[link](https://example.com)'], '.'),
      line(['syntax-quote', '> A quoted line']),
      line(['syntax-list-marker', '- '], 'A list item'),
      line(['syntax-comment', '<!-- a comment -->']),
      el('div', {}, paint(el('span', {}, 'selected text'), { background: 'selection' }), paint(el('span', { className: 'caret' }), { background: 'cursor' })),
      code(false),
    ),
    { color: 'text' },
  );

  const chrome = paint(
    el('div', { className: 'sample-chrome' }, paint(el('span', {}, 'Markdown · 42 words'), { color: 'text-muted' }), paint(el('span', {}, 'Accent'), { color: 'accent' })),
    { background: 'surface', 'border-color': 'border' },
  );

  const cell = (text: string) => paint(el('td', {}, text), { 'border-color': 'preview-table-border' });
  const view = paint(
    el('div', { className: 'sample-view' },
      paint(el('h3', {}, 'Morning pages'), { color: 'preview-heading' }),
      el('p', {}, 'Rendered text with a ', paint(el('a', {}, 'link'), { color: 'preview-link' }), ' and ',
        paint(el('code', {}, 'inline code'), { color: 'preview-inline-code', background: 'preview-code-background' }), '.'),
      paint(el('blockquote', {}, 'A quoted line'), { 'border-color': 'preview-blockquote-border' }),
      code(true),
      el('table', {}, el('tr', {}, cell('Format'), cell('Markdown'))),
      paint(el('hr'), { background: 'preview-rule' }),
    ),
    { color: 'preview-text' },
  );

  return paint(el('div', { className: 'sample' }, editor, chrome, view), { background: 'background' });
}

const copyOf = (theme: Theme): Theme => ({ ...theme, colors: { ...theme.colors } });

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'theme';

/** An id for a new theme that no other theme has. */
export function freeId(name: string, taken: readonly string[]): string {
  const base = slug(name);
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    if (!taken.includes(id)) return id;
  }
}

function lock(): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-label', 'Built-in');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M4.5 7V5a3.5 3.5 0 0 1 7 0v2H13v7H3V7zm2 0h3V5a1.5 1.5 0 0 0-3 0z');
  svg.append(path);
  return svg;
}

let root: HTMLElement | undefined;
let flush: () => void = () => {};
let release: () => void = () => {};

export function closeThemes(): void {
  flush();
  release();
  root?.remove();
  root = undefined;
}

/** Opens the theme editor over the window, or closes it when it is open.
    `preview` shows an edited theme in the app, if the app is using it. */
export async function toggleThemes(preview: (theme: Theme) => void): Promise<void> {
  if (root) return closeThemes();
  const before = document.activeElement as HTMLElement | null;
  const list = el('ul');
  const detail = el('div', { className: 'detail' });
  const demo = sample();
  const close = el('button', { className: 'close', ariaLabel: 'Close themes' }, '×');
  const importButton = el('button', {}, 'Import…');
  const sheet = el('div', { className: 'sheet' }, el('nav', {}, el('h2', {}, 'Themes'), list, importButton), detail, demo, close);
  const overlay = (root = el('div', { className: 'themes', role: 'dialog', ariaModal: 'true', ariaLabel: 'Themes' }, sheet));
  document.body.append(overlay);

  let entries: Entry[] = [];
  let current: Entry | undefined;
  /** The selected theme as it was when it was selected, for Revert. */
  let original: Theme | undefined;
  let timer: number | undefined;
  let unsaved: Theme | undefined;

  const done = () => {
    closeThemes();
    restoreFocus(before);
  };
  // A change is shown at once and written to the theme's file after a short pause.
  flush = () => {
    clearTimeout(timer);
    if (unsaved) void invoke('save_theme', { theme: unsaved }).catch((err) => notice(`Can't save the theme: ${err}`));
    unsaved = undefined;
  };
  const changed = (theme: Theme) => {
    show(theme);
    preview(theme);
    unsaved = theme;
    clearTimeout(timer);
    timer = window.setTimeout(flush, 400);
  };
  const show = (theme: Theme) => {
    for (const token of tokens) demo.style.setProperty(`--${token}`, theme.colors[token]!);
    demo.style.colorScheme = theme.type;
  };

  const drawList = () => {
    list.replaceChildren(
      ...entries.map((entry) => {
        const row = el('button', {}, entry.theme?.name ?? entry.id);
        if (entry.builtin) row.append(lock());
        if (entry.error) row.append(el('span', { className: 'broken' }, 'broken'));
        if (entry === current) row.setAttribute('aria-current', 'true');
        row.onclick = () => select(entry);
        return el('li', {}, row);
      }),
    );
  };

  const select = (entry: Entry | undefined) => {
    flush();
    current = entry;
    original = entry?.theme && copyOf(entry.theme);
    drawList();
    drawDetail();
  };

  const add = async (theme: Theme) => {
    await invoke('save_theme', { theme });
    const entry: Entry = { id: theme.id, builtin: false, theme };
    entries.push(entry);
    select(entry);
  };

  const drawDetail = () => {
    const entry = current;
    if (!entry) return detail.replaceChildren();
    const theme = entry.theme;
    const remove = el('button', {}, 'Delete');
    remove.onclick = async () => {
      // The first click asks, the second one deletes.
      if (remove.textContent === 'Delete') return void (remove.textContent = 'Really delete?');
      unsaved = undefined;
      await invoke('delete_theme', { id: entry.id });
      if (settings().lightTheme === entry.id) setSetting('lightTheme', 'paper');
      if (settings().darkTheme === entry.id) setSetting('darkTheme', 'ink');
      entries = entries.filter((other) => other !== entry);
      select(entries[0]);
    };
    if (!theme) {
      return detail.replaceChildren(el('h2', {}, entry.id), el('p', { className: 'hint' }, `This theme can't be used: ${entry.error}.`), el('div', { className: 'buttons' }, remove));
    }
    show(theme);

    const slot = theme.type === 'light' ? 'lightTheme' : 'darkTheme';
    const use = el('button', { disabled: settings()[slot] === theme.id }, `Use as the ${theme.type} theme`);
    use.onclick = () => {
      flush();
      setSetting(slot, theme.id);
      use.disabled = true;
    };
    const duplicate = el('button', {}, 'Duplicate');
    duplicate.onclick = () => {
      const name = `${theme.name} copy`;
      void add({ ...copyOf(theme), id: freeId(name, entries.map((other) => other.id)), name });
    };
    const exportButton = el('button', {}, 'Export…');
    exportButton.onclick = async () => {
      const path = await save({ defaultPath: `${theme.id}.json`, filters: [{ name: 'Theme', extensions: ['json'] }] });
      if (path) void invoke('write_file', { path, text: `${JSON.stringify(theme, null, 2)}\n` }).catch((err) => notice(`Can't export the theme: ${err}`));
    };
    const revert = el('button', {}, 'Revert');
    revert.onclick = () => {
      Object.assign(theme, copyOf(original!));
      changed(theme);
      drawList();
      drawDetail();
    };

    const name = el('input', { type: 'text', value: theme.name, disabled: entry.builtin, ariaLabel: 'Theme name' });
    name.oninput = () => {
      if (!name.value.trim()) return;
      theme.name = name.value.trim();
      changed(theme);
      drawList();
    };
    const type = el('select', { disabled: entry.builtin, ariaLabel: 'Kind of theme' }, el('option', { value: 'light' }, 'Light'), el('option', { value: 'dark' }, 'Dark'));
    type.value = theme.type;
    type.onchange = () => {
      theme.type = type.value as Theme['type'];
      changed(theme);
      drawDetail();
    };

    /** Recomputes each contrast ratio. They all depend on the background. */
    const raters: (() => void)[] = [];
    const rows = groups.flatMap(([title, group]) => [
      el('h3', {}, title),
      ...group.map(([token, label]) => {
        const picker = el('input', { type: 'color', value: theme.colors[token]!, disabled: entry.builtin, ariaLabel: `${label} color` });
        const hex = el('input', { type: 'text', value: theme.colors[token]!, disabled: entry.builtin, maxLength: 7, spellcheck: false, ariaLabel: `${label} hex` });
        const ratio = el('output');
        const rate = () => {
          if (nonTextTokens.has(token)) return;
          const value = contrast(theme.colors[token]!, theme.colors.background!);
          ratio.textContent = `${value.toFixed(1)}:1`;
          ratio.className = value < 4.5 ? 'low' : '';
          ratio.title = value < 4.5 ? 'Hard to read on the background. 4.5:1 or more is recommended.' : 'Contrast with the background';
        };
        const setColor = (color: string) => {
          theme.colors[token] = picker.value = hex.value = color.toLowerCase();
          changed(theme);
          for (const each of token === 'background' ? raters : [rate]) each();
        };
        picker.oninput = () => setColor(picker.value);
        hex.oninput = () => {
          if (/^#[0-9a-f]{6}$/i.test(hex.value)) setColor(hex.value);
        };
        hex.onchange = () => (hex.value = theme.colors[token]!);
        raters.push(rate);
        rate();
        return el('label', { className: 'row' }, label, ratio, picker, hex);
      }),
    ]);

    const scroll = detail.querySelector('.tokens')?.scrollTop ?? 0;
    detail.replaceChildren(
      el('div', { className: 'head' }, name, type),
      el('div', { className: 'buttons' }, use, duplicate, exportButton, ...(entry.builtin ? [] : [revert, remove])),
      ...(entry.builtin ? [el('p', { className: 'hint' }, 'A built-in theme can’t be changed. Duplicate it to make your own.')] : []),
      el('div', { className: 'tokens' }, ...rows),
    );
    detail.querySelector('.tokens')!.scrollTop = scroll;
  };

  importButton.onclick = async () => {
    const path = await open({ multiple: false, directory: false, filters: [{ name: 'Theme', extensions: ['json'] }] });
    if (typeof path !== 'string') return;
    try {
      const theme = JSON.parse(await invoke<string>('read_file', { path })) as Theme;
      // The file's own id may be taken or missing; the name decides the new one.
      const taken = entries.map((entry) => entry.id);
      if (typeof theme?.id !== 'string' || taken.includes(theme.id)) theme.id = freeId(String(theme?.name ?? 'theme'), taken);
      const problem = validateTheme(theme);
      if (problem) throw problem;
      await add(theme);
    } catch (problem) {
      notice(`Can't import ${baseName(path)}: ${problem}.`);
    }
  };
  close.onclick = done;
  overlay.onmousedown = (e) => {
    if (e.target === overlay) done();
  };
  release = trapKeys(sheet, done);

  const listed = await invoke<{ id: string; builtin: boolean; theme?: unknown; error?: string }[]>('list_themes');
  entries = listed.map(({ id, builtin, theme, error }) => {
    const problem = error ?? validateTheme(theme);
    return problem ? { id, builtin, error: problem } : { id, builtin, theme: theme as Theme };
  });
  // Start on the theme the window is showing.
  const showing = document.documentElement.style.colorScheme === 'dark' ? settings().darkTheme : settings().lightTheme;
  select(entries.find((entry) => entry.id === showing) ?? entries[0]);
  list.querySelector<HTMLElement>('[aria-current]')?.focus();
}
