export interface Theme {
  id: string;
  name: string;
  type: 'light' | 'dark';
  colors: Record<string, string>;
}

/** Every token a theme must define. Each one becomes the CSS variable `--<token>`. */
export const tokens = [
  'background',
  'surface',
  'border',
  'text',
  'text-muted',
  'accent',
  'selection',
  'cursor',
  'syntax-heading',
  'syntax-emphasis',
  'syntax-strong',
  'syntax-link',
  'syntax-code',
  'syntax-quote',
  'syntax-list-marker',
  'syntax-comment',
  'code-keyword',
  'code-string',
  'code-number',
  'code-function',
  'code-type',
  'code-punctuation',
  'code-comment',
  'preview-text',
  'preview-heading',
  'preview-link',
  'preview-inline-code',
  'preview-code-background',
  'preview-blockquote-border',
  'preview-table-border',
  'preview-rule',
] as const;

/** Tokens that color things other than text, so the contrast rule doesn't apply. */
export const nonTextTokens: ReadonlySet<string> = new Set([
  'background',
  'surface',
  'border',
  'selection',
  'cursor',
  'preview-code-background',
  'preview-blockquote-border',
  'preview-table-border',
  'preview-rule',
]);

/** The ids of the themes that ship with Textio. They are read-only. */
export const builtinThemes: readonly string[] = [
  'paper', 'ink', 'sepia', 'contrast', 'mist', 'meadow', 'blossom', 'night', 'forest', 'dusk',
  'claude-light', 'claude-dark', 'codex-light', 'codex-dark', 'vscode-light', 'vscode-dark',
];

/** Checks a theme against the schema. Returns what is wrong with it, or null
    when it can be used. */
export function validateTheme(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'it is not a theme object';
  const theme = value as Record<string, unknown>;
  if (typeof theme.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(theme.id)) {
    return '"id" must be lowercase letters, digits, "-" or "_"';
  }
  if (typeof theme.name !== 'string' || !theme.name.trim()) return '"name" is missing';
  if (theme.type !== 'light' && theme.type !== 'dark') return '"type" must be "light" or "dark"';
  const colors = theme.colors;
  if (typeof colors !== 'object' || colors === null || Array.isArray(colors)) return '"colors" is missing';
  for (const token of tokens) {
    const color = (colors as Record<string, unknown>)[token];
    if (color === undefined) return `the color "${token}" is missing`;
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return `the color "${token}" must look like #1a2b3c`;
  }
  const extra = Object.keys(colors).find((key) => !(tokens as readonly string[]).includes(key));
  return extra === undefined ? null : `"${extra}" is not a color Textio knows`;
}

export function pickTheme(
  mode: 'light' | 'dark' | 'system',
  themes: { light: Theme; dark: Theme },
  systemDark: boolean,
): Theme {
  return mode === 'dark' || (mode === 'system' && systemDark) ? themes.dark : themes.light;
}

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  for (const token of tokens) {
    const color = theme.colors[token];
    if (color) root.style.setProperty(`--${token}`, color);
  }
  root.style.colorScheme = theme.type;
}
