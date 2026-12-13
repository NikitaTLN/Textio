import { describe, expect, test } from 'vitest';
import { contrast } from './color';
import { builtinThemes, nonTextTokens, pickTheme, tokens, validateTheme, type Theme } from './theme';
import contrastTheme from './themes/contrast.json';
import ink from './themes/ink.json';
import paper from './themes/paper.json';

// Every theme file in the folder, in the order the app lists them.
const files = import.meta.glob<Theme>('./themes/*.json', { import: 'default', eager: true });
const themes = builtinThemes.map((id) => files[`./themes/${id}.json`]!);

test('contrast ratio matches the WCAG reference values', () => {
  expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
  expect(contrast('#ffffff', '#000000')).toBeCloseTo(21);
  expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
});

describe.each(themes)('built-in theme $name', (theme) => {
  test('passes the schema check', () => {
    expect(validateTheme(theme)).toBeNull();
    expect(Object.keys(theme.colors).sort()).toEqual([...tokens].sort());
  });

  test('text reaches WCAG AA contrast on the background', () => {
    for (const token of tokens) {
      if (nonTextTokens.has(token)) continue;
      const ratio = contrast(theme.colors[token]!, theme.colors.background!);
      expect(ratio, `${token} is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('editor text and the caret stay legible on the active line', () => {
    const { colors } = theme;
    // The active line paints 40% selection over the document in sRGB (editor.ts).
    const active = '#' + [1, 3, 5].map((i) => {
      const background = parseInt(colors.background!.slice(i, i + 2), 16);
      const selection = parseInt(colors.selection!.slice(i, i + 2), 16);
      return Math.round(background * 0.6 + selection * 0.4).toString(16).padStart(2, '0');
    }).join('');
    for (const token of tokens) {
      if (token !== 'text' && !token.startsWith('syntax-') && !token.startsWith('code-')) continue;
      const ratio = contrast(colors[token]!, active);
      expect(ratio, `${token} on the active line is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(colors.cursor!, active)).toBeGreaterThanOrEqual(3);
    // Vim uses the document background as the text color inside its block cursor.
    expect(contrast(colors.cursor!, colors.background!)).toBeGreaterThanOrEqual(4.5);
  });

  test('text reaches WCAG AA contrast on panels, selections, and code blocks', () => {
    const surfaces: [string, string[]][] = [
      ['surface', ['accent', 'text', 'text-muted']],
      ['selection', ['text']],
      ['preview-code-background', ['preview-inline-code', ...tokens.filter((token) => token.startsWith('code-'))]],
    ];
    for (const [surface, colors] of surfaces) {
      for (const token of colors) {
        const ratio = contrast(theme.colors[token]!, theme.colors[surface]!);
        expect(ratio, `${token} on ${surface} is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

test('the mode picks the theme, and system follows the OS', () => {
  const pair = { light: paper as Theme, dark: ink as Theme };
  expect(pickTheme('light', pair, true).id).toBe('paper');
  expect(pickTheme('dark', pair, false).id).toBe('ink');
  expect(pickTheme('system', pair, true).id).toBe('ink');
  expect(pickTheme('system', pair, false).id).toBe('paper');
});

test('every theme file is a built-in theme, and each has its own id and name', () => {
  expect(Object.keys(files).sort()).toEqual(builtinThemes.map((id) => `./themes/${id}.json`).sort());
  expect(themes.map((theme) => theme.id)).toEqual(builtinThemes);
  expect(new Set(themes.map((theme) => theme.name)).size).toBe(themes.length);
});

test('there are light and dark themes to choose from, starting with the two defaults', () => {
  expect(themes.slice(0, 4).map((theme) => theme.type)).toEqual(['light', 'dark', 'light', 'dark']);
  expect(themes.filter((theme) => theme.type === 'light').length).toBeGreaterThanOrEqual(5);
  expect(themes.filter((theme) => theme.type === 'dark').length).toBeGreaterThanOrEqual(5);
});

test('the high-contrast theme reaches 7:1 for all text', () => {
  for (const token of tokens) {
    if (nonTextTokens.has(token)) continue;
    const ratio = contrast(contrastTheme.colors[token], contrastTheme.colors.background);
    expect(ratio, `${token} is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(7);
  }
});

describe('the schema check says what is wrong', () => {
  const broken = (change: (theme: Record<string, unknown> & { colors: Record<string, unknown> }) => void) => {
    const copy = structuredClone(paper) as never as Record<string, unknown> & { colors: Record<string, unknown> };
    change(copy);
    return validateTheme(copy);
  };

  test.each([
    ['not an object', () => validateTheme('paper'), 'not a theme object'],
    ['an array', () => validateTheme([]), 'not a theme object'],
    ['a bad id', () => broken((t) => (t.id = '../etc')), '"id"'],
    ['no name', () => broken((t) => (t.name = '  ')), '"name"'],
    ['a bad type', () => broken((t) => (t.type = 'sepia')), '"type"'],
    ['no colors', () => broken((t) => delete (t as Record<string, unknown>).colors), '"colors"'],
    ['a missing color', () => broken((t) => delete t.colors.accent), '"accent" is missing'],
    ['a color that is not hex', () => broken((t) => (t.colors.text = 'red')), '"text" must look like'],
    ['a short hex color', () => broken((t) => (t.colors.text = '#fff')), '"text" must look like'],
    ['an unknown color', () => broken((t) => (t.colors.glow = '#ffffff')), '"glow"'],
  ])('%s', (_name, check, message) => {
    expect(check()).toContain(message);
  });
});
