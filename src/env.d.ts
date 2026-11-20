/// <reference types="vite/client" />

import type { Theme } from './theme';

declare global {
  /** A file to open, and whether to show it rendered. */
  interface OpenRequest {
    path: string;
    view: boolean;
  }

  interface Window {
    /** Set by the Rust side in an initialization script, before any page script runs. */
    __TEXTIO__: {
      settings: unknown;
      themes: { light: Theme; dark: Theme };
      session: unknown;
      /** False in a window opened with New Window: it starts empty. */
      restore: boolean;
      /** A file this window was asked to open, from the command line or another window. */
      open: OpenRequest | null;
      /** Things that went wrong while starting, for a quiet notice. */
      notices: string[];
      measure: boolean;
    };
  }
}
