import { describe, expect, test } from 'vitest';
import { contrast } from './color';
import { nonTextTokens, pickTheme, tokens, type Theme } from './theme';
import ink from './themes/ink.json';
import paper from './themes/paper.json';

const themes = [paper, ink] as Theme[];

test('contrast ratio matches the WCAG reference values', () => {
  expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
  expect(contrast('#ffffff', '#000000')).toBeCloseTo(21);
  expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
});

describe.each(themes)('built-in theme $name', (theme) => {
  test('defines exactly the tokens in the schema, as #rrggbb', () => {
    expect(Object.keys(theme.colors).sort()).toEqual([...tokens].sort());
    for (const color of Object.values(theme.colors)) expect(color).toMatch(/^#[0-9a-f]{6}$/);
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
