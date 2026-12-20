# AGENTS.md

Instructions for coding agents working on Textio. This file wins over any
global or personal agent instructions where they differ.

## What Textio is

A very lightweight, fast, calm ("zen") desktop editor for Markdown and other
Markdown-like formats. It opens to a page of text under one thin toolbar, so a
beginner can find everything. Zen mode takes the toolbar away and leaves the
text and nothing else. The preview, settings, themes, font pickers, and file
explorer appear only when called up.

The goals, in order. When a feature conflicts with one, the goal wins:

1. **Fast:** starts almost at once and stays fast while typing.
2. **Light:** small download, small bundle, few dependencies.
3. **Calm:** no tabs, no second toolbar, no sidebars nobody opened, and one
   switch (Zen mode) that clears the screen down to the text.

## Status

The first build is complete. [`PROMPT.md`](PROMPT.md) is the product brief it
was built from; read it before any work. When the code and the brief disagree,
ask before changing either.

The brief was built in seven phases, one branch and PR each:

| Phase | What | State |
|---|---|---|
| 1 | Scaffold: Tauri, CodeMirror, open and save, settings and theme injected at start, start-time measurement | done |
| 2 | Edit and view modes, formats, syntax highlighting, status line | done |
| 3 | Command palette, recent files, all shortcuts, saved settings, Vim keys | done |
| 4 | Settings migrations and the settings panel (`Ctrl+,`) | done |
| 5 | Theme system, built-in themes, theme editor | done |
| 6 | Font listing, font picker, font settings | done |
| 7 | HTML export, autosave, the changed-on-disk notice, focus mode, typewriter scrolling | done |

Where the build differs from the brief, on the owner's instruction:

- **Two modes, not three.** `Ctrl+E` switches between the editor (raw text with
  syntax highlighting, nothing rendered) and the view (the rendered document).
  There is no split view, so no divider and no scroll sync.
- **macOS is supported** next to Linux and Windows.
- **A macOS system menu bar** offers every command palette action, recent
  files, and checkmarks for settings that can be toggled from the menu.
- **A command line:** `textio [--view] [file-or-folder]` (`src-tauri/src/cli.rs`).
  Existing folders open in the file explorer. `textio .` opens the current folder.
  On macOS a run from a terminal hands the path to the running app with `open`
  and a `textio://` link, and exits; the app receives it as an "opened" event.
- **Theme edits save themselves.** The theme editor has no Save button, like
  the rest of the app: a change shows at once and is written to the theme's
  file after a short pause. Revert goes back to the theme as it was when it
  was selected.
- **No file watcher.** A change on disk is noticed by asking for the file's
  modification time when the window comes to the front and every two seconds
  while it is in front. That needs no watcher threads, no `notify` crate, and
  no fs plugin, and it survives editors that save by replacing the file.
- **A toolbar, and Zen mode without it.** At the owner's request, a toolbar with
  files, formatting, and settings buttons is on by default, for beginners. Zen
  mode (`Ctrl+.`, the `zen` setting) removes it: the app must then look exactly
  as it did before there was a toolbar, pixel for pixel. The buttons are listed
  in `src/buttons.ts`; `hiddenButtons` leaves some out, and **Settings →
  Interface** is where the user picks them. The toolbar loads a frame after the
  editor, into space that is reserved from the first paint (`body.tools`).
  Formatting buttons only write plain text in the syntax of the open format
  (`src/formatting.ts`), and a button the format can't express isn't shown.
- **The edit and view button.** It stands at the end of the toolbar, and in the
  top right corner in Zen mode: an eye in the editor, code brackets in the
  view. It is the only control in Zen mode. The `modeButton` setting hides it.
  Don't add others there without an explicit ask.
- **Obsidian's Markdown.** Markdown also knows `==highlight==`,
  `%%hidden comment%%`, callouts (`> [!note] Title`, with `-` or `+` to fold),
  `[[Note#Heading|text]]`, `![[picture.png|300]]`, and `^block-id`
  (`src/formats/obsidian.ts`). A note or picture that isn't at the written path
  is looked up by name in the vault, which is the nearest folder above the
  document with an `.obsidian/app.json` in it (`src/vault.ts`). `![[Note]]` is a
  link; notes are not embedded.
- **Sixteen built-in themes**, not four: Paper, Ink, Sepia, and Contrast; Mist,
  Meadow, Blossom, Night, Forest, and Dusk; and, in light and dark, Claude,
  Codex, and VS Code, which follow the look of those apps at the owner's
  request.
- **Default fonts are named system fonts**, still not bundled: Menlo in the
  editor and Charter in the view on macOS, with equivalents for Windows and
  Linux after them (`systemFonts` in `src/settings.ts`).
- **Fluid width by default.** The editor and view use the available width
  independently. A width of `0` means full width in `settings.json`. The
  migration converts legacy 72-character editor and 68-character view defaults
  to `0` and preserves saved insets, including 80 px and 0 px. Fresh settings
  start with 24 px side padding and 32 px top padding.
- **Vim keys** are a setting (`vimKeys`, off by default), toggled from the
  command palette. `:w`, `:q`, and `:wq` work.
- **Local links open in Textio.** In the view, a link to a file in a format
  Textio knows (relative to the document, absolute, or `file://`) opens it in a
  new window, in the view. Other local files show a notice and stay closed; a
  link to the open document scrolls to its fragment (`src/links.ts`).
- **Math is Typst, and on by default.** In Markdown, `$x$` is a formula in the
  line and `$ x $` (or `$$ x $$`) a block, as in Typst. The `math` setting
  picks `typst`, `latex` (KaTeX), or `off`. `src/math/typst.ts` is our own
  renderer from Typst's math to MathML: the Typst compiler would make the
  release binary about 20 MB. It knows math, not Typst's scripting
  (`#let`, `#text(…)`). Dollars in prose stay prose, and a formula with a
  mistake shows its source, with the reason as a tooltip.
- **File explorer.** At the owner's request, `Ctrl+Shift+E` opens and closes a
  folder tree for browsing, filtering, creating, and renaming files and
  folders. It stays hidden until called up and loads on first use. It has no
  watcher or delete action. The `explorerFilter` setting hides its filter
  field.

## Hard rules

- **Performance budgets** (release build, warm start):
  - Launch to typing: under 300 ms on Linux and Windows, under 500 ms on macOS.
    On macOS the system webview alone needs about 390 ms before even a blank
    page responds, so 300 ms is out of reach there.
  - JavaScript loaded at start: under 150 KB gzipped.
  - Release binary: under 10 MB.
  - No white flash or theme flash.

  A change that breaks a budget doesn't merge.
- **Lazy by default.** Only the editor and the current theme load at start.
  Renderers, highlighting, math, settings, the theme editor, the font list,
  the command palette, and the file explorer load on first use. The toolbar
  loads after the first frame, and not at all in Zen mode.
- **No UI framework, no CSS framework, no bundled fonts.** Plain TypeScript, DOM,
  and CSS custom properties.
- **Sanitize** all rendered output with DOMPurify before it reaches the DOM.
  Links never open inside the window: web and mail links go to the system
  browser, and links to documents Textio knows open in a new Textio window.
  Never hand a local file to another program, so a click can't start one.
  The view resolves local images after sanitizing and uses Tauri's asset
  protocol with an image extension allowlist. HTML export keeps sanitized
  image references as written.
- **Dependencies:** check the size and that the project is maintained before you
  add one. Prefer the smaller option, or none. Say in the PR why it's needed.
- **Out of scope:** tabs, additional sidebars, a second toolbar, an in-window menu
  bar (including on Windows and Linux),
  WYSIWYG, plugins, cloud sync, collaboration, diagrams, git integration, an
  update checker, telemetry, and AI features. Don't add them without an
  explicit ask.

## Stack

Tauri 2 (Rust) running a TypeScript (strict) and Vite frontend, built with pnpm.
The editor is CodeMirror 6, using only the packages the app needs. It must run
on macOS, Linux (Arch, Wayland and X11), and Windows. For now it is built and
measured on macOS only, so keep the code portable: no macOS-only APIs without a
fallback.

Layout:

| Path | Holds |
|---|---|
| `src/` | Frontend. Roughly one file per feature |
| `src/formats/` | One renderer per format for the view, plus `registry.ts` |
| `src/math/` | Math for Markdown: the Typst renderer, its symbols, and the rules for what counts as math |
| `src/modes/` | The editor's syntax highlighting, one file per format |
| `src/themes/` | The built-in themes as JSON files |
| `src-tauri/` | Rust: start-up, settings and theme loading, the font list, the command line, and the file explorer (`explorer.rs`) |
| `scripts/` | The bundle-size and start-time checks |
| `samples/` | One sample document per format |
| `dev.html` | The frontend in a plain browser with a fake Rust side |
| `docs/screenshots/` | The pictures in the README, taken from the real app |

Checking the UI: use `dev.html` for anything you click or type. The real app
can only be photographed, and a Textio window that is not in front skips
layout and animation, so line numbers look bunched and focus mode looks off
there. That is the hidden window, not a bug.

How start-up works: Rust reads `settings.json`, both active themes, and
`session.json` from the app config folder, and hands them to the page as
`window.__TEXTIO__` in an initialization script. The window gets the active
theme's background color and is shown as soon as it exists, so the page paints
into a window that already has the right color. Keeping the window hidden until
the page is ready makes the start tens of milliseconds slower on macOS; don't
bring that back. Set `TEXTIO_CONFIG_DIR` to run against another config folder.

## Commands

| Task | Command |
|---|---|
| Install | `pnpm install` |
| Dev | `pnpm tauri dev` |
| Frontend tests | `pnpm test` |
| Rust tests | `cargo test --manifest-path src-tauri/Cargo.toml` |
| Type check and frontend build | `pnpm build` |
| Start-up JS size | `pnpm build && pnpm size` (fails over 150 KB gzipped) |
| Release binary only | `pnpm tauri build --no-bundle` |
| Release build with installers | `pnpm tauri build` |
| Look at the UI in a browser | `pnpm dev`, then open `http://localhost:1420/dev.html?file=/samples/sample.md` |
| Install on this Mac | `pnpm tauri build --bundles app`, copy `src-tauri/target/release/bundle/macos/Textio.app` to `/Applications`, then delete the copy in `target/` so macOS finds only one |
| Start time | `pnpm measure` (runs the release binary with `--measure-startup` 10 times; reports the median, fails over the budget) |

Keep this table up to date when commands change.

## Extending

- **New format:** one file in `src/formats/` behind the shared `render()`
  interface, one line in the registry, and a sample in `samples/`. The snapshot
  test and the sanitizer test (`<script>` and `onerror=` are stripped) run for
  every format in the registry; add an attack string for the new one. Editor
  highlighting is one more file in `src/modes/`, most easily with `markup()`
  from `src/modes/stream.ts`. Add the display name to `FORMATS` in
  `src-tauri/src/menu.rs` for the macOS Format menu.
- **New math symbol or function:** symbols are lines in `src/math/symbols.txt`,
  from Typst's own list; functions are in `functions` in `src/math/typst.ts`.
  `src/math/reference.tsv` holds formulas with the MathML that Typst itself
  makes of them, and a test compares the two. Add a line for new syntax.
- **New built-in theme:** a JSON file in `src/themes/`, its id in
  `builtinThemes` in `src/theme.ts`, and a line in `BUILTIN` in
  `src-tauri/src/config.rs`. Tests fail if the three disagree, if the theme
  breaks the schema, or if its text is below 4.5:1 on its background.
- **New theme token:** add it to `tokens` in `src/theme.ts` (and to
  `nonTextTokens` if it doesn't color text), to every theme in
  `src/themes/`, and to the theme editor in `src/theme-editor.ts`: a label in
  `groups` and a place in `sample()`. Tests fail for a theme without it, a
  sample that doesn't show it, or text below 4.5:1 on the background.
- **More Obsidian syntax:** the view is `src/formats/obsidian.ts`, the editor's
  colors are `src/modes/markdown.ts`. Change both.
- **New setting:** in `src/settings.ts`, a field, a default, and a validator;
  in `src/settings-panel.ts`, a row in a section (a test fails without one).
  If a key is renamed or changes meaning, bump `VERSION` and add a step to
  `migrations`, with a fixture test. Change settings with `setSetting()`, which
  applies and saves them and tells the other windows. React to a change in the
  `onSettingChange` handler in `src/main.ts`. If it is an action, add it to the
  command palette too. For a toggle in the macOS menu, use `toggle` in
  `src-tauri/src/menu.rs` with its setting key and default.
- **New action:** add it to the `fixed` list in `src/main.ts`. That puts it in
  the command palette. Add it to the macOS menu in `src-tauri/src/menu.rs`
  using the same action title as its ID. If it has a shortcut, add the Cmd
  equivalent to the menu item.
- **New toolbar button:** one entry in `groups` in `src/buttons.ts`, with the
  title of the action it runs. It shows up in **Settings → Interface** by itself.
  For a formatting button, add the command to `src/formatting.ts` for each
  format that can write it. Put it in the `hiddenButtons` default unless most
  beginners need it: the bar should fit a window 880 pixels wide.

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
