// Packages that ship no types.
declare module 'markdown-it-footnote' {
  const plugin: (md: import('markdown-it').MarkdownIt) => void;
  export default plugin;
}

declare module 'textile-js' {
  const textile: (source: string) => string;
  export default textile;
}
