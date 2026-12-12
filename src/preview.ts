import type { Text } from '@codemirror/state';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { Editor } from './editor';
import { escapeHtml, type Format, type RenderOptions } from './formats/registry';
import { highlightCode } from './highlight';
import './preview.css';
import { sanitize } from './sanitize';

export interface Source {
  editor: Editor;
  format: () => Format;
  options: () => RenderOptions;
}

let source: Source;
/** The scrolling area. Its child contains the rendered document. */
let pane: HTMLElement | undefined;
let draws = 0;
let requested = false;
let rendered: { doc: Text; format: Format; options: RenderOptions; highlighted: boolean } | undefined;

// A second toggle can cancel the first while its renderer is still loading.
export const viewing = () => requested;
const visible = () => document.body.classList.contains('viewing');

const position = (el: HTMLElement) => el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight);
// Switching modes lands at the same place at once, even with smooth scrolling on.
const scrollTo = (el: HTMLElement, at: number) => el.scrollTo({ top: at ? at * (el.scrollHeight - el.clientHeight) : 0, behavior: 'instant' });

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
  const page = pane.firstElementChild!;
  if (
    rendered?.doc !== doc || rendered.format !== format ||
    rendered.options.math !== options.math || rendered.options.frontMatter !== options.frontMatter
  ) {
    rendered = undefined;
    const replace = (html: string) => {
      const hadFocus = page.contains(document.activeElement);
      page.innerHTML = sanitize(html);
      // Reload may have removed the focused link. Keep Escape in the preview.
      if (hadFocus && document.activeElement === document.body) focusPane();
    };
    try {
      const { render } = await format.renderer();
      if (!current()) return;
      const html = await render(doc.toString(), options);
      if (!current()) return;
      replace(html);
      rendered = { doc, format, options, highlighted: false };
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

function leave(): void {
  cancelDraw();
  const { view } = source.editor;
  const at = position(visible() ? pane! : view.scrollDOM);
  document.body.classList.remove('viewing');
  // WebKit can scroll to the caret on focus, even with preventScroll.
  view.focus();
  scrollTo(view.scrollDOM, at);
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
    if (e.key === 'Escape') leave();
  });
  // Links never open inside the app: web links go to the system browser, and
  // links within the document scroll to their target.
  el.addEventListener('click', (e) => {
    const href = (e.target as Element).closest('a')?.getAttribute('href');
    if (href == null) return;
    e.preventDefault();
    if (href.startsWith('#')) {
      let id = href.slice(1);
      if (!id) return;
      try {
        id = decodeURIComponent(id);
      } catch {
        // A malformed escape can still be part of a literal anchor name.
      }
      const escaped = CSS.escape(id);
      el.querySelector(`[id="${escaped}"], [name="${escaped}"]`)?.scrollIntoView();
    } else if (/^(?:https?|mailto):/i.test(href)) {
      void openUrl(href);
    }
  });
  document.body.append(el);
  return el;
}

/** Switches between the editor and the rendered view of the same document. */
export async function toggleView(from: Source): Promise<void> {
  source = from;
  if (viewing()) return leave();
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
