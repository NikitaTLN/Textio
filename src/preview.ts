import type { Text as DocumentText } from '@codemirror/state';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { Editor } from './editor';
import { currentPath } from './files';
import { escapeHtml, type Format, type RenderOptions } from './formats/registry';
import { highlightCode } from './highlight';
import { known, linkTarget } from './links';
import { notice } from './notice';
import { previewContent } from './preview-images';
import { findInVault } from './vault';
import './preview.css';

export interface Source {
  editor: Editor;
  format: () => Format;
  options: () => RenderOptions;
}

let source: Source;
/** The scrolling area. Its child contains the rendered document. */
let pane: HTMLElement | undefined;
let stopTracking: (() => void) | undefined;
let draws = 0;
let requested = false;
let rendered: { doc: DocumentText; format: Format; path: string | null; options: RenderOptions; highlighted: boolean } | undefined;

// A second toggle can cancel the first while its renderer is still loading.
export const viewing = () => requested;
const visible = () => document.body.classList.contains('viewing');

const position = (el: HTMLElement) => el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight);
// Switching modes lands at the same place at once, even with smooth scrolling on.
const scrollTo = (el: HTMLElement, at: number) => el.scrollTo({ top: at ? at * (el.scrollHeight - el.clientHeight) : 0, behavior: 'instant' });

// A shorter page can clamp scrollTop before its new size is reported.
const moved = (el: HTMLElement, from: number) => Math.abs(el.scrollTop - Math.min(from, el.scrollHeight - el.clientHeight)) >= 1;

function rangeAt(x: number, y: number) {
  const caret = document.caretPositionFromPoint?.(x, y);
  if (!caret) return document.caretRangeFromPoint?.(x, y); // Older webviews.
  const range = document.createRange();
  range.setStart(caret.offsetNode, caret.offset);
  return range;
}

// WebKit can split a large code block into adjacent text nodes. Save the
// offset within the whole block, without walking highlighted token siblings.
function codeOffset(range: Range) {
  const node = range.startContainer;
  let offset = range.startOffset;
  if (node instanceof Text && node.previousSibling instanceof Text &&
      node.parentElement?.matches('pre code:not(.hljs), pre.src:not(.hljs)')) {
    let prev: ChildNode | null = node.previousSibling;
    while (prev instanceof Text) {
      offset += prev.length;
      prev = prev.previousSibling;
    }
  }
  return offset;
}

// Highlighting replaces a code block's text and resets its live range to
// (block, 0). Find the same character once, on the next resize after replacement.
function anchorTop(range: Range, offset: number) {
  const block = range.startContainer;
  if (block instanceof Element && block.classList.contains('hljs') && !range.startOffset) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node && offset >= node.nodeValue!.length) {
      const next = walker.nextNode();
      if (!next) break;
      offset -= node.nodeValue!.length;
      node = next;
    }
    if (node) range.setStart(node, Math.min(offset, node.nodeValue!.length));
  }
  return range.getBoundingClientRect().top;
}

// Keep a character on the first visible line in place, even in a single long
// paragraph. Measuring a range doesn't move focus or change the selection.
function trackPosition(el: HTMLElement, page: Element) {
  if (typeof ResizeObserver === 'undefined') return;
  let anchor: { range: Range; offset: number; y: number } | 'end' | undefined;
  let lastTop = -1;

  function remember() {
    if (!moved(el, lastTop)) return;
    lastTop = el.scrollTop;
    anchor = undefined;
    if (lastTop <= 0) return;
    if (lastTop >= el.scrollHeight - el.clientHeight - 1) {
      anchor = 'end';
      return;
    }
    const range = rangeAt(page.getBoundingClientRect().left + 16, el.getBoundingClientRect().top + 8);
    if (range && page.contains(range.startContainer)) {
      anchor = { range, offset: codeOffset(range), y: range.getBoundingClientRect().top };
    }
  }

  const observer = new ResizeObserver(() => {
    remember();
    if (!anchor) return;
    const top = anchor === 'end'
      ? el.scrollHeight - el.clientHeight
      : el.scrollTop + anchorTop(anchor.range, anchor.offset) - anchor.y;
    if (Math.abs(top - el.scrollTop) >= 1) el.scrollTo({ top, behavior: 'instant' });
    lastTop = el.scrollTop;
  });
  observer.observe(el);
  observer.observe(page);
  el.addEventListener('scroll', remember);
  return () => {
    anchor = undefined;
    el.removeEventListener('scroll', remember);
    observer.disconnect();
  };
}

function focusPane(): void {
  // A dialog opened while the renderer loaded keeps the keyboard.
  const dialogOpen = Array.from(document.body.children).some((el) => el.getAttribute('role') === 'dialog');
  if (!dialogOpen) pane?.focus({ preventScroll: true });
}

async function draw(keep = false): Promise<void> {
  if (!pane) return;
  const turn = ++draws;
  const current = () => turn === draws;
  const { doc } = source.editor.view.state;
  const format = source.format();
  const options = source.options();
  const path = currentPath();
  const page = pane.firstElementChild!;
  if (
    rendered?.doc !== doc || rendered.format !== format || rendered.path !== path ||
    rendered.options.math !== options.math || rendered.options.frontMatter !== options.frontMatter
  ) {
    rendered = undefined;
    const replace = (html: string) => {
      const hadFocus = page.contains(document.activeElement);
      page.replaceChildren(previewContent(html, path));
      // Reload may have removed the focused link. Keep Escape in the preview.
      if (hadFocus && document.activeElement === document.body) focusPane();
    };
    try {
      const { render } = await format.renderer();
      if (!current()) return;
      const html = await render(doc.toString(), options);
      if (!current()) return;
      replace(html);
      rendered = { doc, format, path, options, highlighted: false };
    } catch (err) {
      if (!current()) return;
      replace(`<p class="render-error">Can't show this ${format.name} document: ${escapeHtml(String(err))}</p>`);
    }
  }
  if (!visible()) {
    const at = position(source.editor.view.scrollDOM);
    document.body.classList.add('viewing');
    focusPane();
    scrollTo(pane, at);
  } else if (!keep) {
    scrollTo(pane, 0);
  }
  stopTracking?.();
  stopTracking = trackPosition(pane, page);
  if (rendered && !rendered.highlighted) {
    void highlightCode(page, current).then(() => {
      if (current() && rendered) rendered.highlighted = true;
    });
  }
}

function cancelDraw(): void {
  requested = false;
  const turn = ++draws;
  // Keep the reusable page. Tear down stale content outside the editor update.
  if (!rendered) {
    setTimeout(() => {
      if (turn === draws) pane?.firstElementChild?.replaceChildren();
    }, 0);
  }
}

export function leaveView(keepPosition = true): void {
  if (!viewing()) return;
  stopTracking?.();
  stopTracking = undefined;
  cancelDraw();
  const { view } = source.editor;
  const fromPreview = visible();
  const at = keepPosition ? position(fromPreview ? pane! : view.scrollDOM) : 0;
  document.body.classList.remove('viewing');
  // WebKit can scroll to the caret on focus, even with preventScroll.
  view.focus();
  scrollTo(view.scrollDOM, at);
  // The hidden editor can still have its old line wraps. Correct the jump
  // once CodeMirror measures the target viewport, unless input took over.
  if (fromPreview && at > 0) {
    const turn = draws, { state, scrollDOM } = view;
    const initial = scrollDOM.scrollTop;
    view.requestMeasure({
      read: () => moved(scrollDOM, initial) ? null : at * (view.contentHeight - scrollDOM.clientHeight),
      write: (top) => {
        if (top !== null && turn === draws && view.state === state && view.hasFocus) scrollDOM.scrollTo({ top, behavior: 'instant' });
      },
    });
  }
}

/** Scrolls to an element by its id, or to a heading by its text. */
export function scrollToId(target: string, behavior: ScrollBehavior = 'auto'): void {
  if (!target) return;
  const id = CSS.escape(target);
  const heading = () => Array.from(pane?.querySelectorAll('h1, h2, h3, h4, h5, h6') ?? [])
    .find((el) => el.textContent.trim().toLowerCase() === target.trim().toLowerCase());
  (pane?.querySelector(`[id="${id}"], [name="${id}"]`) ?? heading())?.scrollIntoView({ behavior });
}

/** Links never open inside the window: links within the document scroll to
    their target, web links go to the system browser, and documents Textio
    knows open in a new Textio window. Nothing is handed to another program. */
async function follow(href: string, inVault?: string): Promise<void> {
  const link = linkTarget(href, currentPath());
  if (link.to === 'here') {
    scrollToId(link.id);
  } else if (link.to === 'web') {
    void openUrl(link.url);
  } else if (link.to === 'file') {
    // Checked first, because opening a path that isn't there starts a new file.
    const there = await invoke<boolean>('is_file', { path: link.path }).catch(() => false);
    const path = there ? link.path : inVault && await findInVault(inVault, currentPath());
    if (path && known(path)) {
      void invoke('new_window', { request: { path, view: true, id: link.id } satisfies OpenRequest });
    } else {
      notice(`Can't open ${href}: there is no such file.`);
    }
  } else if (link.why) {
    notice(link.why);
  }
}

/** A picture that isn't next to the document may be elsewhere in its vault.
    One that can't be found leaves its description. */
async function missing(image: HTMLImageElement): Promise<void> {
  const name = image.dataset.vault;
  if (name) {
    delete image.dataset.vault;
    const path = await findInVault(name, currentPath());
    if (path) {
      image.src = convertFileSrc(path);
      return;
    }
  }
  image.replaceWith(image.alt);
}

function create(): HTMLElement {
  const el = document.createElement('article');
  el.id = 'preview';
  el.tabIndex = -1;
  el.append(document.createElement('div'));
  source.editor.onUpdate((update) => {
    if (!update.docChanged || (!rendered && !requested)) return;
    // Drop the old document and cancel a pending switch if typing continued.
    rendered = undefined;
    if (visible()) void draw(true);
    else cancelDraw();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') leaveView();
  });
  el.addEventListener('error', (e) => {
    if (e.target instanceof HTMLImageElement) void missing(e.target);
  }, true);
  el.addEventListener('click', (e) => {
    const a = (e.target as Element).closest('a');
    const href = a?.getAttribute('href');
    if (!a || href == null) return;
    e.preventDefault();
    void follow(href, a.dataset.vault);
  });
  document.body.append(el);
  return el;
}

/** Switches between the editor and the rendered view of the same document. */
export async function toggleView(from: Source): Promise<void> {
  source = from;
  if (viewing()) return leaveView();
  requested = true;
  pane ??= create();
  await draw();
}

/** Redraws the view after another document was opened, or, with `keep`, after
    a setting changed how the same document is rendered. */
export async function refreshView(keep = false): Promise<void> {
  if (viewing()) await draw(keep);
  else if (rendered && rendered.doc !== source.editor.view.state.doc) {
    rendered = undefined;
    cancelDraw();
  }
}
