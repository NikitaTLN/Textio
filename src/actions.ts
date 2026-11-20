/** Something the user can do. Every action is listed in the command palette;
    a shortcut is optional. */
export interface Action {
  title: string;
  /** Shortcuts in the form `shortcut()` returns, such as `Mod-Shift-s`. */
  keys?: string[];
  run: () => unknown;
}
