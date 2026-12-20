// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { version } from '../package.json';
import readme from '../README.md?raw';
import site from '../site/index.html?raw';
import cargo from '../src-tauri/Cargo.toml?raw';

document.open();
document.write(site);
document.close();

test('the website and README offer the desktop version', () => {
  expect(cargo.match(/^version = "(.+)"/m)?.[1]).toBe(version);
  expect(readme.match(/^## Download Textio (.+)$/m)?.[1]).toBe(version);
  expect(document.querySelector('.brand a')?.textContent).toBe(`v${version}`);
  const downloads = Array.from(document.querySelectorAll('a[href^="downloads/"]'), (a) => a.getAttribute('href'));
  expect(downloads).toEqual(['Textio-Windows-x64-Setup.exe', 'Textio-macOS-arm64.dmg', 'SHA256SUMS.txt']
    .map((file) => `downloads/${file}?v=${version}`));
});

test('the entire website starts in Ink and follows the selected theme', () => {
  const checkTheme = (theme: string) => {
    expect(document.documentElement.dataset.theme).toBe(theme);
    expect(document.querySelector('.themes [aria-pressed="true"]')?.getAttribute('title')).toBe(theme);
  };
  checkTheme('Ink');
  for (const theme of ['Paper', 'Sepia', 'Ink']) {
    document.querySelector<HTMLButtonElement>(`.themes [title="${theme}"]`)!.click();
    checkTheme(theme);
  }
});

test('Zen hides the toolbar while Edit and View keep working', () => {
  const zen = document.querySelector<HTMLButtonElement>('#zen')!;
  const tools = document.querySelector<HTMLElement>('.tools')!;
  expect(tools.hidden).toBe(false);
  zen.click();
  document.querySelector<HTMLButtonElement>('.modes button')!.click();
  expect(document.querySelector('pre')?.getAttribute('aria-hidden')).toBe('false');
  expect(tools.hidden).toBe(true);
  document.querySelector<HTMLButtonElement>('#switch')!.click();
  expect(document.querySelector('article')?.getAttribute('aria-hidden')).toBe('false');
  zen.click();
  expect(tools.hidden).toBe(false);
});
