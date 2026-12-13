import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { Editor } from './editor';
import { currentPath } from './files';
import { escapeHtml, type Format, type RenderOptions } from './formats/registry';
import { highlightCode } from './highlight';
import { linkTarget } from './links';
import { notice } from './notice';
import './preview.css';
import { sanitize } from './sanitize';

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
  let html: string;
  try {
    const { render } = await format.renderer();
    html = await render(source.editor.view.state.doc.toString(), source.options());
  } catch (err) {
    html = `<p class="render-error">Can't show this ${format.name} document: ${escapeHtml(String(err))}</p>`;
  }
  if (turn !== draws || !pane) return; // a newer draw has started
  const page = pane.firstElementChild!;
  page.innerHTML = sanitize(html);
  void highlightCode(page);
}

export function leaveView(keepPosition = true): void {
  if (!viewing()) return;
  const at = keepPosition ? position(pane!) : 0;
  document.body.classList.remove('viewing');
  scrollTo(source.editor.view.scrollDOM, at);
  source.editor.view.focus();
}

/** Links never open inside the window: links within the document scroll to
    their target, web links go to the system browser, and documents Textio
    knows open in a new Textio window. Nothing is handed to another program. */
async function follow(href: string): Promise<void> {
  const link = linkTarget(href, currentPath());
  if (link.to === 'here') {
    if (!link.id) return;
    const id = CSS.escape(link.id);
    pane?.querySelector(`#${id}, [name="${id}"]`)?.scrollIntoView();
  } else if (link.to === 'web') {
    void openUrl(link.url);
  } else if (link.to === 'file') {
    // Checked first, because opening a path that isn't there starts a new file.
    if (await invoke<boolean>('is_file', { path: link.path }).catch(() => false)) {
      void invoke('new_window', { request: { path: link.path, view: true } satisfies OpenRequest });
    } else {
      notice(`Can't open ${href}: there is no such file.`);
    }
  } else if (link.why) {
    notice(link.why);
  }
}

function create(): HTMLElement {
  const el = document.createElement('article');
  el.id = 'preview';
  el.tabIndex = -1;
  el.append(document.createElement('div'));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') leaveView();
  });
  el.addEventListener('click', (e) => {
    const href = (e.target as Element).closest('a')?.getAttribute('href');
    if (href == null) return;
    e.preventDefault();
    void follow(href);
  });
  document.body.append(el);
  return el;
}

/** Switches between the editor and the rendered view of the same document. */
export async function toggleView(from: Source): Promise<void> {
  source = from;
  if (viewing()) return leaveView();
  pane ??= create();
  const at = position(source.editor.view.scrollDOM);
  await draw();
  document.body.classList.add('viewing');
  scrollTo(pane, at);
  pane.focus();
}

/** Redraws the view after another document was opened, or, with `keep`, after
    a setting changed how the same document is rendered. */
export async function refreshView(keep = false): Promise<void> {
  if (!viewing()) return;
  await draw();
  if (!keep) pane!.scrollTo({ top: 0, behavior: 'instant' });
}
