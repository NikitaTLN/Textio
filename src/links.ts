import { baseName } from './files';
import { formats } from './formats/registry';

/** Where a link in the view goes. `here` scrolls to an id in the open
    document (none when `id` is empty), and `file` to one in another; `none` does nothing but show `why`. */
export type LinkTarget =
  | { to: 'here'; id: string }
  | { to: 'web'; url: string }
  | { to: 'file'; path: string; id: string }
  | { to: 'none'; why?: string };

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

const windowsAbsolute = (p: string) => /^(?:[a-z]:[\\/]|\\\\)/i.test(p);

/** Joins and normalizes a path, with `\` on Windows paths and `/` elsewhere. */
function resolve(dir: string, rel: string, windows: boolean): string {
  const parts: string[] = [];
  for (const part of `${dir}/${rel}`.split(windows ? /[\\/]/ : /\//)) {
    if (part === '..') {
      if (parts.length > 1) parts.pop();
    } else if (part !== '.' && (part !== '' || parts.length === 0)) {
      parts.push(part);
    }
  }
  if (windows && dir.startsWith('\\\\')) return `\\\\${parts.slice(1).join('\\')}`;
  // A POSIX path starts with an empty part, so it gets its leading `/` back.
  return parts.length === 1 && parts[0] === '' ? '/' : parts.join(windows ? '\\' : '/');
}

/** Whether a file is in a format Textio knows. */
export function known(path: string): boolean {
  const ext = /\.([^.\\/]+)$/.exec(path)?.[1]?.toLowerCase();
  return formats.some((f) => ext !== undefined && f.extensions.includes(ext));
}

/** What clicking `href` in the view of the document at `doc` (null while
    unsaved) does. Local paths resolve against the document's folder. */
export function linkTarget(href: string, doc: string | null): LinkTarget {
  href = href.trim();
  if (href.startsWith('#')) return { to: 'here', id: decode(href.slice(1)) };
  if (/^(?:https?|mailto):/i.test(href)) return { to: 'web', url: href };

  const hash = href.indexOf('#');
  const id = hash < 0 ? '' : decode(href.slice(hash + 1));
  let raw = (hash < 0 ? href : href.slice(0, hash)).replace(/\?.*$/, '');
  const file = /^file:(\/\/([^/]*))?/i.exec(raw);
  if (file) {
    if (file[2] && file[2].toLowerCase() !== 'localhost') return { to: 'none', why: `Can't open ${href}: it is on another computer.` };
    raw = raw.slice(file[0].length).replace(/^\/([a-z]:)/i, '$1');
  } else if (/^[a-z][a-z0-9+.-]+:|^\/\//i.test(raw)) {
    return { to: 'none' }; // any other scheme, or a protocol-relative link
  }
  const path = decode(raw);
  if (path === '') return { to: 'here', id };

  const windows = windowsAbsolute(path) || (!path.startsWith('/') && doc !== null && windowsAbsolute(doc));
  let full: string;
  if (path.startsWith('/') || windowsAbsolute(path)) {
    full = resolve(path, '', windows);
  } else if (doc === null) {
    return { to: 'none', why: `Save this document first to follow ${href}.` };
  } else {
    full = resolve(doc.replace(/[^\\/]*$/, ''), path, windows);
  }

  const self = doc !== null && resolve(doc, '', windowsAbsolute(doc));
  if (self === full || (windows && self && self.toLowerCase() === full.toLowerCase())) return { to: 'here', id };

  if (!known(full)) return { to: 'none', why: `Textio doesn't open ${baseName(full)}.` };
  return { to: 'file', path: full, id };
}
