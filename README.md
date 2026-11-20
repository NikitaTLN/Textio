# Textio

A very lightweight, fast, calm desktop editor for Markdown and other
Markdown-like formats (AsciiDoc, Org-mode, Djot, Textile, plain text).

Open it and you get a page of text, nothing else. Call up the preview, the
command palette, settings, themes, and fonts when you need them.

**Status:** in progress. The scaffold is in: the editor, open and save, themes
and settings applied at start, and start-time measurement. The preview, command
palette, settings panel, theme editor, and font picker come next.
[`PROMPT.md`](PROMPT.md) is the product brief. Agent instructions are in
[`AGENTS.md`](AGENTS.md).

## Goals

- Starts in under 300 ms. Small bundle and binary.
- No tabs, toolbars, or sidebars. Every action is in a command palette (`Ctrl+K`).
- Live preview: editor, split, or preview (`Ctrl+E`).
- Light, dark, sepia, and high-contrast themes, plus a theme editor for your own themes.
- A font picker for the editor, preview, and UI fonts.
- macOS, Linux, and Windows, built with Tauri 2.

## Working now

| Action | Shortcut (Cmd on macOS) |
|---|---|
| New | `Ctrl+N` |
| Open | `Ctrl+O`, or drop a file on the window |
| Save | `Ctrl+S` |
| Save As | `Ctrl+Shift+S` |

Textio reopens the last file at the same cursor position, and asks before
closing a window with unsaved changes.

## Develop

You need Node, pnpm, Rust, and the
[Tauri 2 system dependencies](https://tauri.app/start/prerequisites/).

| Task | Command |
|---|---|
| Install | `pnpm install` |
| Run in dev mode | `pnpm tauri dev` |
| Frontend tests | `pnpm test` |
| Rust tests | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Release build | `pnpm tauri build` |
| Start-up JS size | `pnpm build && pnpm size` |
| Start time | `pnpm tauri build --no-bundle && pnpm measure` |
