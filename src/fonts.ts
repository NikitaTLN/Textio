let canvas: HTMLCanvasElement | undefined;

/** True when the system can draw text in this font. The same text is measured
    with and without the font in front of two different fallbacks; a font that
    isn't installed changes neither width. No font list is needed for this. */
export function isInstalled(name: string): boolean {
  const context = (canvas ??= document.createElement('canvas')).getContext('2d');
  if (!context) return true;
  const width = (font: string) => {
    context.font = `72px ${font}`;
    return context.measureText('mmmmmmmmmlli10OQ@#').width;
  };
  const quoted = `"${name.replace(/["\\]/g, '')}"`;
  return ['monospace', 'serif'].some((fallback) => width(`${quoted}, ${fallback}`) !== width(fallback));
}
