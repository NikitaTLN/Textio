const mac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

type KeyEvent = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'
>;

/** Names a key press like `Mod-s` or `Mod-Shift-s`, or returns null when the
    main modifier (Cmd on macOS, Ctrl elsewhere) isn't held. On a non-Latin
    keyboard layout the physical key is used, so Ctrl+S still saves. */
export function shortcut(e: KeyEvent, isMac: boolean = mac): string | null {
  if (!(isMac ? e.metaKey : e.ctrlKey) || e.altKey) return null;
  const key = /^[\x20-\x7e]$/.test(e.key) ? e.key : e.code.replace(/^Key|^Digit/, '');
  return `Mod-${e.shiftKey ? 'Shift-' : ''}${key.toLowerCase()}`;
}
