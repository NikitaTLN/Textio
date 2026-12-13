import { convertFileSrc } from '@tauri-apps/api/core';
import { sanitizeFragment } from './sanitize';

const drivePath = /^[a-z]:[\\/]/i;
const uncRoot = /^\/\/[^/]+\/[^/]+\//;
const fileScheme = /^file:/i;

/** Resolves the file part of a local image URL against the document on disk. */
export function localImagePath(src: string, documentPath: string | null): string | null {
  let path = src.trim().split(/[?#]/, 1)[0]!;
  if (fileScheme.test(path)) {
    path = path.slice('file:'.length);
    if (path.startsWith('//')) {
      try {
        const url = new URL(`file:${path}`);
        if (url.hostname) return null;
        path = url.pathname.replace(/^\/(?=[a-z]:\/)/i, '');
      } catch {
        return null;
      }
    }
  }
  if (/^[\\/]{2}/.test(path) || (!drivePath.test(path) && /^[a-z][a-z\d+.-]*:/i.test(path))) return null;

  try {
    path = decodeURIComponent(path);
  } catch {
    // A renderer may leave a literal percent sign in a filename.
  }
  if (!path || path.includes('\0') || /^[\\/]{2}/.test(path)) return null;

  const windowsDocument = documentPath && /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(documentPath);
  const base = windowsDocument ? documentPath.replaceAll('\\', '/') : documentPath;
  if (drivePath.test(path) || (windowsDocument && !path.startsWith('/'))) {
    path = path.replaceAll('\\', '/');
    if (path.startsWith('/') && base) {
      const root = uncRoot.exec(base)?.[0].slice(0, -1) ?? base.slice(0, 2);
      path = root + path;
    }
  }
  if (!path.startsWith('/') && !drivePath.test(path)) {
    if (!base) return null;
    path = base.slice(0, base.lastIndexOf('/') + 1) + path;
  }

  const root = uncRoot.exec(path)?.[0] ?? /^(?:[a-z]:\/|\/)/i.exec(path)?.[0];
  if (!root) return null;
  const parts: string[] = [];
  for (const part of path.slice(root.length).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return root + parts.join('/');
}

export function previewContent(html: string, documentPath: string | null): DocumentFragment {
  const filePaths = new WeakMap<Element, string>();
  const page = sanitizeFragment(html, (element) => {
    if (element.tagName !== 'IMG') return;
    const src = element.getAttribute('src')?.trim();
    if (!src || !fileScheme.test(src)) return;
    const path = localImagePath(src, documentPath);
    if (path) filePaths.set(element, path);
  });
  for (const image of page.querySelectorAll('img')) {
    const path = filePaths.get(image) ?? localImagePath(image.getAttribute('src') ?? '', documentPath);
    if (path) image.setAttribute('src', convertFileSrc(path));
  }
  return page;
}
