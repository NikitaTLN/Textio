import hljs from 'highlight.js/lib/core';
import type { LanguageFn } from 'highlight.js';
import { sanitize } from './sanitize';

type Loader = () => Promise<{ default: LanguageFn }>;

// One import() per language, so each one is its own chunk and loads on first use.
const loaders: Record<string, Loader> = {
  bash: () => import('highlight.js/lib/languages/bash'),
  c: () => import('highlight.js/lib/languages/c'),
  cpp: () => import('highlight.js/lib/languages/cpp'),
  csharp: () => import('highlight.js/lib/languages/csharp'),
  css: () => import('highlight.js/lib/languages/css'),
  diff: () => import('highlight.js/lib/languages/diff'),
  dockerfile: () => import('highlight.js/lib/languages/dockerfile'),
  go: () => import('highlight.js/lib/languages/go'),
  ini: () => import('highlight.js/lib/languages/ini'),
  java: () => import('highlight.js/lib/languages/java'),
  javascript: () => import('highlight.js/lib/languages/javascript'),
  json: () => import('highlight.js/lib/languages/json'),
  kotlin: () => import('highlight.js/lib/languages/kotlin'),
  lua: () => import('highlight.js/lib/languages/lua'),
  makefile: () => import('highlight.js/lib/languages/makefile'),
  markdown: () => import('highlight.js/lib/languages/markdown'),
  php: () => import('highlight.js/lib/languages/php'),
  python: () => import('highlight.js/lib/languages/python'),
  ruby: () => import('highlight.js/lib/languages/ruby'),
  rust: () => import('highlight.js/lib/languages/rust'),
  sql: () => import('highlight.js/lib/languages/sql'),
  swift: () => import('highlight.js/lib/languages/swift'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  xml: () => import('highlight.js/lib/languages/xml'),
  yaml: () => import('highlight.js/lib/languages/yaml'),
};

const aliases: Record<string, string> = {
  'c++': 'cpp', cs: 'csharp', docker: 'dockerfile', golang: 'go', h: 'c', html: 'xml', js: 'javascript',
  jsx: 'javascript', kt: 'kotlin', make: 'makefile', md: 'markdown', py: 'python', rb: 'ruby', rs: 'rust',
  sh: 'bash', shell: 'bash', svg: 'xml', toml: 'ini', ts: 'typescript', tsx: 'typescript', yml: 'yaml', zsh: 'bash',
};

const loading = new Map<string, Promise<boolean>>();

/** Loads a language by name or alias. Resolves to its highlight.js name, or
    null when the language isn't known. */
export async function loadLanguage(name: string): Promise<string | null> {
  const id = aliases[name.toLowerCase()] ?? name.toLowerCase();
  const loader = loaders[id];
  if (!loader) return null;
  if (!loading.has(id)) {
    loading.set(id, loader().then((module) => (hljs.registerLanguage(id, module.default), true), () => false));
  }
  return (await loading.get(id)) ? id : null;
}

export const isLoaded = (id: string) => hljs.getLanguage(id) !== undefined;
const highlighted = new WeakSet<HTMLElement>();

/** Highlights every code block under `root` that names a language. Blocks with
    an unknown or missing language are left as plain code. */
export async function highlightCode(root: ParentNode, current = () => true): Promise<void> {
  let start = performance.now();
  for (const code of root.querySelectorAll<HTMLElement>('pre code, pre.src')) {
    // Let input and painting through even when every language is already loaded.
    if (performance.now() - start >= 5) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      start = performance.now();
    }
    if (!current()) return;
    if (highlighted.has(code)) continue;
    const named = /(?:^|\s)(?:language-|lang-|src-)([\w+#-]+)/.exec(`${code.className} ${code.parentElement?.className ?? ''}`);
    const language = await loadLanguage(named?.[1] ?? code.dataset.lang ?? '');
    if (!current()) return;
    if (!language || !root.contains(code)) continue;
    code.innerHTML = sanitize(hljs.highlight(code.textContent ?? '', { language }).value);
    code.classList.add('hljs');
    highlighted.add(code);
  }
}
