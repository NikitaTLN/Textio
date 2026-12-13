export const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

type KeyEvent = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'
>;

/** Names a key press like `Mod-s` or `Mod-Shift-s`, or returns null when the
    main modifier (Cmd on macOS, Ctrl elsewhere) isn't held. On a non-Latin
    keyboard layout the physical key is used, so Ctrl+S still saves. */
export function shortcut(e: KeyEvent, mac: boolean = isMac): string | null {
  if (!(mac ? e.metaKey && !e.ctrlKey : e.ctrlKey)) return null;
  // Ctrl+Alt is how AltGr arrives on Windows and Linux, so it types characters there.
  if (e.altKey && !mac) return null;
  const typed = /^[\x21-\x7e]$/.test(e.key) && !e.altKey;
  const key = typed ? e.key : e.code.replace(/^Key|^Digit/, '');
  return `Mod-${e.altKey ? 'Alt-' : ''}${e.shiftKey ? 'Shift-' : ''}${key.toLowerCase()}`;
}

const symbols: Record<string, string> = { Mod: '⌘', Shift: '⇧', Alt: '⌥' };

/** A shortcut as the user reads it: `⇧⌘S` on macOS, `Ctrl+Shift+S` elsewhere. */
export function keyLabel(keys: string, mac: boolean = isMac): string {
  const parts = keys.split(/-(?=.)/);
  const key = parts.pop()!.toUpperCase();
  if (!mac) return [...parts.map((p) => (p === 'Mod' ? 'Ctrl' : p)), key].join('+');
  return parts.reverse().map((p) => symbols[p]).join('') + key;
}
