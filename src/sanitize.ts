import DOMPurify from 'dompurify';

const forbiddenTags = ['style', 'form', 'button', 'textarea', 'select'];

/** Makes rendered HTML safe to put in the page. Scripts and event handlers go;
    so do the tags that could restyle the app or send data somewhere. */
export const sanitize = (html: string): string =>
  DOMPurify.sanitize(html, { FORBID_TAGS: forbiddenTags });

/** The view observes file URLs before DOMPurify strips their src attributes. */
export function sanitizeFragment(html: string, observe: (element: Element) => void): DocumentFragment {
  DOMPurify.addHook('beforeSanitizeAttributes', observe);
  try {
    return DOMPurify.sanitize(html, { FORBID_TAGS: forbiddenTags, RETURN_DOM_FRAGMENT: true })
      ?? document.createDocumentFragment();
  } finally {
    DOMPurify.removeHook('beforeSanitizeAttributes', observe);
  }
}
