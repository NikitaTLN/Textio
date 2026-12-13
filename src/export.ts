import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { baseName } from './files';
import { escapeHtml } from './formats/registry';
import { highlightCode } from './highlight';
import { notice } from './notice';
import type { Source } from './preview';
import css from './preview.css?inline';
import { sanitize } from './sanitize';

/** One HTML file that looks like the view: the rendered document with the
    theme's colors, the view's fonts, and its stylesheet inside it. */
export function buildHtml(page: { title: string; body: string; variables: string; scheme: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Textio">
<title>${escapeHtml(page.title)}</title>
<style>
:root { color-scheme: ${page.scheme}; ${page.variables} }
html { background: var(--background); }
body { margin: 0; }
${css}
body > #preview { height: auto; overflow: visible; }
</style>
</head>
<body class="viewing">
<article id="preview"><div>
${page.body}
</div></article>
</body>
</html>
`;
}

/** The theme and font settings in use, as CSS variable declarations. */
function variables(): string {
  const style = document.documentElement.style;
  return Array.from(style)
    .filter((name) => name.startsWith('--'))
    .map((name) => `${name}: ${style.getPropertyValue(name)};`)
    .join(' ');
}

/** Asks where to save, then writes the rendered document there as HTML. */
export async function exportHtml(source: Source, path: string | null): Promise<void> {
  const name = path ? baseName(path).replace(/\.[^.]+$/, '') : 'Untitled';
  const target = await save({
    defaultPath: path ? path.replace(/\.[^./\\]+$/, '') + '.html' : 'Untitled.html',
    filters: [{ name: 'HTML', extensions: ['html'] }],
  });
  if (!target) return;
  try {
    const { render } = await source.format().renderer();
    const page = document.createElement('div');
    page.innerHTML = sanitize(await render(source.editor.view.state.doc.toString(), source.options()));
    await highlightCode(page);
    const html = buildHtml({ title: name, body: page.innerHTML, variables: variables(), scheme: document.documentElement.style.colorScheme || 'light' });
    await invoke('write_file', { path: target, text: html });
    notice(`Exported ${baseName(target)}.`);
  } catch (err) {
    notice(`Can't export ${name}: ${err}`);
  }
}
