import DOMPurify from 'dompurify';

// DOMPurify drops links written as file:// URLs or Windows paths (C:\…). Keep
// them on links only: a click opens them in Textio, never in another program.
DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
  if (node.nodeName === 'A' && data.attrName === 'href' && /^(?:file:|[a-z]:(?:[\\/]|%5c))/i.test(data.attrValue)) {
    data.forceKeepAttr = true;
  }
});

const options = {
  FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
  // The LaTeX source KaTeX keeps in a formula. Without its tag it would show up as text.
  ADD_FORBID_CONTENTS: ['annotation'],
};

/** Makes rendered HTML safe to put in the page. Scripts and event handlers go;
    so do the tags that could restyle the app or send data somewhere. */
export const sanitize = (html: string): string =>
  DOMPurify.sanitize(html, options);

/** The view observes file URLs before DOMPurify strips their src attributes. */
export function sanitizeFragment(html: string, observe: (element: Element) => void): DocumentFragment {
  DOMPurify.addHook('beforeSanitizeAttributes', observe);
  try {
    return DOMPurify.sanitize(html, { ...options, RETURN_DOM_FRAGMENT: true })
      ?? document.createDocumentFragment();
  } finally {
    DOMPurify.removeHook('beforeSanitizeAttributes', observe);
  }
}
