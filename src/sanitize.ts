import DOMPurify from 'dompurify';

// DOMPurify drops links written as file:// URLs or Windows paths (C:\…). Keep
// them on links only: a click opens them in Textio, never in another program.
DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
  if (node.nodeName === 'A' && data.attrName === 'href' && /^(?:file:|[a-z]:(?:[\\/]|%5c))/i.test(data.attrValue)) {
    data.forceKeepAttr = true;
  }
});

/** Makes rendered HTML safe to put in the page. Scripts and event handlers go;
    so do the tags that could restyle the app or send data somewhere. */
export const sanitize = (html: string): string =>
  DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'] });
