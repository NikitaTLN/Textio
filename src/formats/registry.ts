import type { Extension } from '@codemirror/state';

export interface RenderOptions {
  /** What the math between dollar signs is written in. */
  math: 'typst' | 'latex' | 'off';
  /** Show front matter instead of hiding it. */
  frontMatter: boolean;
}

/** Turns a document into HTML. The result is sanitized before it reaches the DOM. */
export type Render = (source: string, opts: RenderOptions) => string | Promise<string>;

export interface Format {
  id: string;
  name: string;
  extensions: string[];
  /** The renderer for the view mode, loaded the first time it is needed. */
  renderer: () => Promise<{ render: Render }>;
  /** The editor's highlighting, loaded when a file of this format is opened. */
  mode?: () => Promise<{ default: Extension }>;
}

// To add a format: one renderer file next to this one, and one line here.
export const formats: Format[] = [
  { id: 'markdown', name: 'Markdown', extensions: ['md', 'markdown', 'mdown'], renderer: () => import('./markdown'), mode: () => import('../modes/markdown') },
  { id: 'asciidoc', name: 'AsciiDoc', extensions: ['adoc', 'asciidoc'], renderer: () => import('./asciidoc'), mode: () => import('../modes/asciidoc') },
  { id: 'org', name: 'Org-mode', extensions: ['org'], renderer: () => import('./org'), mode: () => import('../modes/org') },
  { id: 'djot', name: 'Djot', extensions: ['dj', 'djot'], renderer: () => import('./djot'), mode: () => import('../modes/djot') },
  { id: 'textile', name: 'Textile', extensions: ['textile'], renderer: () => import('./textile'), mode: () => import('../modes/textile') },
  { id: 'text', name: 'Plain text', extensions: ['txt'], renderer: () => import('./text') },
];

/** The format for a file, picked by its extension. An unknown extension is
    plain text. A document with no file yet gets `fallback`, the default format. */
export function formatFor(path: string | null, fallback = 'markdown'): Format {
  if (path === null) return formats.find((f) => f.id === fallback) ?? formats[0]!;
  const ext = /\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase();
  return formats.find((f) => ext !== undefined && f.extensions.includes(ext)) ?? formats.find((f) => f.id === 'text')!;
}

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
