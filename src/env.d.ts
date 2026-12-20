/// <reference types="vite/client" />

import type { Theme } from './theme';

declare global {
  type OpenRequest =
    | { path: string; folder: true }
    | { path: string; view: boolean; id?: string };

  interface Window {
    /** Set by the Rust side in an initialization script, before any page script runs. */
    __TEXTIO__: {
      settings: unknown;
      themes: { light: Theme; dark: Theme };
      session: unknown;
      /** False in a window opened with New Window: it starts empty. */
      restore: boolean;
      /** A file or folder requested by the command line or another window. */
      open: OpenRequest | null;
      /** Things that went wrong while starting, for a quiet notice. */
      notices: string[];
      measure: boolean;
    };
  }
}
