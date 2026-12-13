import { expect, test } from 'vitest';
import { formats } from './formats/registry';
import main from './main.ts?raw';
import menu from '../src-tauri/src/menu.rs?raw';
import { defaults, type Settings } from './settings';

const fixed = main.split('const fixed: Action[] = [')[1]!.split('\n];')[0]!;
const paletteTitles = [...fixed.matchAll(/title: '([^']+)'/g)].map(([, title]) => title);
const menuTitles = [...menu.matchAll(/\b(?:action|toggle)\(\s*"([^"]+)"/g)].map(([, title]) => title);

test('every fixed palette action has exactly one macOS menu item', () => {
  expect(menuTitles.sort()).toEqual(paletteTitles.sort());
  expect(fixed).toContain('title: `Format: ${f.name}`');
  const menuFormats = menu.match(/const FORMATS: &\[&str\] = &\[([\s\S]*?)\];/)![1]!;
  expect([...menuFormats.matchAll(/"([^"]+)"/g)].map(([, name]) => name)).toEqual(formats.map(({ name }) => name));
});

test('macOS menu shortcuts match the palette without collisions', () => {
  const actionKeys = new Map(
    [...fixed.matchAll(/title: '([^']+)', keys: (?:isMac \? )?\['(Mod-[^']+)'/g)].map(([, title, key]) => [title, key]),
  );
  const menuKeys = new Map(
    [...menu.matchAll(/\b(?:action|toggle)\(\s*"([^"]+)",\s*"[^"]+",\s*Some\("(Cmd\+[^"]+)"\)/g)]
      .map(([, title, key]) => [title, key!.replace(/^Cmd\+/, 'Mod-').replace(/\+([a-z0-9])$/i, '-$1').toLowerCase()]),
  );
  expect(menuKeys).toEqual(new Map([...actionKeys].map(([title, key]) => [title, key!.toLowerCase()])));
  const systemKeys = ['mod-a', 'mod-h', 'mod-alt-h', 'mod-c', 'mod-m', 'mod-q', 'mod-v', 'mod-w', 'mod-x', 'mod-z', 'mod-shift-z'];
  const allKeys = [...menuKeys.values(), ...systemKeys];
  expect(new Set(allKeys).size).toBe(allKeys.length);
});

test('menu checkmarks use the same defaults as settings', () => {
  const toggles = [...menu.matchAll(/\btoggle\(\s*"[^"]+",\s*"[^"]+",\s*(?:None|Some\("[^"]+"\)),\s*"([^"]+)",\s*(true|false)/g)];
  expect(toggles).toHaveLength(7);
  for (const [, setting, checked] of toggles) {
    expect(defaults[setting as keyof Settings]).toBe(checked === 'true');
  }
});
