# AGENTS.md

Instructions for coding agents working on Textio. This file wins over any
global or personal agent instructions where they differ.

## What Textio is

A very lightweight, fast, calm ("zen") desktop editor for Markdown and other
Markdown-like formats. It opens to a page of text and nothing else. The preview,
settings, themes, and font pickers appear only when called up.

The goals, in order. When a feature conflicts with one, the goal wins:

1. **Fast:** starts almost at once and stays fast while typing.
2. **Light:** small download, small bundle, few dependencies.
3. **Calm:** no tabs, toolbars, sidebars, or anything on screen the user didn't ask for.

## Status

Not started. [`PROMPT.md`](PROMPT.md) is the full product brief and the spec for
the first build. Read it before any work. When the code and the brief disagree,
ask before changing either.

## Hard rules

- **Performance budgets** (release build, warm start):
  - Launch to typing: under 300 ms.
  - JavaScript loaded at start: under 150 KB gzipped.
  - Release binary: under 10 MB.
  - No white flash or theme flash.

  A change that breaks a budget doesn't merge.
- **Lazy by default.** Only the editor and the current theme load at start.
  Renderers, highlighting, KaTeX, settings, the theme editor, the font list, and
  the command palette load on first use.
- **No UI framework, no CSS framework, no bundled fonts.** Plain TypeScript, DOM,
  and CSS custom properties.
- **Sanitize** all rendered output with DOMPurify before it reaches the DOM.
  Links open in the system browser, never inside the app.
- **Dependencies:** check the size and that the project is maintained before you
  add one. Prefer the smaller option, or none. Say in the PR why it's needed.
- **Out of scope:** tabs, a file tree or sidebar, a toolbar, a menu bar,
  WYSIWYG, plugins, cloud sync, collaboration, diagrams, git integration, an
  update checker, telemetry, and AI features. Don't add them without an
  explicit ask.

## Stack

Tauri 2 (Rust) running a TypeScript (strict) and Vite frontend, built with pnpm.
The editor is CodeMirror 6, using only the packages the app needs. It must run
on Linux (Arch, Wayland and X11) and Windows.

Planned layout:

| Path | Holds |
|---|---|
| `src/` | Frontend. Roughly one file per feature |
| `src/formats/` | One renderer per format, plus `registry.ts` |
| `src/themes/` | The built-in themes as JSON files |
| `src-tauri/` | Rust: start-up, settings and theme loading, the font list, file watching |
| `samples/` | One sample document per format |

## Commands

These work once the app is scaffolded:

| Task | Command |
|---|---|
| Install | `pnpm install` |
| Dev | `pnpm tauri dev` |
| Frontend tests | `pnpm test` |
| Rust tests | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Release build | `pnpm tauri build` |
| Start time | run the release binary with `--measure-startup`, 10 times; report the median |

Keep this table up to date when commands change.

## Extending

- **New format:** one file in `src/formats/` behind the shared `render()`
  interface, one line in the registry, a sample in `samples/`, a snapshot test,
  and a sanitizer test (`<script>` and `onerror=` are stripped).
- **New theme token:** add it to the schema, every built-in theme, the theme
  editor's sample document, and the contrast test if it is a text color.
- **New setting:** a default, a migration if the shape changes (bump
  `version`), a fallback for bad values, and a row in the settings panel. If it
  is an action, add it to the command palette too.
- **New action:** it must be in the command palette. A shortcut is optional.

## Code style

- Small and direct. No extra layers of abstraction.
- Comment only when the code doesn't explain itself.
- TypeScript strict mode. No `any` without a reason in a comment.

## Git

- Never commit to `main`. Use one branch per task: `feat/<name>`, `fix/<name>`,
  `perf/<name>`, `docs/<name>`, `chore/<name>`, `ci/<name>`.
- Conventional Commits: `type(scope): summary`, where the summary says what the
  user gets. Example: `feat(themes): add sepia theme`.
- Stage named paths only. Never `git add -A` or `git add .`.
- Open real PRs (not drafts) into `main`. Merge with a merge commit and keep the
  branch.
- Before a PR: tests pass, the build works, and the bundle-size and start-time
  budgets are checked if the change could affect them. Put the numbers in the PR
  body.
