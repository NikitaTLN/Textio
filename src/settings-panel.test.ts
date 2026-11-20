import { expect, test, vi } from 'vitest';
import { defaults, valid, type Settings } from './settings';

vi.mock('./settings-panel.css', () => ({}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const { sections } = await import('./settings-panel');

const rows = sections.flatMap((section) => section.rows);

test('every setting has exactly one row', () => {
  const expected = Object.keys(defaults).filter((key) => key !== 'version').sort();
  expect(rows.map((row) => row.key).sort()).toEqual(expected);
});

test('the limits a number field shows are the ones the setting accepts', () => {
  for (const row of rows) {
    if (row.kind !== 'number') continue;
    const accepts = valid[row.key as keyof Settings];
    expect(accepts(row.min), `${row.key} min`).toBe(true);
    expect(accepts(row.max), `${row.key} max`).toBe(true);
    expect(accepts(row.max + 1), `${row.key} above max`).toBe(false);
    expect(accepts(defaults[row.key]), `${row.key} default`).toBe(true);
  }
});

test('every choice offers the default', () => {
  for (const row of rows) {
    if (row.kind === 'choice') expect(row.options.map(([value]) => value)).toContain(defaults[row.key]);
  }
});
