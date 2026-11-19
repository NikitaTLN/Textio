# Kick-off prompt: Textio

Build **Textio**, a very lightweight, fast, calm ("zen") desktop app for writing in Markdown and other Markdown-like formats. When it opens, you see a page of text and nothing else. A rendered preview, themes, a theme editor, and a font picker are there when you call them up. Otherwise they stay out of the way.

The three goals, in order:
1. **Fast:** it starts almost at once and stays fast while you type.
2. **Light:** small download, small bundle, few dependencies.
3. **Calm:** no tabs, no toolbars, no sidebars, nothing on screen that you didn't ask for.

When a feature conflicts with these goals, the goals win. Build only what this brief asks for. Don't add extra features.

The repo `~/Projects/Textio` (GitHub: `NikitaTLN/Textio`) has only `AGENTS.md`, `CLAUDE.md`, a README, a `.gitignore`, and this brief. There is no app code yet. Start the app from scratch.

## Performance budgets

These are hard requirements. Measure them and report the numbers at the end.

| Budget | Target |
|---|---|
| Start time: launch to a window you can type in (warm start, release build) | under 300 ms; aim for under 200 ms |
| JavaScript loaded at start | under 150 KB gzipped, editor included |
| Release binary | under 10 MB |
| Typing latency | no lag you can notice in a 10,000-line file |
| White flash or theme flash at start | none |

Everything not needed for the first screen loads only on first use: the preview renderers, syntax highlighting, KaTeX, settings, the theme editor, the font list, and the command palette.

## Stack

- **Shell:** Tauri 2. It must run on Linux (Arch, Wayland and X11) and Windows. Use only these plugins: dialog, fs (with file watching), opener, and window-state.
- **Frontend:** TypeScript (strict) and Vite, with pnpm. **No UI framework.** Write plain DOM code with a tiny helper for creating elements if you need one.
- **Editor:** CodeMirror 6. Import only the packages you use. Don't use `basicSetup`. Load the language mode for a format only when a file of that format is opened.
- **Rendering:** runs in the frontend. Pass all output through DOMPurify before it goes into the DOM.
- **Styling:** plain CSS with custom properties (CSS variables). A theme is just a set of variable values. No CSS framework.
- **Fonts:** no bundled fonts. Default to the system fonts (`system-ui`, `ui-monospace`, `ui-serif`). The list of installed fonts comes from a Rust command that uses the `fontdb` crate. It runs only when a font picker opens, off the main thread, and its result is cached for the session.
- **Storage:** JSON files in the Tauri app config folder. No database.
- **Rust release profile:** `opt-level = "s"`, `lto = true`, `codegen-units = 1`, `strip = true`, `panic = "abort"`.
- **Tests:** Vitest for frontend logic and `cargo test` for the Rust code.

Before you add any dependency, check its size and that it is maintained. Prefer the smaller option. If a library named here no longer fits, choose the closest maintained one and say which one you picked and why.

## Start-up

- In Rust, read `settings.json` and the active theme before the window is created. They are tiny files. Pass them to the page with an initialization script, so the first frame already has the right theme and fonts.
- Set the window background color to the theme's background color, so there is never a white flash.
- On start, reopen the last file at the same cursor position. If there is none, show an empty page.
- Don't run any other work at start: no font scan, no update check, no file indexing.

## Formats

Pick the format from the file extension. The user can change it from the command palette.

| Format | Extensions | Renderer |
|---|---|---|
| Markdown (CommonMark + GFM) | `.md` `.markdown` `.mdown` | markdown-it |
| AsciiDoc | `.adoc` `.asciidoc` | @asciidoctor/core |
| Org-mode | `.org` | uniorg |
| Djot | `.dj` `.djot` | @djot/djot |
| Textile | `.textile` | textile-js |
| Plain text | `.txt` and any other extension | none (show as preformatted text) |

Markdown must support: tables, task lists, strikethrough, autolinks, footnotes, and front matter (hidden in the preview). Code blocks are highlighted (see Syntax highlighting below). KaTeX math is a setting and is off by default.

Each renderer goes behind one interface, for example `render(source: string, opts): string`, and is loaded only when it is first needed. Adding a format later should mean one new file plus one line in a registry. Re-render the preview only after typing pauses for a moment, not on every keystroke.

## Syntax highlighting

The app has syntax highlighting in both the editor and the preview. It is always on and uses the theme's colors.

- **Editor markup:** the editor highlights the markup of the open file's format: headings, emphasis, strong, links, inline code, quotes, list markers, and comments. Use the CodeMirror language mode for each format. Where no maintained mode exists, write a small one. Plain text has no highlighting.
- **Code in the editor:** fenced code blocks (and the code blocks of the other formats) are highlighted by their language, such as `js`, `ts`, `py`, `rust`, `json`, `sh`, `html`, and `css`. Load each language only when a block of that language first appears in the file (for example with `@codemirror/language-data`).
- **Code in the preview:** code blocks are highlighted with highlight.js core, loading each language only when a block uses it. Code in the preview uses the same colors as code in the editor.
- An unknown or missing language shows the block as plain code. Never block typing or rendering while a language loads.
- Highlighting must not slow down typing. Test it in the 10,000-line file, including one with many code blocks.

## The window

- **One document per window. No tabs.** A new window opens with `Ctrl+Shift+N`.
- **Default view:** the editor only, as a centered column of text with wide margins. No toolbar, no status bar, no menu bar, no visible buttons.
- **Title bar:** the file name, with a dot when there are unsaved changes. Use the native window decorations.
- **Preview:** `Ctrl+E` cycles through editor, split, and preview. In split view, the user can drag the divider. Scroll sync is a setting and is on by default.
- **Status line:** off by default. `Ctrl+/` toggles a small, faded line at the bottom showing the format, word count, and cursor position.
- **Focus mode** (setting, off by default): dims every paragraph except the one with the cursor.
- **Typewriter scrolling** (setting, off by default): keeps the cursor line in the middle of the window.
- **Command palette** (`Ctrl+K`): a small search box with every action in the app, including the ones that have no shortcut. This replaces menus and toolbars. It is the only way to see the app's commands, so it must be complete.

## Files

- New, Open, Save, Save As, a list of the 10 most recent files (shown in the command palette), and drag and drop a file onto the window to open it.
- Before a window with unsaved changes closes, ask the user what to do.
- Autosave is a setting and is off by default.
- If the file changes on disk, show a small, quiet notice that offers to reload it. Don't reload on your own.
- Export the rendered document as a single HTML file with the current theme's CSS inlined.
- Links in the preview open in the system browser. They never open inside the app.

## Shortcuts

The usual ones for New, Open, Save, Save As, Find, and Replace, plus: new window (`Ctrl+Shift+N`), preview (`Ctrl+E`), status line (`Ctrl+/`), command palette (`Ctrl+K`), settings (`Ctrl+,`), and zoom (`Ctrl +`, `Ctrl -`, `Ctrl 0`). On macOS, use Cmd instead of Ctrl.

## Settings

Settings open as a panel over the editor in the same window, not as a separate window, and close with `Esc`. Sections are listed down the left side. Every change takes effect right away. Nothing needs an Apply button. Each section has its own **Reset to defaults** button.

1. **Appearance**
   - Mode: Light, Dark, or System. System follows the OS setting and updates when the OS setting changes.
   - Light theme and dark theme are two separate choices, so System mode can switch between them.
   - A button that opens the theme editor.
2. **Fonts**
   - Editor font, preview font, and UI font, each chosen in its own font picker.
   - The picker is a searchable list of installed fonts. Each entry is drawn in its own typeface, and only the rows on screen are rendered, so a list of 1,000 fonts still scrolls smoothly. Monospace fonts can be filtered.
   - The user can type a font name that isn't in the list. If the font isn't installed, show a warning and fall back to the system font.
   - Size, line height, and letter spacing for the editor and for the preview. The editor also has an on/off setting for ligatures.
3. **Writing:** word wrap (on), line numbers (off), highlight the current line (off), tab width, spaces or tabs, spell check, column width, focus mode, and typewriter scrolling.
4. **Preview:** maximum content width, scroll sync, KaTeX on or off, and whether front matter is shown or hidden.
5. **Files:** autosave on or off, the autosave delay, the default format for new files, and a button that clears the recent-files list.
6. **Shortcuts:** a read-only list of all shortcuts.

Settings are saved in `settings.json` and have a `version` field. Write a migration function and test it with a v0 to v1 fixture. If the file is broken or a key is unknown, don't crash: fall back to the default for that key and log a warning.

## Themes

- A theme is a JSON file with these fields: `id`, `name`, `type` (`light` or `dark`), and `colors`. `colors` has a fixed set of tokens:
  - **UI:** background, surface, border, text, muted text, accent, selection, cursor.
  - **Editor syntax:** heading, emphasis, strong, link, code, quote, list marker, comment.
  - **Code syntax** (used by the editor and the preview): keyword, string, number, function, type, punctuation, comment.
  - **Preview:** body text, headings, links, inline code, code block background, blockquote border, table border, horizontal rule.
- Check every theme the app loads against a schema. Write the check by hand; don't add a schema library. If a theme fails, show a quiet notice with the error and don't apply it.
- **Built-in themes:** four original, calm themes: a light one, a dark one, a sepia one, and a high-contrast one. They are read-only. Their text must reach WCAG AA contrast (4.5:1) against their background. Write a test that checks this.
- **Theme editor** (a panel like settings, loaded only when opened):
  - A list of all themes. Built-in themes show a lock icon.
  - Duplicate any theme to start a custom one. Custom themes can be renamed and deleted.
  - Each token has a color picker and a hex text field.
  - A live sample next to the controls shows the editor and the preview with a short test document that uses every token.
  - Next to each text color, show its contrast ratio, with a warning if it is below 4.5:1.
  - Changes are applied while the user edits. **Revert** goes back to the last saved version of the theme.
  - Import and export themes as `.json` files.
- Custom themes are saved as separate files in a `themes/` folder in the app config folder, so users can share them as files.

## Out of scope

Do not build: tabs, a file tree or sidebar, a toolbar, a menu bar, WYSIWYG editing, plugins, cloud sync, collaboration, Mermaid or other diagrams, git integration, an update checker, telemetry, or AI features.

## How to work

1. Read `AGENTS.md` first and follow it. Build each phase on its own branch (for example `feat/scaffold`, `feat/preview`) and open a PR into `main`, following the `git-workflow` skill. Keep the Commands table in `AGENTS.md` and the README up to date as you go.
2. Build in phases. Each phase must build, pass its tests, and stay inside the performance budgets before you start the next one:
   1. Scaffold: Tauri, CodeMirror, open and save, settings and theme injected at start, and start-time measurement.
   2. Markdown preview, the preview cycle, the other formats (lazy-loaded), syntax highlighting in the editor and the preview, and the status line.
   3. Command palette, recent files, and all shortcuts.
   4. Settings storage, migrations, and the settings panel, without themes and fonts yet.
   5. The theme system, the built-in themes, and the theme editor.
   6. Font listing, the font picker, and the font settings.
   7. HTML export, autosave, file watching, focus mode, and typewriter scrolling.
3. Keep the code small: about one file per feature and no extra layers of abstraction. Add a comment only when the code doesn't explain itself.
4. **Measure start time** with a `--measure-startup` flag. It logs the time from process start to the moment the editor can take input, then quits. Run it 10 times on a release build and report the median.
5. **Check bundle size** after every phase with the Vite build output. If the start-up bundle goes over budget, fix it before moving on.
6. **Testing:**
   - Each renderer: a snapshot test on a sample document.
   - Each format: a test that `<script>` and `onerror=` are stripped from the output.
   - Syntax highlighting: a test that a code block gets highlighted, that its language loads only on first use, and that an unknown language falls back to plain code.
   - Themes: schema checks and the contrast test.
   - Settings: the migration and the fallback for broken settings.
   - Rust: a test that the font-listing command returns a list, and a test that start-up handles a missing or broken settings file.
7. **Before you call the app done:** build a release and run it. Open one sample file in each format and check that the markup and the code blocks are highlighted, switch between all the built-in themes, make a custom theme and export it, change all three fonts, and type in a 10,000-line file. Fix anything that breaks or feels slow. Save the sample files in `samples/` and add a few screenshots to the README.

## When you finish

Report:
- The measured numbers against each performance budget: start time (median of 10), start-up JS size gzipped, and release binary size.
- A table of the features in this brief, each marked done, partial, or skipped, with a reason for anything not done.
- Each place where you changed a library or made a decision this brief didn't cover.
- The commands to run the app in dev mode, run the tests, and build a release.
