/// <reference types="vite/client" />

import type { Theme } from './theme';

declare global {
  interface Window {
    /** Set by the Rust side in an initialization script, before any page script runs. */
    __TEXTIO__: {
      settings: unknown;
      themes: { light: Theme; dark: Theme };
      session: unknown;
      /** False in a window opened with New Window: it starts empty. */
      restore: boolean;
      measure: boolean;
    };
  }
}
