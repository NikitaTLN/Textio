import { describe, expect, test } from 'vitest';
import { contrast } from './color';
import { builtinThemes, nonTextTokens, pickTheme, tokens, validateTheme, type Theme } from './theme';
import contrastTheme from './themes/contrast.json';
import ink from './themes/ink.json';
import paper from './themes/paper.json';
import sepia from './themes/sepia.json';

const themes = [paper, ink, sepia, contrastTheme] as Theme[];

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
});

test('the mode picks the theme, and system follows the OS', () => {
  const pair = { light: paper as Theme, dark: ink as Theme };
  expect(pickTheme('light', pair, true).id).toBe('paper');
  expect(pickTheme('dark', pair, false).id).toBe('ink');
  expect(pickTheme('system', pair, true).id).toBe('ink');
  expect(pickTheme('system', pair, false).id).toBe('paper');
});

test('the built-in themes are a light, a dark, a sepia, and a high-contrast one', () => {
  expect(themes.map((theme) => theme.id)).toEqual(builtinThemes);
  expect(themes.map((theme) => theme.type)).toEqual(['light', 'dark', 'light', 'dark']);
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
