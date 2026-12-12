import hljs from 'highlight.js/lib/core';
import type { LanguageFn } from 'highlight.js';
import DOMPurify from 'dompurify';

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

const loading = new Map<string, Promise<string | null>>();

/** Aliases share a single pending or completed import. */
export function loadLanguage(name: string): Promise<string | null> {
  const key = name.toLowerCase();
  const id = aliases[key] ?? key;
  const loader = loaders[id];
  if (!loader) return Promise.resolve(null);
  let pending = loading.get(id);
  if (!pending) {
    pending = loader().then((module) => {
      hljs.registerLanguage(id, module.default);
      return id;
    }, () => null);
    loading.set(id, pending);
  }
  return pending;
}

export const isLoaded = (id: string) => hljs.getLanguage(id) !== undefined;
const highlighted = new WeakSet<HTMLElement>();

// Post a task so input and paints can run without the delay of nested timers.
function yieldToInput(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      port2.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

function blockLanguage(code: HTMLElement) {
  const named = /(?:^|\s)(?:language-|lang-|src-)([\w+#-]+)/.exec(`${code.className} ${code.parentElement?.className ?? ''}`);
  return loadLanguage(named?.[1] ?? code.dataset.lang ?? '');
}

/** Highlights every code block under `root` that names a language. Blocks with
    an unknown or missing language are left as plain code. */
export async function highlightCode(root: ParentNode, current = () => true): Promise<void> {
  let start = performance.now();
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('pre code, pre.src'));
  const groupSize = 16;
  const batch: HTMLElement[] = [];
  let html = '';

  // Parse small groups once. Only highlight.js spans and text belong in code.
  function flush() {
    if (!batch.length) return;
    const clean = DOMPurify.sanitize(html, { RETURN_DOM: true, ALLOWED_TAGS: ['span'], ALLOWED_ATTR: ['class'] });
    html = '';
    const codes = batch.splice(0);
    if (clean.childNodes.length !== codes.length) return;
    // Move the span contents without reparsing or spreading large blocks as arguments.
    const range = document.createRange();
    for (const [index, code] of codes.entries()) {
      if (!current()) return;
      if (!root.contains(code)) continue;
      range.selectNodeContents(clean.childNodes[index]!);
      code.replaceChildren(range.extractContents());
      code.classList.add('hljs');
      highlighted.add(code);
    }
  }

  for (let i = 0; i < blocks.length; i += groupSize) {
    if (!current()) return;
    const group = blocks.slice(i, i + groupSize);
    const languages = await Promise.all(group.map((code) => highlighted.has(code) ? null : blockLanguage(code)));
    for (const [index, code] of group.entries()) {
      if (performance.now() - start >= 5) {
        flush();
        await yieldToInput();
        start = performance.now();
      }
      if (!current()) return;
      const language = languages[index];
      if (!language || !root.contains(code)) continue;
      batch.push(code);
      html += `<span>${hljs.highlight(code.textContent ?? '', { language }).value}</span>`;
      // Don't queue several large blocks for one sanitizer pass.
      if (html.length >= 16_384) flush();
    }
    flush();
  }
}
