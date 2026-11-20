import DOMPurify from 'dompurify';

/** Makes rendered HTML safe to put in the page. Scripts and event handlers go;
    so do the tags that could restyle the app or send data somewhere. */
export const sanitize = (html: string): string =>
  DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'] });
