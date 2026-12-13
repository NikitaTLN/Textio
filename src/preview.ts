import { openUrl } from '@tauri-apps/plugin-opener';
import type { Editor } from './editor';
import { currentPath } from './files';
import { escapeHtml, type Format, type RenderOptions } from './formats/registry';
import { highlightCode } from './highlight';
import { previewContent } from './preview-images';
import './preview.css';

export interface Source {
  editor: Editor;
  format: () => Format;
  options: () => RenderOptions;
}

let source: Source;
/** The scrolling area. Its one child, the page, is the centered column of text. */
let pane: HTMLElement | undefined;
let draws = 0;

export const viewing = () => document.body.classList.contains('viewing');

const position = (el: HTMLElement) => el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight);
// Switching modes lands at the same place at once, even with smooth scrolling on.
const scrollTo = (el: HTMLElement, at: number) => el.scrollTo({ top: at * (el.scrollHeight - el.clientHeight), behavior: 'instant' });

async function draw(): Promise<void> {
  const turn = ++draws;
  const format = source.format();
  const path = currentPath();
  let html: string;
  try {
    const { render } = await format.renderer();
    html = await render(source.editor.view.state.doc.toString(), source.options());
  } catch (err) {
    html = `<p class="render-error">Can't show this ${format.name} document: ${escapeHtml(String(err))}</p>`;
  }
  if (turn !== draws || !pane) return; // a newer draw has started
  const page = pane.firstElementChild!;
  page.replaceChildren(previewContent(html, path));
  void highlightCode(page);
}

function leave(): void {
  const at = position(pane!);
  document.body.classList.remove('viewing');
  scrollTo(source.editor.view.scrollDOM, at);
  source.editor.view.focus();
}

function create(): HTMLElement {
  const el = document.createElement('article');
  el.id = 'preview';
  el.tabIndex = -1;
  el.append(document.createElement('div'));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') leave();
  });
  el.addEventListener('error', (e) => {
    if (e.target instanceof HTMLImageElement) e.target.replaceWith(e.target.alt);
  }, true);
  // Links never open inside the app: web links go to the system browser, and
  // links within the document scroll to their target.
  el.addEventListener('click', (e) => {
    const href = (e.target as Element).closest('a')?.getAttribute('href');
    if (href == null) return;
    e.preventDefault();
    if (href.startsWith('#')) {
      const id = CSS.escape(decodeURIComponent(href.slice(1)));
      el.querySelector(`#${id}, [name="${id}"]`)?.scrollIntoView();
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
  const el = (pane ??= create());
  const at = position(source.editor.view.scrollDOM);
  await draw();
  document.body.classList.add('viewing');
  scrollTo(el, at);
  el.focus();

  if (!at) return;
  const images = Array.from(el.querySelectorAll('img')).filter((image) => !image.complete && image.loading !== 'lazy');
  if (!images.length) return;
  const turn = draws;
  const top = el.scrollTop;
  void Promise.allSettled(images.map((image) => image.decode())).then(() => {
    if (turn === draws && viewing() && el.scrollTop === top) scrollTo(el, at);
  });
}

/** Redraws the view after another document was opened, or, with `keep`, after
    a setting changed how the same document is rendered. */
export async function refreshView(keep = false): Promise<void> {
  if (!viewing()) return;
  await draw();
  if (!keep) pane!.scrollTo({ top: 0, behavior: 'instant' });
}
